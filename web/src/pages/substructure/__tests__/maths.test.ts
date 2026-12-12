/**
 * The numbers quoted in docs/research/repeating-substructures/MATHS.md.
 * SUBSTRUCTURE_DEEP=1 adds one more level to every table of the rules whose crossings grow.
 */
import { describe, expect, it } from 'vitest';
import { HEX_TYPES, edgeClass } from '../../../core';
import { adjacencies, neighboursByEdge } from '../../harmonicProof/adjacency';
import { LINE_COMBO, LINE_RULE } from '../../metaExplorer/line';
import { baseState, sameState, step, type State } from '../../period/period';
import { ruleOptions } from '../../shapes/circuitShapes';
import {
  EDGES, carry, components, countCrossings, countMarks, edgeKey, induce, isClosed, largestClosed, longest, partsMatrix, restrict, sparseEdges,
  type Labels, type Marks,
} from '../maths';

const DEEP = process.env.SUBSTRUCTURE_DEEP === '1';
const { sparse } = sparseEdges();
const DENSE = ['Delta.2', 'Pi.1', 'Sigma.2', 'Phi.2', 'Phi.3', 'Phi.4', 'Psi.1', 'Psi.2', 'Psi.3', 'Psi.4'];

const levels = (rule: readonly number[], combo: string, top: number): State[] => {
  const out: State[] = [baseState(rule, [...combo].map(Number))];
  for (let n = 1; n <= top; n++) out.push(step(out[n - 1]).state);
  return out;
};
const withChords = (a: State, b: State): boolean => sameState(a, b) && HEX_TYPES.every((T) => a[T].chords.every((c, i) => c === b[T].chords[i]));
const marksOf = (l: Labels): Marks => Object.fromEntries(HEX_TYPES.map((T) => [T, Uint8Array.from(l[T], (x) => (x >= 0 ? 1 : 0))])) as unknown as Marks;
const longestLine = (s: State): number => Math.max(0, ...HEX_TYPES.map((T) => Math.max(0, ...s[T].chords)));
const onSparse = (s: State): number => HEX_TYPES.reduce((a, T) => a + s[T].perEdge.reduce((x, m, j) => x + (sparse.has(edgeKey(T, j)) ? m : 0), 0), 0);

/** A pairing of points round a circle has no two pairs that separate each other. */
function nonCrossing(mate: Int32Array): boolean {
  const open: number[] = [];
  for (let p = 0; p < mate.length; p++) {
    if (mate[p] > p) open.push(p);
    else if (open.pop() !== mate[p]) return false;
  }
  return open.length === 0;
}

describe('sparse and dense edges', () => {
  it('44 of the 54 edge kinds are sparse; the dense ones are listed', () => {
    expect(EDGES.length).toBe(54);
    expect(EDGES.map((e) => edgeKey(e.T, e.j)).filter((k) => !sparse.has(k))).toEqual(DENSE);
    // Every dense edge has class 0 or 5, and both classes have dense edges.
    expect([...new Set(EDGES.filter((e) => !sparse.has(edgeKey(e.T, e.j))).map((e) => Math.abs(edgeClass(e.T, e.j))))].sort()).toEqual([0, 5]);
  });

  it('a dense edge is a part, at some depth, of an edge that contains two copies of itself; a sparse edge is not', () => {
    const E = partsMatrix();
    const mul = (A: number[][], B: number[][]): number[][] => A.map((r) => B[0].map((_, j) => r.reduce((a, v, k) => a + v * B[k][j], 0)));
    const pows: number[][][] = [E.map((_, i) => E.map((_, j) => (i === j ? 1 : 0)))];
    for (let k = 1; k <= 54; k++) pows.push(mul(pows[k - 1], E));
    const doubling = EDGES.map((_, x) => x).filter((x) => pows.some((P) => P[x][x] >= 2));
    EDGES.forEach((e, y) => {
      const inside = doubling.some((x) => pows.some((P) => P[x][y] >= 1));
      expect(inside).toBe(!sparse.has(edgeKey(e.T, e.j)));
    });
  });

  it('101 ordered pairs of edges meet, at most 4 per edge', () => {
    expect(adjacencies().length).toBe(101);
    expect(Math.max(...[...neighboursByEdge().values()].map((v) => v.length))).toBe(4);
  });
});

