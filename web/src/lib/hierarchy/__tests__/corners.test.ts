import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { HEX_TYPES, childType, edgeParts, gluedPairs, locateChildEdge, neighbourOf, type Address, type HexType } from '../../../core';
import { adjacencies } from '../../../pages/harmonicProof/adjacency';
import { compose, sameState, step, type State } from '../../../pages/period/period';
import { Borders } from '../borders';
import { catalogue, verify } from '../catalogue';
import { cornersRow, type CornersRow } from '../cornersReport';
import { depokedCircuits } from '../tileCount';
import { configName, cornerArcs, cornerLayers, leastTurn, cornerClasses, cornerStep, inspectCorner, isCornerStep, rings, vertexAtlas, type CornerStep } from '../corners';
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

/**
 * By level k: the configurations at the vertices of level-k supertiles inside the level-`depth` supertiles of all nine
 * types, each from its least corner. `pairs`: for a vertex that is one at levels k and k + 1, its two configurations and k.
 * `tops`: the configurations of vertices at the highest level at which they are vertices.
 */
function verticesBuilt(depth: number): Set<string>[] & { pairs: Set<readonly [string, string, number]>; tops: Set<string> } {
  const seen = Object.assign(Array.from({ length: depth }, () => new Set<string>()), { pairs: new Set<readonly [string, string, number]>(), tops: new Set<string>() });
  const met = new Set<string>();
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
    let below = '';
    for (let k = 0; k < levels; k++) {
      const ids = ring.map((x, i) => id(k === 0 ? x.a.leaf : x.a.path[k - 1].parent, ups[i][k]));
      // each level is the mirror image of the one below, so the turning order alternates
      if (k % 2) ids.reverse();
      const here = leastTurn(ids).map(name).join(' ');
      seen[k].add(here);
      // the configuration of a vertex at level k − 1 and at level k
      if (k && !met.has(`${below}|${here}|${k - 1}`)) { met.add(`${below}|${here}|${k - 1}`); seen.pairs.add([below, here, k - 1]); }
      below = here;
    }
    if (levels < depth) seen.tops.add(below);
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
    expect(atlas.filter((g) => new Set(g.map((c) => `${c.type}.${c.corner}`)).size < 3).map(configName)).toEqual(['Pi.1 Pi.1 Psi.1', 'Pi.1 Psi.1 Psi.1', 'Phi.2 Phi.2 Phi.2', 'Psi.1 Psi.1 Psi.1']);
    // every corner of every type is in some configuration
    expect(new Set(atlas.flatMap((g) => g.map((c) => `${c.type}.${c.corner}`))).size).toBe(54);
  });

  it('is the vertices of built supertiles at every level: three tiles at each, all 45 at levels 0 and 1 of a level-5 supertile, 44 at level 2, a subset above', () => {
    const built = verticesBuilt(5);
    for (let k = 0; k < 5; k++) for (const g of built[k]) expect(names.has(g), `level ${k}: ${g}`).toBe(true);
    // the patch is too small to show every configuration at the higher levels
    expect(built.map((b) => b.size).slice(0, 3)).toEqual([45, 45, 44]);
    // a vertex of class 5 is a vertex one level up, of class 4 or 5; one of class 4 is not
    const cls = cornerClasses(), classOf = (g: string): number => cls.findIndex((k) => k.configs.some((x) => configName(x) === g));
    for (const [below, above] of built.pairs) {
      if (classOf(below) === 5) expect([4, 5]).toContain(classOf(above));
    }
    expect(new Set([...built.pairs].map((x) => classOf(x[0])))).toEqual(new Set([0, 1, 5]));
    expect(new Set([...built.tops].map(classOf))).toEqual(new Set([0, 1, 2, 3, 4]));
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

  /** Every ring first, then one depoke step, and again, until neither moves. */
  const cornersFirst = (full: State, joins: boolean): State => {
    let b = full;
    for (;;) {
      let moved = false;
      for (let c = cornerStep(b, { joins }); c; c = cornerStep(b, { joins })) { b = c.state; moved = true; }
      const d = depokeStep(b);
      if (d) { b = d.state; moved = true; }
      if (!moved) return b;
    }
  };

  it('with circles only, ends in the same metatiles one ring at a time, with corner steps before depoking, and depoking from the other end', () => {
    for (const [rule, combo, top] of CASES) for (const full of fullStates(rule, combo, top)) {
      if (crossings(full) > 4000) continue;
      const want = reduceAll(full, { corners: 'circles' }).state;
      let a = depokeAll(full).state;
      for (let c = cornerStep(a, { limit: 1 }); c; c = cornerStep(a, { limit: 1 })) a = depokeAll(c.state).state;
      expect(sameState(a, want), `${rule} ${combo} one ring at a time`).toBe(true);
      expect(sameState(cornersFirst(full, false), want), `${rule} ${combo} corners first`).toBe(true);
      expect(sameState(reduceAll(full, { corners: 'circles', order: 'down' }).state, want)).toBe(true);
    }
  });

  it('with joins the order matters: 023468 · 110000001 ends with 46 crossings depoking first and 38, 54 and 50 at levels 2 to 4 with corner steps first', () => {
    const full = fullStates('023468', '110000001', 4);
    expect([2, 3, 4].map((n) => crossings(reduceAll(full[n], { corners: 'rings' }).state))).toEqual([46, 46, 46]);
    expect([2, 3, 4].map((n) => crossings(cornersFirst(full[n], true)))).toEqual([38, 54, 50]);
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

  it('keeps every strand: in a built patch, the full lines sent to one reduced line lie on one strand, and an arc of a removed circle on a closed strand with the tile count recorded for the circle', () => {
    let lines = 0, merged = 0, circled = 0, deepPieces = 0;
    // level 4 of 023468 needs a patch four levels up to have pieces far enough inside
    const patches: [string, string, number, number][] = [['023468', '110000001', 2, 3], ['01234568', '400420040', 2, 3], ['258', '001010110', 2, 3]];
    if (process.env.CORNERS_DEEP) patches.push(['023468', '110000001', 4, 4]);
    for (const opts of MODES) for (const [rule, combo, level, depth] of patches) {
      const states = fullStates(rule, combo, level + depth);
      const steps = reduceAll(states[level], opts).steps;
      const maps = Object.fromEntries(HEX_TYPES.map((T) => [T, depokedLines(digits(rule), combo, level, T, opts)]));
      // full positions of the arcs of removed circles, by type: a circle in every configuration the corner takes part in,
      // so the arc is on a closed strand wherever the type lies
      const onCircle = Object.fromEntries(HEX_TYPES.map((T) => [T, new Set<number>()])) as Record<HexType, Set<number>>;
      const at = Object.fromEntries(HEX_TYPES.map((T) => [T, Int32Array.from({ length: states[level][T].mate.length }, (_, p) => p)])) as Record<HexType, Int32Array>;
      for (const s of steps) {
        if (isCornerStep(s)) for (const T of HEX_TYPES) for (const r of s.types[T].corners) if (r.kind === 'arc' && r.cases.every((c) => c.circle)) onCircle[T].add(at[T][r.at[0]]);
        for (const T of HEX_TYPES) at[T] = s.types[T].from.map((q) => at[T][q]);
      }
      // the tile counts recorded for circles up to this level (a vertex of this level is one of every level below, so
      // from below its circle was taken off at the first level that had it); none where counts depend on the neighbour
      let sizes: Set<bigint> | null = null;
      if (rule !== '01234568') {
        sizes = new Set();
        for (let n = 0; n <= level; n++) for (const c of depokedCircuits(digits(rule), combo, n, opts)) if (c.kind === 'corners') sizes.add(c.tiles);
      }
      for (const root of ['Gamma', 'Psi'] as const) {
        const pt = patch(states, level, root, depth, steps.length);
        // tiles of each strand of the patch: its lines' tile passes, each line once
        const tiles = new Map<number, bigint>();
        pt.pieces.forEach((piece, k) => {
          const b = states[level][piece.type];
          for (let p = 0; p < b.mate.length; p++) if (b.mate[p] > p) tiles.set(pt.strand(k, p), (tiles.get(pt.strand(k, p)) ?? 0n) + BigInt(b.chords[p]));
        });
        pt.pieces.forEach((piece, k) => {
          if (!pt.deep[k]) return;
          deepPieces++;
          const { into } = maps[piece.type];
          const strandOf = new Map<number, number>();
          for (const p of onCircle[piece.type]) {
            circled++;
            expect(pt.open.has(pt.strand(k, p))).toBe(false);
            if (sizes) expect(sizes, `${rule} level ${level}: a circle of ${tiles.get(pt.strand(k, p))} tiles`).toContain(tiles.get(pt.strand(k, p)));
          }
          for (let p = 0; p < into.length; p++) {
            const s = pt.strand(k, p);
            if (into[p] === -2) expect(pt.open.has(s)).toBe(false);
            if (into[p] < 0) continue;
            lines++;
            if (!strandOf.has(into[p])) strandOf.set(into[p], s);
            else { if (states[level][piece.type].mate[p] > p) merged++; expect(s).toBe(strandOf.get(into[p])); }
          }
        });
      }
    }
    expect(deepPieces).toBeGreaterThan(200);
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

describe('the corner inspector', () => {
  const R = [0, 2, 3, 4, 6, 8], combo = '110000001';

  it('lists exactly the atlas configurations that have the corner, for every corner', () => {
    const state = depokedState(R, combo, 4);
    for (const T of HEX_TYPES) for (let c = 0; c < 6; c++) {
      const want = vertexAtlas().flatMap((g) => g.flatMap((y, me) => (y.type === T && y.corner === c ? [`${configName(g)}@${me}`] : [])));
      const got = inspectCorner(state, T, c).views.map((v) => `${configName(v.config)}@${v.me}`);
      expect(got.sort()).toEqual(want.sort());
      expect(got.length).toBeGreaterThan(0);
    }
  });

  it('023468 · 110000001 depoked at level 4: class 5 has four layers, all removable, and they are what the corner steps then take off', () => {
    const state = depokedState(R, combo, 4);
    const v = inspectCorner(state, 'Psi', 1);
    expect(v.cls).toBe(5);
    expect(v.layers.map((l) => l.verdict)).toEqual(['removable', 'removable', 'removable', 'removable']);
    expect(v.layers.map((l) => [l.configs, l.circles, l.twoOfThree])).toEqual([[3, 3, 0], [3, 3, 0], [3, 3, 0], [3, 3, 0]]);
    expect(v.summary).toEqual({ configs: v.views.length, layers: 4, removable: 4, circlesPerLayer: new Array(4).fill(v.views.length) });
    for (const w of v.views) {
      expect(w.layers.length).toBe(4);
      w.layers.forEach((l, d) => { expect(l.circle).toBe(true); l.at.forEach((x, i) => expect(w.arcs[i][d]).toMatchObject({ p: x![0], q: x![1], depth: [d, d] })); });
      expect(w.circles.length).toBe(4);
    }
    // every removable layer is a ring the reduction takes off from this state
    const taken = reduceAll(state, { corners: 'circles' }).steps.filter(isCornerStep).reduce((a, s) => a + s.rings, 0);
    const removable = cornerClasses().reduce((a, _, k) => a + cornerLayers(state, k).filter((l) => l.verdict === 'removable').length, 0);
    expect(removable).toBeGreaterThanOrEqual(4);
    expect(taken).toBeGreaterThanOrEqual(removable);
  });

  it('a layer some configurations lack is not removable, and with two of three arcs everywhere it is a ring with joins', () => {
    const state = depokedState(R, combo, 4);
    const verdicts = cornerClasses().map((_, k) => cornerLayers(state, k).map((l) => l.verdict[0]).join(''));
    expect(verdicts[5]).toBe('rrrr');
    expect(verdicts.join(' ')).toMatch(/s/);
    for (const [k] of cornerClasses().entries()) for (const l of cornerLayers(state, k)) {
      expect(l.circles + l.twoOfThree).toBeLessThanOrEqual(l.configs);
      if (l.verdict === 'removable') expect(l.ring).toBe(true);
      if (l.verdict === 'none') expect(l.circles).toBe(0);
    }
    // the innermost layer is a ring with joins exactly when `rings` lists the class
    const withJoins = new Set(rings(state, { joins: true }).map((r) => r.cls));
    for (const k of withJoins) expect(cornerLayers(state, k)[0].ring).toBe(true);
    expect(new Set(rings(state).map((r) => r.cls))).toEqual(new Set(cornerClasses().map((_, k) => k).filter((k) => cornerLayers(state, k)[0]?.verdict === 'removable')));
  });
});

describe('numbers of CORNERS.md', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const rows = readFileSync(resolve(here, 'corners.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as CornersRow);
  const deep = !!process.env.CORNERS_DEEP;
  const row = (rule: string, combo: string): CornersRow => rows.find((r) => r.rule === rule && r.combo === combo)!;

  it('recomputes the saved rows (levels 0 to 4, full metatiles to 3; every level with CORNERS_DEEP=1)', () => {
    for (const r of rows) {
      const top = deep ? r.levels.length - 1 : 4;
      const fullTop = deep ? r.levels.filter((l) => l.full !== null).length - 1 : 3;
      const again = cornersRow(r.rule, r.combo, top, fullTop);
      again.levels.forEach((l, n) => {
        const saved = r.levels[n];
        expect({ ...l, full: null, circles: { ...l.circles, fromFull: null }, rings: { ...l.rings, fromFull: null } }, `${r.rule} ${r.combo} level ${n}`)
          .toEqual({ ...saved, full: null, circles: { ...saved.circles, fromFull: null }, rings: { ...saved.rings, fromFull: null } });
        if (n <= fullTop) { expect(l.full).toBe(saved.full); expect(l.circles.fromFull).toBe(true); expect(l.rings.fromFull).toBe(true); }
      });
      if (deep) expect(again.repeat).toEqual(r.repeat);
    }
  });

  it('every saved level is the same built from below and from its full metatiles', () => {
    for (const r of rows) for (const l of r.levels) { expect(l.circles.fromFull).not.toBe(false); expect(l.rings.fromFull).not.toBe(false); }
    expect(Math.max(...rows.map((r) => r.levels.filter((l) => l.full !== null).length - 1))).toBe(7);
  });

  it('023468 · 110000001 and 01234568 · 400420040 repeat with period 2 once circles are removed, to level 30', () => {
    for (const [rule, combo, start, odd, even] of [['023468', '110000001', 3, 52, 60], ['01234568', '400420040', 2, 34, 20]] as const) {
      const r = row(rule, combo);
      expect(r.levels.length).toBe(31);
      expect(r.repeat.depoked).toBeNull();
      expect(r.repeat.circles).toEqual({ start, length: 2 });
      for (const l of r.levels) {
        if (l.level < start) continue;
        expect(l.circles.crossings).toBe(l.level % 2 ? odd : even);
        expect(l.circles.same2).toBe(l.level >= start + 2);
        expect(l.circles.same1).toBe(false);
      }
      // depoked only, the crossings keep growing
      expect(r.levels[30].depoked).toBeGreaterThan(r.levels[28].depoked);
    }
    expect(row('023468', '110000001').repeat.rings).toEqual({ start: 3, length: 2 });
    for (const l of row('023468', '110000001').levels) if (l.level >= 2) expect(l.rings.crossings).toBe(46);
    // in 01234568 no ring needs a join above the tiles
    for (const l of row('01234568', '400420040').levels) if (l.level >= 1) { expect(l.rings.joins).toBe(0); expect(l.rings.crossings).toBe(l.circles.crossings); }
  });

  it('023468 · 110000001: the circles removed are 6 every second level, two sizes, both growing', () => {
    const r = row('023468', '110000001');
    for (const l of r.levels) {
      if (l.level < 2) { expect(l.circles.circles).toBe(0); continue; }
      expect(l.circles.circles).toBe(l.level % 2 ? 0 : 6);
      if (l.level % 2) continue;
      const sizes = [...new Set(l.circles.tiles!)].map(BigInt).sort((a, b) => (a < b ? -1 : 1));
      expect(sizes.length).toBe(2);
      if (l.level >= 4) for (const n of r.levels[l.level - 2].circles.tiles!) expect(sizes[0] > BigInt(n)).toBe(true);
    }
    expect(r.levels[2].circles.tiles).toEqual(['57', '57', '57', '60', '60', '60']);
    expect(r.levels[8].circles.tiles).toEqual(['5592396', '5592396', '5592396', '7261917', '7261917', '7261917']);
    // 01234568 · 400420040 has no counts: a turn taken in while depoking depends on the neighbour (tileCount.ts)
    expect(row('01234568', '400420040').levels[1].circles.tiles).toBeNull();
  });

  it('128 · 010100000 has no ring at any level; every line of 15 · 000000000 is on a circle of 3 tiles round a corner of one class, removed at the tiles', () => {
    for (const l of row('128', '010100000').levels) {
      expect(l.circles.rings).toBe(0);
      expect(l.rings.rings).toBe(0);
      expect(l.circles.crossings).toBe(l.depoked);
    }
    const r = row('15', '000000000');
    expect(r.levels[0].depoked).toBe(20);
    expect(r.levels[0].circles.rings).toBe(1);
    expect(r.levels[0].circles.tiles).toEqual(new Array(11).fill('3'));
    expect(rings(fullStates('15', '000000000', 0)[0]).map((x) => x.cls)).toEqual([0]);
    for (const l of r.levels) expect(l.circles.crossings).toBe(0);
  });

  it('all 64 combinations of rule 258 still repeat with circles removed; 53 of them have no crossing left from level 3 at the latest', () => {
    const all = rows.filter((r) => r.rule === '258');
    expect(all.length).toBe(64);
    const table = new Map<string, number>();
    for (const r of all) {
      expect(r.repeat.circles).not.toBeNull();
      expect(r.repeat.circles!.start + r.repeat.circles!.length).toBeLessThanOrEqual(4);
      const key = `${r.levels[11].depoked},${r.levels[12].depoked} -> ${r.levels[11].circles.crossings},${r.levels[12].circles.crossings} period ${r.repeat.circles!.length}`;
      table.set(key, (table.get(key) ?? 0) + 1);
    }
    expect(Object.fromEntries(table)).toEqual({
      '38,38 -> 0,0 period 1': 32,
      '48,48 -> 28,28 period 1': 4,
      '48,48 -> 28,28 period 2': 6,
      '56,66 -> 36,46 period 2': 1,
      '70,70 -> 0,0 period 1': 5,
      '78,78 -> 0,0 period 1': 16,
    });
    const empty = all.filter((r) => r.levels[12].circles.crossings === 0);
    expect(empty.length).toBe(53);
    for (const r of empty) for (const l of r.levels) if (l.level >= 3) expect(l.circles.crossings).toBe(0);
  });

  it('a combination left with no crossing has only short strands: no line of the full metatiles of 258 · 000000000 passes more than 2 tiles, of 258 · 000010010 more than 7', () => {
    for (const [combo, longest] of [['000000000', 2], ['000010010', 7]] as const) {
      expect(row('258', combo).levels[12].circles.crossings).toBe(0);
      const full = fullStates('258', combo, 6);
      for (const n of [4, 5, 6]) expect(Math.max(...HEX_TYPES.map((T) => Math.max(...full[n][T].chords)))).toBe(longest);
    }
  });
});

describe('what is left', () => {
  /** Lines, corner arcs, and configurations whose three corners all have the innermost arc, in the reduced metatiles of a level. */
  const left = (rule: string, combo: string, level: number): number[] => {
    const s = depokedState(digits(rule), combo, level, { corners: 'circles' });
    const inner = (T: HexType, c: number): boolean => cornerArcs(s[T], c).some((a) => a.depth[0] === 0 && a.depth[1] === 0);
    return [
      HEX_TYPES.reduce((a, T) => a + s[T].mate.length / 2, 0),
      HEX_TYPES.reduce((a, T) => a + [0, 1, 2, 3, 4, 5].reduce((x, c) => x + cornerArcs(s[T], c).length, 0), 0),
      vertexAtlas().filter((g) => g.every((y) => inner(y.type, y.corner))).length,
    ];
  };

  it('corner arcs remain where not every corner of the class has one, and in 01234568 · 400420040 one configuration keeps a circle at even levels', () => {
    expect([5, 6].map((n) => left('023468', '110000001', n))).toEqual([[26, 14, 0], [30, 21, 0]]);
    expect([5, 6].map((n) => left('01234568', '400420040', n))).toEqual([[17, 17, 0], [10, 3, 1]]);
  });
});

describe('tile counts and the catalogue with circles removed', () => {
  const R = [0, 2, 3, 4, 6, 8], combo = '110000001', opts: ReduceOptions = { corners: 'circles' };

  it('every circle removed by level 2 is a circuit of the full supertiles by level 6, of the same tile count; those of level 4 by level 8 (CORNERS_DEEP=1)', () => {
    // a circle of this combination is round a vertex of class 5, which is a vertex of the supertiles of the next levels too,
    // so the full supertiles close it several levels later
    const [upTo, top] = process.env.CORNERS_DEEP ? [4, 8] : [2, 6];
    const sizes = new Set<bigint>();
    let raw = fullStates('023468', combo, 0)[0];
    for (let level = 1; level <= top; level++) {
      for (const T of HEX_TYPES) {
        const c = compose(raw, T), typeOf = new Map(c.kids.map((k) => [k.slot, k.type]));
        for (const w of c.circuits) sizes.add(w.reduce((a, e) => a + BigInt(raw[typeOf.get(e.slot)!].chords[e.pos]), 0n));
      }
      raw = step(raw).state;
    }
    let circles = 0;
    for (let level = 0; level <= upTo; level++) for (const c of depokedCircuits(R, combo, level, opts)) {
      if (c.kind !== 'corners') continue;
      circles++;
      expect(c.round!.map((y) => y.type)).toContain(c.type);
      expect(cornerClasses()[5].configs.map(configName)).toContain(configName(c.round!));
      expect(sizes, `level ${level}: ${c.tiles}`).toContain(c.tiles);
    }
    expect(circles).toBe(upTo === 4 ? 12 : 6);
  });

  it('no configuration of corner classes 0, 4 and 5 occurs inside a supertile; a child at a supertile corner is of class 0, 1 or 5, and at a corner of class 5 of class 5', () => {
    const cls = cornerClasses();
    const classOf = (T: HexType, c: number): number => cls.findIndex((k) => k.corners.some((y) => y.type === T && y.corner === c));
    const inside = new Set<number>();
    for (const P of HEX_TYPES) {
      const glue = new Map<string, { s: number; e: number }>();
      for (const [a, b] of gluedPairs(P)) { glue.set(`${a.s}.${a.e}`, b); glue.set(`${b.s}.${b.e}`, a); }
      for (let s = 0; s < 8; s++) for (let c = 0; c < 6; c++) {
        if (!childType(P, s)) continue;
        // all three edges at the child's corner glued inside P
        const next = glue.get(`${s}.${(c + 1) % 6}`);
        if (next && glue.has(`${next.s}.${(next.e + 1) % 6}`) && glue.has(`${s}.${c}`)) inside.add(classOf(childType(P, s)!, c));
      }
    }
    expect([...inside].sort()).toEqual([1, 2, 3]);
    const atCorner = new Set<number>();
    for (const P of HEX_TYPES) for (let J = 0; J < 6; J++) {
      // the first part of edge J + 1 is the child edge that ends at corner J
      const first = edgeParts(P, (J + 1) % 6)[0], k = classOf(childType(P, first.s)!, first.e);
      atCorner.add(k);
      if (classOf(P, J) === 5) expect(k).toBe(5);
      if (k === 5) expect([4, 5]).toContain(classOf(P, J));
    }
    expect([...atCorner].sort()).toEqual([0, 1, 5]);
  });

  it('023468 · 110000001 has a catalogue: the recurrence gives every circuit at every level, the circles round corners among them, checked six periods on', () => {
    const borders = new Borders(R, combo, { depoked: true, corners: 'circles' });
    for (let l = 1; !borders.repeat(); l++) borders.state(l);
    const cat = catalogue(borders)!;
    expect(cat.start).toBe(3);
    expect(cat.period).toBe(2);
    expect(cat.classes.filter((c) => c.kind === 'corners').length).toBe(6);
    for (const c of cat.classes) if (c.kind === 'corners') expect(c.round).toBeDefined();
    const top = cat.start + 6 * cat.period + 1;
    borders.state(top);
    expect(verify(borders, cat, top)).toBeNull();
  });
});
