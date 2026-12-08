import { describe, expect, it, vi } from 'vitest';
import { HEX_TYPES, locateChildEdge, neighbourOf, type Address, type HexType } from '../../../core';
import { adjacencies } from '../../../pages/harmonicProof/adjacency';
import { sameState, step, type State } from '../../../pages/period/period';
import { configName, cornerArcs, leastTurn, cornerClasses, cornerStep, inspectCorner, isCornerStep, rings, vertexAtlas, type CornerStep } from '../corners';
import { depokeAll, depokeStep, depokedLevels, depokedLines, depokedState, depokeSteps, reduceAll, removableOrbits, type ReduceOptions, type WholeStep } from '../depoke';
import { crossings } from '../depokeReport';
import { digits, fullStates, patch, tilesOf } from './patches';

vi.setConfig({ testTimeout: 600000 });

const MODES: ReduceOptions[] = [{ corners: 'circles' }, { corners: 'rings' }];

/**
 * The corner of a tile's level-k ancestor that the tile's corner is, for
 * k = 0 up to the first level at which it is not a corner. A child's corner
 * c is its parent's corner J when the child's edge c + 1 is the last part
 * of the parent's edge J and its edge c the first part of edge J + 1.
 */
function cornersUp(a: Address, corner: number): number[] {
  const out = [corner];
  for (let k = 0; k < a.path.length; k++) {
    const { slot, parent } = a.path[k], c = out[k];
    const last = locateChildEdge(parent, slot, (c + 1) % 6), first = locateChildEdge(parent, slot, c);
    if (last.kind !== 'outside' || first.kind !== 'outside' || last.i !== last.n - 1 || first.i !== 0 || first.j !== (last.j + 1) % 6) break;
    out.push(last.j);
  }
  return out;
}

/** By level k: the configurations at the vertices of level-k supertiles inside the level-`depth` supertiles of all nine types, each from its least corner. */
function verticesBuilt(depth: number): Set<string>[] {
  const seen = Array.from({ length: depth }, () => new Set<string>());
  const id = (T: HexType, c: number): number => HEX_TYPES.indexOf(T) * 6 + c;
  const name = (i: number): string => `${HEX_TYPES[Math.floor(i / 6)]}.${i % 6}`;
  for (const root of HEX_TYPES) for (const a of tilesOf(root, depth)) for (let c = 0; c < 6; c++) {
    const ring: { a: Address; c: number }[] = [{ a, c }];
    let whole = true;
    for (let k = 0; k < 3; k++) {
      const at = ring[k], n = neighbourOf(at.a, (at.c + 1) % 6);
      if (!n.ok) { whole = false; break; }
      ring.push({ a: n.address, c: n.edge });
    }
    if (!whole) continue;
    // three tiles at every vertex
    const back = ring.pop()!;
    expect(back.c).toBe(c);
    expect(back.a.leaf).toBe(a.leaf);
    expect(back.a.path.map((l) => l.slot)).toEqual(a.path.map((l) => l.slot));
    const ups = ring.map((x) => cornersUp(x.a, x.c));
    const levels = Math.min(...ups.map((u) => u.length), depth);
    // the three tiles are at corners of their ancestors up to the same level
    expect(new Set(ups.map((u) => Math.min(u.length, depth))).size).toBe(1);
    for (let k = 0; k < levels; k++) {
      const ids = ring.map((x, i) => id(k === 0 ? x.a.leaf : x.a.path[k - 1].parent, ups[i][k]));
      // each level is the mirror image of the one below, so the turning order alternates
      if (k % 2) ids.reverse();
      seen[k].add(leastTurn(ids).map(name).join(' '));
    }
  }
  return seen;
}