interface Row { base: number; crossings: number; onSparse: number; kept: number; components: number; longest: number }

/** Per base level: the largest marking that can repeat, and whether any of its components has a longer line at a later level. */
function survey(rule: readonly number[], combo: string, top: number): { rows: Row[]; grew: number; settled: string[] } {
  const st = levels(rule, combo, top);
  const rows: Row[] = [];
  const settled: string[] = [];
  let grew = 0;
  for (let n0 = 0; n0 <= top; n0++) {
    const { labels, count } = components(st[n0], sparse);
    const marks = largestClosed(st[n0], sparse);
    // Two computations of the same marking: striking out, and components.
    for (const T of HEX_TYPES) expect([...marks[T]]).toEqual([...marksOf(labels)[T]]);
    expect(isClosed(st[n0], marks)).toBe(true);
    for (const T of HEX_TYPES) expect(nonCrossing(st[n0][T].mate)).toBe(true);
    const at = longest(st[n0], labels, count);
    rows.push({ base: n0, crossings: countCrossings(st[n0]), onSparse: onSparse(st[n0]), kept: countMarks(marks), components: count, longest: Math.max(0, ...at) });
    if (!count) continue;
    let l = labels, m = marks;
    const reduced: State[] = [restrict(st[n0], m)];
    for (let n = n0; n < top; n++) {
      l = carry(st[n], l);
      m = induce(st[n], m);
      expect(isClosed(st[n + 1], m)).toBe(true); // T1
      const r = restrict(st[n + 1], m);
      expect(withChords(step(reduced[reduced.length - 1]).state, r)).toBe(true); // T2
      for (const T of HEX_TYPES) expect(nonCrossing(r[T].mate)).toBe(true);
      reduced.push(r);
      const later = longest(st[n + 1], l, count);
      for (let k = 0; k < count; k++) if (later[k] > at[k]) grew++;
    }
    for (let a = 0; a < reduced.length; a++) {
      const b = reduced.findIndex((r, i) => i > a && withChords(reduced[a], r));
      if (b > a) { settled.push(`base ${n0}: from ${n0 + a}, period ${b - a}`); break; }
    }
  }
  return { rows, grew, settled };
}

describe('rule 128', () => {
  it('the infinite line: every crossing is in one component, the borders repeat with period 2 from level 1, and the longest line grows every level', () => {
    const st = levels(LINE_RULE, LINE_COMBO, 9);
    for (let n = 0; n <= 9; n++) {
      const { labels, count } = components(st[n], sparse);
      expect(count).toBe(1);
      expect(HEX_TYPES.every((T) => labels[T].every((x) => x === 0))).toBe(true);
    }
    expect(st.map(countCrossings)).toEqual([28, 54, 54, 54, 54, 54, 54, 54, 54, 54]);
    expect(sameState(st[1], st[2])).toBe(false);
    expect(sameState(st[1], st[3])).toBe(true);
    expect(st.map(longestLine)).toEqual([1, 9, 83, 667, 5265, 41465, 326467, 2570283, 20235809, 159316201]);
  });

  it('all 32 combinations: every crossing is on a sparse edge at every level; 11 have lines that grow, 21 settle with line lengths fixed', () => {
    const opts = ruleOptions('hex', [1, 2, 8]);
    let combos: string[] = [''];
    for (const o of opts) combos = combos.flatMap((c) => o.map((_, d) => c + d));
    expect(combos.length).toBe(32);
    let settle = 0, grow = 0;
    const growers: string[] = [];
    for (const c of combos) {
      const st = levels([1, 2, 8], c, 14);
      for (const s of st) expect(onSparse(s)).toBe(countCrossings(s));
      for (const s of st) expect(countMarks(largestClosed(s, sparse))).toBe(countCrossings(s));
      const repeats = st.some((a, i) => st.some((b, j) => j > i && withChords(a, b)));
      const mx = st.map(longestLine);
      const grows = mx.every((v, i) => i === 0 || v > mx[i - 1]);
      expect(repeats).toBe(!grows);
      if (repeats) settle++;
      else { grow++; growers.push(`${c}:${components(st[6], sparse).count}`); }
    }
    expect([settle, grow]).toEqual([21, 11]);
    // The growing ones, each with its number of components at level 6.
    expect(growers).toEqual([
      '000000000:6', '000010000:1', '000100000:1', '001000000:6', '001010000:1', '001100000:1',
      '010000000:6', '010010000:1', '010100000:1', '011000000:6', '011100000:1',
    ]);
  }, 120_000);
});

