import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { HEX_TYPES, childType, comboDigitsFromIndex, comboOptionCounts, edgeClass, locateChildEdge, neighbourOf, type Address, type HexType } from '../../../core';
import { adjacencies } from '../../../pages/harmonicProof/adjacency';
import { baseState, expand, sameState, step, type State } from '../../../pages/period/period';
import { bundles, certainPokes, depokeAll, depokeStep, depokedLines, depokedState, depokeSteps, edgeClasses, removableOrbits } from '../depoke';
import { crossings, depokeRow, type DepokeRow } from '../depokeReport';

vi.setConfig({ testTimeout: 600000 });

const digits = (s: string): number[] => [...s].map(Number);
const fullStates = (rule: string, combo: string, top: number): State[] => {
  const out = [baseState(digits(rule), digits(combo))];
  while (out.length <= top) out.push(step(out[out.length - 1]).state);
  return out;
};
const combosOf = (rule: string): string[] => {
  const counts = comboOptionCounts('hex', digits(rule));
  return Array.from({ length: counts.reduce((a, b) => a * b, 1) }, (_, i) => comboDigitsFromIndex(counts, i).join(''));
};

/** Every tile of a level-`depth` supertile of type `root`, as an address. */
function tilesOf(root: HexType, depth: number): Address[] {
  let at: Address[] = [{ leaf: root, path: [] }];
  for (let d = 0; d < depth; d++) {
    const next: Address[] = [];
    for (const a of at) for (let s = 0; s < 8; s++) {
      const t = childType(a.leaf, s);
      if (t) next.push({ leaf: t, path: [{ slot: s, parent: a.leaf }, ...a.path] });
    }
    at = next;
  }
  return at;
}

/** The edge of a tile's level-k ancestor that the tile's edge lies on, for k = 0 up to `below` − 1. */
function edgesUp(a: Address, edge: number, below: number): number[] {
  const out = [edge];
  for (let k = 0; k + 1 < below; k++) {
    const loc = locateChildEdge(a.path[k].parent, a.path[k].slot, out[k]);
    if (loc.kind !== 'outside') throw new Error('the edge is inside an ancestor below the meeting level');
    out.push(loc.j);
  }
  return out;
}

/** By level k: the (type, edge) pairs of level-k supertiles that lie against each other inside the level-`depth` supertiles of all nine types. */
function meetingsBuilt(depth: number): Set<string>[] {
  const seen = Array.from({ length: depth }, () => new Set<string>());
  for (const root of HEX_TYPES) for (const a of tilesOf(root, depth)) for (let e = 0; e < 6; e++) {
    const n = neighbourOf(a, e);
    if (!n.ok) continue;
    // the two tiles are in different level-k supertiles for every k below n.level
    const mine = edgesUp(a, e, n.level), theirs = edgesUp(n.address, n.edge, n.level);
    for (let k = 0; k < n.level; k++) {
      const T = k === 0 ? a.leaf : a.path[k - 1].parent, U = k === 0 ? n.address.leaf : n.address.path[k - 1].parent;
      seen[k].add(`${T}.${mine[k]}|${U}.${theirs[k]}`);
    }
  }
  return seen;
}