describe('the vertex atlas', () => {
  const atlas = vertexAtlas();
  const names = new Set(atlas.map(configName));

  it('has 45 configurations of three corners, each from its least corner, and every edge in one is an adjacency', () => {
    expect(atlas.length).toBe(45);
    expect(names.size).toBe(45);
    const allowed = new Set(adjacencies().map((a) => `${a.T}.${a.j}|${a.U}.${a.jj}`));
    for (const g of atlas) g.forEach((c, i) => {
      const d = g[(i + 1) % 3];
      expect(allowed.has(`${c.type}.${(c.corner + 1) % 6}|${d.type}.${d.corner}`), configName(g)).toBe(true);
    });
    // every corner of every type is in some configuration
    expect(new Set(atlas.flatMap((g) => g.map((c) => `${c.type}.${c.corner}`))).size).toBe(54);
  });

  it('is the vertices of built supertiles at every level: three tiles at each, all 45 at levels 0 to 2 of a level-5 supertile, a subset above', () => {
    const built = verticesBuilt(5);
    for (let k = 0; k < 5; k++) for (const g of built[k]) expect(names.has(g), `level ${k}: ${g}`).toBe(true);
    for (let k = 0; k <= 2; k++) expect(built[k].size, `level ${k}`).toBe(45);
    expect(built[3].size).toBeGreaterThan(20);
    expect(built[4].size).toBeGreaterThan(0);
  });

  it('has 6 corner classes of 10, 15, 3, 7, 17 and 2 corners, with 3, 7, 3, 4, 7 and 1 end classes, 25 in all', () => {
    const cls = cornerClasses();
    expect(cls.map((c) => c.corners.length)).toEqual([10, 15, 3, 7, 17, 2]);
    expect(cls.map((c) => c.configs.length)).toEqual([11, 13, 1, 4, 13, 3]);
    expect(cls.reduce((a, c) => a + c.configs.length, 0)).toBe(45);
    expect(cls.map((c) => c.ends.length)).toEqual([3, 7, 3, 4, 7, 1]);
    // every edge end is in exactly one end class
    expect(cls.reduce((a, c) => a + c.ends.reduce((x, e) => x + e.length, 0), 0)).toBe(108);
  });
});

const CASES: [string, string, number][] = [['023468', '110000001', 4], ['01234568', '400420040', 3], ['258', '001010110', 4], ['258', '011110100', 4], ['128', '010100000', 4], ['15', '000000000', 3]];

/** The corner steps met on the way from each full level to its reduced metatiles. */
const cornerStepsOf = (rule: string, combo: string, top: number, opts: ReduceOptions): { before: State; step: CornerStep }[] => {
  const out: { before: State; step: CornerStep }[] = [];
  for (const full of fullStates(rule, combo, top)) {
    let before = full;
    for (const s of reduceAll(full, opts).steps) { if (isCornerStep(s)) out.push({ before, step: s }); before = s.state; }
  }
  return out;
};