describe('rules whose crossings grow', () => {
  it('023468 · 110000001: a marking that can repeat exists from level 3; none of its components has a line that grows', () => {
    const { rows, grew, settled } = survey([0, 2, 3, 4, 6, 8], '110000001', DEEP ? 7 : 6);
    expect(rows.slice(0, 7)).toEqual([
      { base: 0, crossings: 34, onSparse: 32, kept: 0, components: 0, longest: 0 },
      { base: 1, crossings: 70, onSparse: 60, kept: 0, components: 0, longest: 0 },
      { base: 2, crossings: 214, onSparse: 172, kept: 0, components: 0, longest: 0 },
      { base: 3, crossings: 814, onSparse: 636, kept: 192, components: 10, longest: 71 },
      { base: 4, crossings: 3366, onSparse: 2612, kept: 1342, components: 66, longest: 71 },
      { base: 5, crossings: 14166, onSparse: 10972, kept: 6312, components: 313, longest: 71 },
      { base: 6, crossings: 59926, onSparse: 46396, kept: 29874, components: 1388, longest: 1488 },
    ]);
    if (DEEP) expect(rows[7]).toEqual({ base: 7, crossings: 253758, onSparse: 196444, kept: 129832, components: DEEP_023468_COMPONENTS, longest: 1488 });
    expect(grew).toBe(0);
    expect(settled[0]).toBe('base 3: from 4, period 2');
  }, 1_200_000);

  it('15, all four combinations: a marking that can repeat exists from level 1; none of its components has a line that grows', () => {
    const top = DEEP ? 6 : 5;
    const a = survey([1, 5], '000000000', top);
    expect(a.rows.slice(0, 6)).toEqual([
      { base: 0, crossings: 20, onSparse: 12, kept: 0, components: 0, longest: 0 },
      { base: 1, crossings: 126, onSparse: 94, kept: 68, components: 11, longest: 2 },
      { base: 2, crossings: 584, onSparse: 448, kept: 368, components: 57, longest: 2 },
      { base: 3, crossings: 2534, onSparse: 1958, kept: 1648, components: 257, longest: 2 },
      { base: 4, crossings: 10784, onSparse: 8344, kept: 7060, components: 1099, longest: 2 },
      { base: 5, crossings: 45742, onSparse: 35406, kept: 29996, components: 4671, longest: 2 },
    ]);
    if (DEEP) expect(a.rows[6]).toEqual({ base: 6, crossings: 193816, onSparse: 150032, kept: 127144, components: DEEP_15_COMPONENTS, longest: 2 });
    expect(a.grew).toBe(0);
    expect(a.settled.slice(0, 2)).toEqual(['base 1: from 2, period 2', 'base 2: from 3, period 2']);
    const others = ['000010000', '000000010', '000010010'].map((c) => survey([1, 5], c, top - 1));
    expect(others.map((s) => s.grew)).toEqual([0, 0, 0]);
    expect(others.map((s) => s.rows.map((r) => r.kept))).toEqual(OTHER_15_KEPT.map((x) => x.slice(0, top)));
    expect(others.map((s) => s.rows.map((r) => r.longest))).toEqual(OTHER_15_LONGEST.map((x) => x.slice(0, top)));
  }, 1_200_000);
});

const DEEP_023468_COMPONENTS = 5957;
const DEEP_15_COMPONENTS = 19797;
const OTHER_15_KEPT = [[0, 34, 368, 1648, 7060, 29996], [0, 38, 330, 1610, 7022, 29958], [0, 30, 330, 1610, 7022, 29958]];
const OTHER_15_LONGEST = [[0, 2, 5, 5, 5, 5], [0, 2, 4, 4, 4, 4], [0, 2, 4, 4, 4, 4]];