describe('which metatiles can lie across an edge', () => {
  const allowed = new Set(adjacencies().map((a) => `${a.T}.${a.j}|${a.U}.${a.jj}`));

  it('a level-k edge has a kind (type, edge) and the pairs that meet in built supertiles are adjacencies() at every level', () => {
    const built = meetingsBuilt(5);
    // levels 0 to 2 of a level-5 supertile: every pair that occurs is allowed, and all 101 allowed pairs occur
    for (let k = 0; k <= 2; k++) {
      for (const pair of built[k]) expect(allowed.has(pair), `level ${k}: ${pair}`).toBe(true);
      expect(built[k].size, `level ${k}`).toBe(101);
    }
    expect(allowed.size).toBe(101);
    for (let k = 3; k <= 4; k++) for (const pair of built[k]) expect(allowed.has(pair)).toBe(true);
  }, 120000);

  it('is fewer than the pairs with opposite edge classes: 101 of 264', () => {
    let opposite = 0;
    for (const T of HEX_TYPES) for (let j = 0; j < 6; j++) for (const U of HEX_TYPES) for (let jj = 0; jj < 6; jj++) {
      const meets = allowed.has(`${T}.${j}|${U}.${jj}`);
      if (edgeClass(T, j) === -edgeClass(U, jj)) opposite++;
      else expect(meets).toBe(false);
    }
    expect(opposite).toBe(264);
  });

  it('has 13 edge classes; in each, the edges need not all meet each other, and only the class-0 one lies both ways round', () => {
    const cs = edgeClasses();
    expect(cs.length).toBe(13);
    expect(cs.filter((c) => c.twoWay).map((c) => [...new Set(c.edges.map((e) => Math.abs(edgeClass(e.type, e.edge))))])).toEqual([[0]]);
    for (const c of cs) expect(new Set(c.edges.map((e) => Math.abs(edgeClass(e.type, e.edge)))).size).toBe(1);
    // complete: every edge of one side meets every edge of the other
    const complete = cs.filter((c) => {
      const kinds = new Set(c.edges.map((e) => `${e.type}.${e.edge}`));
      return [...kinds].every((x) => [...kinds].every((y) => edgeClass(...split(x)) !== -edgeClass(...split(y)) || allowed.has(`${x}|${y}`)));
    });
    expect(complete.length).toBe(7);
  });
});

const split = (k: string): [HexType, number] => [k.split('.')[0] as HexType, Number(k.split('.')[1])];

/**
 * A level-(level + depth) supertile cut into its level-`level` pieces: the
 * full lines on one strand of the patch share a number in `strand`, strands
 * that reach the outside of the patch are in `open`, and `deep[k]` says
 * piece k is at least `far` pieces away from any piece on the outside.
 */
function patch(states: readonly State[], level: number, root: HexType, depth: number, far: number) {
  const x = expand(states, level + depth, root, depth);
  const base: number[] = [];
  let n = 0;
  for (const p of x.pieces) { base.push(n); n += states[level][p.type].mate.length; }
  const up = Int32Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
  const join = (i: number, j: number): void => { up[find(i)] = find(j); };
  x.pieces.forEach((p, k) => states[level][p.type].mate.forEach((q, i) => join(base[k] + i, base[k] + q)));
  const next: number[][] = x.pieces.map(() => []);
  for (const [a, b] of x.welds) { join(base[a.piece] + a.pos, base[b.piece] + b.pos); next[a.piece].push(b.piece); next[b.piece].push(a.piece); }
  const open = new Set(x.border.map((c) => find(base[c.piece] + c.pos)));
  const dist = new Int32Array(x.pieces.length).fill(-1);
  let ring = [...new Set(x.border.map((c) => c.piece))];
  for (const k of ring) dist[k] = 0;
  for (let d = 1; ring.length; d++) {
    const out: number[] = [];
    for (const k of ring) for (const m of next[k]) if (dist[m] < 0) { dist[m] = d; out.push(m); }
    ring = out;
  }
  return { pieces: x.pieces, strand: (k: number, pos: number): number => find(base[k] + pos), open, deep: Array.from(dist, (d) => d < 0 || d >= far) };
}