describe('a corner step', () => {
  it('keeps the metatiles a chord system: mates pair up and edges that meet have equally many crossings', () => {
    let steps = 0;
    for (const opts of MODES) for (const [rule, combo, top] of CASES) for (const { step: s } of cornerStepsOf(rule, combo, top, opts)) {
      steps++;
      for (const T of HEX_TYPES) {
        const b = s.state[T];
        expect(b.mate.length).toBe(b.perEdge.reduce((x, y) => x + y, 0));
        for (let p = 0; p < b.mate.length; p++) { expect(b.mate[b.mate[p]]).toBe(p); expect(b.mate[p]).not.toBe(p); }
      }
      for (const a of adjacencies()) expect(s.state[a.T].perEdge[a.j]).toBe(s.state[a.U].perEdge[a.jj]);
    }
    expect(steps).toBeGreaterThan(10);
  });

  it('takes a ring off every corner of its class; each configuration has two arcs or three, three in every one with circles only', () => {
    let arcs = 0, joins = 0, circles = 0;
    for (const opts of MODES) for (const [rule, combo, top] of CASES) for (const { before, step: s } of cornerStepsOf(rule, combo, top, opts)) {
      circles += s.circles.length;
      for (const T of HEX_TYPES) for (const r of s.types[T].corners) {
        const b = before[T];
        expect(r.kind === 'arc').toBe(b.mate[r.at[0]] === r.at[1]);
        expect(r.lines[0] === r.lines[1]).toBe(r.kind === 'arc');
        if (r.kind === 'arc') arcs++; else joins++;
        expect(r.cases.length).toBeGreaterThan(0);
        for (const c of r.cases) {
          expect(c.config[c.me]).toEqual({ type: T, corner: r.corner });
          expect(c.at[c.me]).toEqual(r.at);
          expect(c.arcs[c.me]).toBe(r.kind === 'arc');
          c.config.forEach((y, i) => expect(before[y.type].mate[c.at[i][0]] === c.at[i][1]).toBe(c.arcs[i]));
          expect(c.arcs.filter(Boolean).length).toBeGreaterThanOrEqual(opts.corners === 'circles' ? 3 : 2);
          expect(c.circle).toBe(c.arcs.every(Boolean));
        }
      }
      // the two crossings of a ring at one edge where two types meet are the same point
      for (const T of HEX_TYPES) expect(s.types[T].removed.length).toBe(0);
    }
    expect(arcs).toBeGreaterThan(100);
    expect(joins).toBeGreaterThan(0);
    expect(circles).toBeGreaterThan(20);
  });

  it('takes the same crossing off both sides of every edge that meets', () => {
    // by type and edge: which crossings went, counted from the start
    for (const opts of MODES) for (const [rule, combo, top] of CASES) for (const { before, step: s } of cornerStepsOf(rule, combo, top, opts)) {
      const gone = (T: HexType, j: number): number[] => {
        const b = before[T];
        let o = 0;
        for (let e = 0; e < j; e++) o += b.perEdge[e];
        const kept = new Set(Array.from(s.types[T].from));
        return Array.from({ length: b.perEdge[j] }, (_, i) => i).filter((i) => !kept.has(o + i));
      };
      for (const a of adjacencies()) {
        const m = before[a.T].perEdge[a.j];
        expect(gone(a.U, a.jj).map((i) => m - 1 - i).sort((x, y) => x - y), `${a.T}.${a.j}|${a.U}.${a.jj}`).toEqual(gone(a.T, a.j));
      }
    }
  });

  it('leaves no ring and no removable orbit at the end', () => {
    for (const opts of MODES) for (const [rule, combo, top] of CASES) for (const full of fullStates(rule, combo, top)) {
      const end = reduceAll(full, opts).state;
      expect(rings(end, { joins: opts.corners === 'rings' }).length).toBe(0);
      expect(cornerStep(end, { joins: opts.corners === 'rings' })).toBeNull();
      expect(removableOrbits(end)).toBe(0);
    }
  });

  it('ends in the same metatiles one ring at a time, and with corner steps before depoking', () => {
    for (const opts of MODES) for (const [rule, combo, top] of CASES) for (const full of fullStates(rule, combo, top)) {
      if (crossings(full) > 4000) continue;
      const joins = opts.corners === 'rings';
      const want = reduceAll(full, opts).state;
      // one ring, then depoke, and again
      let a = depokeAll(full).state;
      for (let c = cornerStep(a, { joins, limit: 1 }); c; c = cornerStep(a, { joins, limit: 1 })) a = depokeAll(c.state).state;
      expect(sameState(a, want), `${rule} ${combo} one ring at a time`).toBe(true);
      // every ring first, then one depoke step, and again
      let b = full;
      for (;;) {
        let moved = false;
        for (let c = cornerStep(b, { joins }); c; c = cornerStep(b, { joins })) { b = c.state; moved = true; }
        const d = depokeStep(b);
        if (d) { b = d.state; moved = true; }
        if (!moved) break;
      }
      expect(sameState(b, want), `${rule} ${combo} corners first`).toBe(true);
    }
  });

  it('commutes with substitution: the reduced step of the reduced level below is the reduced level, after any number of steps', () => {
    for (const opts of MODES) for (const [rule, combo, top] of CASES) {
      const full = fullStates(rule, combo, top + 1);
      for (let n = 0; n <= top; n++) {
        const below = reduceAll(full[n], opts), want = reduceAll(full[n + 1], opts).state;
        expect(sameState(reduceAll(step(below.state).state, opts).state, want), `${rule} ${combo} level ${n}`).toBe(true);
        for (const s of below.steps) expect(sameState(reduceAll(step(s.state).state, opts).state, want)).toBe(true);
        expect(sameState(depokedState(digits(rule), combo, n, opts), below.state)).toBe(true);
      }
    }
  });

  it('keeps every strand: in a built patch, the full lines sent to one reduced line lie on one strand, and those on a removed circle or closed circuit on a strand that closes', () => {
    let lines = 0, merged = 0, closed = 0, circled = 0;
    for (const opts of MODES) for (const [rule, combo, level] of [['023468', '110000001', 2], ['023468', '110000001', 3], ['01234568', '400420040', 2], ['258', '001010110', 2]] as const) {
      const states = fullStates(rule, combo, level + 3);
      const steps = reduceAll(states[level], opts).steps;
      const maps = Object.fromEntries(HEX_TYPES.map((T) => [T, depokedLines(digits(rule), combo, level, T, opts)]));
      // full positions of the arcs of removed circles, by type
      const onCircle = Object.fromEntries(HEX_TYPES.map((T) => [T, new Set<number>()])) as Record<HexType, Set<number>>;
      const at = Object.fromEntries(HEX_TYPES.map((T) => [T, Int32Array.from({ length: states[level][T].mate.length }, (_, p) => p)])) as Record<HexType, Int32Array>;
      for (const s of steps) {
        // a circle in every configuration its corner takes part in: the arc is on a closed strand wherever the type lies
        if (isCornerStep(s)) for (const T of HEX_TYPES) for (const r of s.types[T].corners) if (r.kind === 'arc' && r.cases.every((c) => c.circle)) onCircle[T].add(at[T][r.at[0]]);
        for (const T of HEX_TYPES) at[T] = s.types[T].from.map((q) => at[T][q]);
      }
      for (const root of ['Gamma', 'Psi'] as const) {
        const pt = patch(states, level, root, 3, steps.length);
        expect(pt.deep.filter(Boolean).length).toBeGreaterThan(20);
        pt.pieces.forEach((piece, k) => {
          if (!pt.deep[k]) return;
          const { into } = maps[piece.type];
          const strandOf = new Map<number, number>();
          for (const p of onCircle[piece.type]) { circled++; expect(pt.open.has(pt.strand(k, p))).toBe(false); }
          for (let p = 0; p < into.length; p++) {
            const s = pt.strand(k, p);
            if (into[p] === -2) { closed++; expect(pt.open.has(s)).toBe(false); }
            if (into[p] < 0) continue;
            lines++;
            if (!strandOf.has(into[p])) strandOf.set(into[p], s);
            else { if (states[level][piece.type].mate[p] > p) merged++; expect(s).toBe(strandOf.get(into[p])); }
          }
        });
      }
    }
    expect(lines).toBeGreaterThan(1000);
    expect(merged).toBeGreaterThan(1000);
    expect(circled).toBeGreaterThan(100);
  });
});

describe('the interface', () => {
  it('depokeSteps with corners replays to depokedState, corner iterations among the depoking ones', () => {
    for (const opts of MODES) {
      let corner = 0;
      for (const T of HEX_TYPES) {
        const its = depokeSteps([0, 2, 3, 4, 6, 8], '110000001', 4, T, opts);
        corner += its.filter((it) => it.corners).length;
        for (const it of its) if (it.corners) expect(it.removed.length).toBe(0);
        const end = its[its.length - 1].state, want = depokedState([0, 2, 3, 4, 6, 8], '110000001', 4, opts)[T];
        expect(Array.from(end.mate)).toEqual(Array.from(want.mate));
        expect(end.perEdge).toEqual(want.perEdge);
      }
      expect(corner).toBeGreaterThan(0);
    }
  });

  it('leaves the depoked stack alone: without the option the levels are those of depokeAll', () => {
    const plain = depokedLevels([0, 2, 3, 4, 6, 8], '110000001'), full = fullStates('023468', '110000001', 4);
    for (let n = 0; n <= 4; n++) expect(sameState(plain.state(n), depokeAll(full[n]).state)).toBe(true);
    expect(plain.build(4).some((s: WholeStep) => isCornerStep(s))).toBe(false);
    expect(depokedLevels([0, 2, 3, 4, 6, 8], '110000001', { corners: 'rings' })).not.toBe(plain);
  });

  it('inspectCorner lists each configuration of a corner with the arcs of its three metatiles, and the circles are what a circles-only step removes', () => {
    const state = depokeAll(step(depokedState([0, 2, 3, 4, 6, 8], '110000001', 3, { corners: 'circles' })).state).state;
    const s = cornerStep(state, { joins: false })!;
    expect(s.circles.length).toBeGreaterThan(0);
    let seen = 0;
    for (const T of HEX_TYPES) for (let c = 0; c < 6; c++) {
      const v = inspectCorner(state, T, c, { joins: false });
      expect(v.views.length).toBe(vertexAtlas().reduce((a, g) => a + g.filter((y) => y.type === T && y.corner === c).length, 0));
      for (const w of v.views) {
        expect(w.config[w.me]).toEqual({ type: T, corner: c });
        w.config.forEach((y, i) => expect(w.arcs[i]).toEqual(cornerArcs(state[y.type], y.corner)));
        // every removed circle of this configuration is one of the view's circles
        for (const x of s.circles) {
          if (configName(x.config) !== configName(w.config)) continue;
          seen++;
          expect(w.circles.some((k) => k.every((a, i) => w.arcs[i][a].p === x.at[i][0] && w.arcs[i][a].q === x.at[i][1]))).toBe(true);
        }
      }
    }
    expect(seen).toBeGreaterThan(0);
  });
});