describe('a depoke step', () => {
  const cases: [string, string, number][] = [['258', '001010110', 4], ['258', '011110100', 4], ['023468', '110000001', 4], ['01234568', '400420040', 3], ['128', '010100000', 4], ['15', '000000000', 3]];

  it('keeps the metatiles a chord system: mates pair up and edges that meet have equally many crossings', () => {
    for (const [rule, combo, top] of cases) for (const full of fullStates(rule, combo, top)) {
      for (const s of depokeAll(full).steps) {
        for (const T of HEX_TYPES) {
          const b = s.state[T];
          expect(b.mate.length).toBe(b.perEdge.reduce((x, y) => x + y, 0));
          for (let p = 0; p < b.mate.length; p++) { expect(b.mate[b.mate[p]]).toBe(p); expect(b.mate[p]).not.toBe(p); }
        }
        for (const a of adjacencies()) expect(s.state[a.T].perEdge[a.j]).toBe(s.state[a.U].perEdge[a.jj]);
      }
    }
  });

  it('removes a pair as a join only where every type across the edge has a turn', () => {
    let joins = 0, turns = 0;
    for (const [rule, combo, top] of cases) for (const full of fullStates(rule, combo, top)) for (const s of depokeAll(full).steps) for (const T of HEX_TYPES) {
      for (const r of s.types[T].removed) {
        if (r.kind === 'join') { joins++; expect(r.cases.every((c) => c.turn)).toBe(true); expect(r.lines[0]).not.toBe(r.lines[1]); }
        else { turns++; expect(r.lines[0]).toBe(r.lines[1]); }
        expect(r.cases.length).toBeGreaterThan(0);
      }
    }
    expect(joins).toBeGreaterThan(0);
    expect(turns).toBeGreaterThan(0);
  });

  it('ends in the same metatiles whichever end orbits are chosen from, and one orbit at a time', () => {
    for (const [rule, combo, top] of cases) for (const full of fullStates(rule, combo, top)) {
      const a = depokeAll(full).state;
      expect(sameState(a, depokeAll(full, { order: 'down' }).state)).toBe(true);
      if (crossings(full) < 4000) {
        expect(sameState(a, depokeAll(full, { limit: 1 }).state)).toBe(true);
        expect(sameState(a, depokeAll(full, { limit: 1, order: 'down' }).state)).toBe(true);
      }
      expect(removableOrbits(a)).toBe(0);
      expect(depokeStep(a)).toBeNull();
    }
  }, 120000);

  it('commutes with substitution: the depoked step of the depoked level below is the depoked level', () => {
    for (const [rule, combo, top] of cases) {
      const full = fullStates(rule, combo, top + 1);
      for (let n = 0; n <= top; n++) {
        const below = depokeAll(full[n]);
        expect(sameState(depokeAll(step(below.state).state).state, depokeAll(full[n + 1]).state)).toBe(true);
        // and after any number of steps, not only at the end
        for (const s of below.steps) expect(sameState(depokeAll(step(s.state).state).state, depokeAll(full[n + 1]).state)).toBe(true);
        expect(sameState(depokedState(digits(rule), combo, n), below.state)).toBe(true);
      }
    }
  });

  it('keeps every strand: in a built patch, the full lines sent to one depoked line lie on one strand, and those sent to a closed circuit on a strand that closes', () => {
    let lines = 0, merged = 0, closed = 0;
    for (const [rule, combo, level] of [['258', '001010110', 2], ['258', '011110100', 2], ['258', '000110100', 1], ['023468', '110000001', 2], ['01234568', '400420040', 2]] as const) {
      const states = fullStates(rule, combo, level + 3);
      const steps = depokeAll(states[level]).steps.length;
      const maps = Object.fromEntries(HEX_TYPES.map((T) => [T, depokedLines(digits(rule), combo, level, T)]));
      for (const root of ['Gamma', 'Psi'] as const) {
        const pt = patch(states, level, root, 3, steps);
        expect(pt.deep.filter(Boolean).length).toBeGreaterThan(20);
        pt.pieces.forEach((piece, k) => {
          if (!pt.deep[k]) return;
          const { into } = maps[piece.type];
          const strandOf = new Map<number, number>();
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
    expect(closed).toBeGreaterThan(0);
  }, 120000);
});

describe('the interface', () => {
  const rule = [2, 5, 8], combo = '001010110';

  it('depokeSteps replays to depokedState, each iteration on the state before it', () => {
    for (let level = 0; level <= 4; level++) {
      const full = fullStates('258', combo, level)[level];
      for (const T of HEX_TYPES) {
        const its = depokeSteps(rule, combo, level, T);
        let before = full[T];
        for (const it of its) {
          expect(it.state.mate.length).toBe(before.mate.length - 2 * it.removed.length);
          expect(it.from.length).toBe(it.state.mate.length);
          const o = [0];
          for (const m of before.perEdge) o.push(o[o.length - 1] + m);
          for (const r of it.removed) {
            const p = o[r.edge] + r.i;
            expect(r.i + 1).toBeLessThan(before.perEdge[r.edge]);
            expect(r.kind === 'turn').toBe(before.mate[p] === p + 1);
            expect(it.from.includes(p) || it.from.includes(p + 1)).toBe(false);
            expect(r.lines).toEqual([Math.min(p, before.mate[p]), Math.min(p + 1, before.mate[p + 1])]);
          }
          before = it.state;
        }
        const end = depokedState(rule, combo, level)[T];
        expect(Array.from(before.mate)).toEqual(Array.from(end.mate));
        expect(before.perEdge).toEqual(end.perEdge);
      }
    }
  });

  it('depokedLines sends every line of the full metatile to a depoked line, a removed turn or a closed circuit', () => {
    for (const [r, c, level] of [['258', combo, 4], ['258', '011110100', 3], ['023468', '110000001', 4]] as const) {
      const full = fullStates(r, c, level)[level];
      for (const T of HEX_TYPES) {
        const { into, at } = depokedLines(digits(r), c, level, T), end = depokedState(digits(r), c, level)[T];
        expect(into.length).toBe(full[T].mate.length);
        expect(at.length).toBe(end.mate.length);
        for (let p = 0; p < into.length; p++) expect(into[p]).toBe(into[full[T].mate[p]]);
        // a depoked crossing is the full crossing it came from, and its line is the depoked line through it
        for (let q = 0; q < at.length; q++) {
          expect(into[at[q]]).toBe(Math.min(q, end.mate[q]));
          if (q > 0) expect(at[q]).toBeGreaterThan(at[q - 1]);
        }
        // tiles passed add up: a depoked line's are those of the full lines sent to it
        const tiles = new Float64Array(at.length);
        for (let p = 0; p < into.length; p++) if (into[p] >= 0 && full[T].mate[p] > p) tiles[into[p]] += full[T].chords[p];
        const its = depokeSteps(digits(r), c, level, T), last = its.length ? its[its.length - 1].state : full[T];
        for (let q = 0; q < at.length; q++) if (end.mate[q] > q) expect(tiles[q]).toBe(last.chords[q]);
        expect(Math.min(...into)).toBeGreaterThanOrEqual(-2);
      }
    }
  });

  it('bundles keep one line of each run of parallel lines and count the run', () => {
    for (const [r, c, level] of [['01234568', '400420040', 6], ['258', combo, 3]] as const) {
      for (const T of HEX_TYPES) {
        const b = depokedState(digits(r), c, level)[T], x = bundles(b);
        let lines = 0;
        for (let k = 0; k < x.width.length; k++) { expect(x.width[k]).toBe(x.width[x.border.mate[k]]); if (x.border.mate[k] > k) lines += x.width[k]; }
        expect(lines).toBe(b.mate.length / 2);
        expect(bundles(x.border).border.mate.length).toBe(x.border.mate.length);
      }
    }
  });
});

describe('numbers of DEPOKE.md', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const rows = readFileSync(resolve(here, 'depoke.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as DepokeRow);
  const deep = !!process.env.DEPOKE_DEEP;

  it('recomputes the saved rows (levels 0 to 4; every level with DEPOKE_DEEP=1)', () => {
    for (const row of rows) {
      const top = deep ? row.levels.length - 1 : Math.min(4, row.levels.length - 1);
      if (!deep && row.rule === '258' && row.combo !== '001010110' && Number.parseInt(row.combo, 2) % 7 !== 0) continue;
      expect(depokeRow(row.rule, row.combo, top).levels).toEqual(row.levels.slice(0, top + 1));
    }
  }, 3600000);

  it('every saved level is the same from the level below and in the other order', () => {
    expect(rows.length).toBe(64 + 4);
    for (const row of rows) for (const l of row.levels) { expect(l.sameFromBelow).toBe(true); expect(l.sameOtherOrder).toBe(true); }
  });

  const period = (rule: string, combo: string, top: number): { start: number; length: number } | null => {
    const s = Array.from({ length: top + 1 }, (_, n) => depokedState(digits(rule), combo, n));
    for (let n = 1; n <= top; n++) for (let k = 1; k <= n; k++) if (sameState(s[n], s[n - k])) return { start: n - k, length: k };
    return null;
  };

  it('all 64 combinations of rule 258 have depoked metatiles that repeat, with period 1 or 2 from level 3 at the latest', () => {
    const tally = new Map<string, number>();
    for (const combo of combosOf('258')) {
      const p = period('258', combo, 12)!;
      expect(p).not.toBeNull();
      expect(p.length).toBeLessThanOrEqual(2);
      expect(p.start).toBeLessThanOrEqual(3);
      const n = crossings(depokedState([2, 5, 8], combo, 12));
      tally.set(`${p.length}:${n}`, (tally.get(`${p.length}:${n}`) ?? 0) + 1);
      expect(certainPokes(depokedState([2, 5, 8], combo, 12)).certain).toBe(0);
    }
    expect(period('258', '001010110', 12)).toEqual({ start: 1, length: 2 });
    // period:crossings at level 12 -> combinations
    expect(Object.fromEntries(tally)).toEqual({ '1:38': 32, '1:48': 4, '1:70': 5, '1:78': 16, '2:48': 6, '2:66': 1 });
  });

  it('258 · 001010110: from level 2 no line of a full metatile crosses it, and every depoked line joins two edges', () => {
    const full = fullStates('258', '001010110', 6);
    const ends = (b: State[HexType]): [number, number][] => {
      const o = [0];
      for (const m of b.perEdge) o.push(o[o.length - 1] + m);
      const edge = (p: number): number => o.findIndex((x, j) => p >= x && p < o[j + 1]);
      return Array.from(b.mate).flatMap((q, p) => (q > p ? [[edge(p), edge(q)] as [number, number]] : []));
    };
    const rows = full.map((f, n) => {
      const all = HEX_TYPES.flatMap((T) => ends(f[T])), through = all.filter(([a, b]) => a !== b);
      const d = HEX_TYPES.flatMap((T) => ends(depokedState([2, 5, 8], '001010110', n)[T]));
      // the most full lines sent to one depoked line
      let most = 0;
      for (const T of HEX_TYPES) {
        const count = new Map<number, number>(), { into } = depokedLines([2, 5, 8], '001010110', n, T);
        into.forEach((k, p) => { if (k >= 0 && f[T].mate[p] > p) { count.set(k, (count.get(k) ?? 0) + 1); most = Math.max(most, count.get(k)!); } });
      }
      return [all.length, through.length, through.filter(([a, b]) => (b - a + 6) % 6 !== 1 && (b - a + 6) % 6 !== 5).length, d.length, d.filter(([a, b]) => a !== b).length, most];
    });
    // full lines, of them joining two edges, of them joining edges that are not neighbours, depoked lines, of them joining two edges, most full lines in one depoked line
    expect(rows).toEqual([
      [15, 15, 8, 15, 15, 1],
      [71, 43, 13, 24, 24, 5],
      [301, 55, 0, 24, 24, 14],
      [1275, 57, 0, 24, 24, 57],
      [5401, 55, 0, 24, 24, 233],
      [22879, 57, 0, 24, 24, 989],
      [96917, 55, 0, 24, 24, 4181],
    ]);
  });

  it('128 · 010100000 and 15 · 000000000 repeat; 023468 · 110000001 and 01234568 · 400420040 do not to level 30, but their bundle pictures do with period 2', () => {
    expect(period('128', '010100000', 12)).toEqual({ start: 0, length: 2 });
    expect(period('15', '000000000', 12)).toEqual({ start: 0, length: 1 });
    for (const [rule, combo, from, gain] of [['023468', '110000001', 3, 76], ['01234568', '400420040', 2, 40]] as const) {
      expect(period(rule, combo, 30)).toBeNull();
      const s = (n: number): State => depokedState(digits(rule), combo, n);
      for (let n = from + 2; n <= 30; n++) {
        for (const T of HEX_TYPES) {
          const a = bundles(s(n)[T]), b = bundles(s(n - 2)[T]);
          expect(Array.from(a.border.mate)).toEqual(Array.from(b.border.mate));
          expect(a.border.perEdge).toEqual(b.border.perEdge);
          // a bundle is as wide as two levels down, or two lines wider
          a.width.forEach((w, k) => expect([0, 2]).toContain(w - b.width[k]));
        }
        expect(crossings(s(n)) - crossings(s(n - 2))).toBe(gain);
      }
    }
  });
});
