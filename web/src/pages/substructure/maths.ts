/**
 * Closed sets of strands (docs/research/repeating-substructures/MATHS.md).
 *
 * A marking at level n picks crossings on the borders of the nine types'
 * level-n supertiles. It is closed when a marked crossing's mate is marked
 * and, wherever two edges can meet in the tiling, the crossing it meets is
 * marked. A closed marking's crossing counts stay bounded at every later
 * level exactly when it only marks crossings on sparse edges. This module
 * computes the sparse edges, the largest such marking of a level, the
 * marking it induces one level up, and the borders with only the marked
 * crossings kept.
 */
import { HEX_TYPES, childType, edgeParts, type HexType } from '../../core';
import { adjacencies, neighboursByEdge } from '../harmonicProof/adjacency';
import { compose, type Border, type State } from '../period/period';

/** Per type, by border position: 1 if the crossing is marked. */
export type Marks = Readonly<Record<HexType, Uint8Array>>;

export const edgeKey = (T: HexType, j: number): string => `${T}.${j}`;
export const EDGES: readonly { T: HexType; j: number }[] = HEX_TYPES.flatMap((T) => [0, 1, 2, 3, 4, 5].map((j) => ({ T, j })));

/** parts[x][y]: how many of the child edges making up edge x are edge y (both indices into `EDGES`). */
export function partsMatrix(): number[][] {
  const index = new Map(EDGES.map((e, i) => [edgeKey(e.T, e.j), i]));
  return EDGES.map(({ T, j }) => {
    const row = new Array<number>(EDGES.length).fill(0);
    for (const part of edgeParts(T, j)) row[index.get(edgeKey(childType(T, part.s)!, part.e))!]++;
    return row;
  });
}

/**
 * The sparse edges: edge y is sparse when the number of level-n edges of
 * kind y making up a level-(n + k) edge stays bounded as k grows, for every
 * kind of level-(n + k) edge. Column y of parts^k is followed until it
 * repeats (bounded) or an entry passes `limit` (not bounded).
 */
export function sparseEdges(limit = 1e9, maxSteps = 400): { sparse: Set<string>; steps: Map<string, number> } {
  const E = partsMatrix();
  const sparse = new Set<string>();
  const steps = new Map<string, number>();
  EDGES.forEach((e, y) => {
    let v: number[] = EDGES.map((_, x) => (x === y ? 1 : 0));
    const seen = new Set<string>([v.join()]);
    for (let k = 1; k <= maxSteps; k++) {
      v = E.map((row) => row.reduce((a, c, x) => a + c * v[x], 0));
      if (Math.max(...v) > limit) { steps.set(edgeKey(e.T, e.j), k); return; }
      const key = v.join();
      if (seen.has(key)) { sparse.add(edgeKey(e.T, e.j)); steps.set(edgeKey(e.T, e.j), k); return; }
      seen.add(key);
    }
    throw new Error(`${edgeKey(e.T, e.j)}: neither repeated nor passed the limit in ${maxSteps} steps`);
  });
  return { sparse, steps };
}

const offsetsOf = (b: Border): number[] => {
  const o = [0];
  for (const m of b.perEdge) o.push(o[o.length - 1] + m);
  return o;
};

const NB = neighboursByEdge(adjacencies());

/** Whether a marking is closed: mates agree, and meeting crossings agree across every adjacency. */
export function isClosed(state: State, marks: Marks): boolean {
  for (const T of HEX_TYPES) {
    const b = state[T], o = offsetsOf(b), mk = marks[T];
    for (let p = 0; p < mk.length; p++) {
      if (mk[p] !== mk[b.mate[p]]) return false;
    }
    for (let j = 0; j < 6; j++) for (const { U, jj } of NB.get(edgeKey(T, j)) ?? []) {
      const m = b.perEdge[j], uo = offsetsOf(state[U]);
      if (state[U].perEdge[jj] !== m) throw new Error('meeting edges differ in crossings');
      for (let i = 0; i < m; i++) if (mk[o[j] + i] !== marks[U][uo[jj] + m - 1 - i]) return false;
    }
  }
  return true;
}

/**
 * The largest closed marking inside `start` (default: every crossing on an
 * edge of `allowed`): crossings are struck out while a mate or a meeting
 * crossing is unmarked. Each crossing is struck at most once and each strike
 * looks at its mate and its meeting crossings, so the work is linear in the
 * crossings of the level.
 */
export function largestClosed(state: State, allowed: ReadonlySet<string>): Marks {
  const offs = Object.fromEntries(HEX_TYPES.map((T) => [T, offsetsOf(state[T])])) as Record<HexType, number[]>;
  const marks = {} as Record<HexType, Uint8Array>;
  const queue: { T: HexType; p: number }[] = [];
  for (const T of HEX_TYPES) {
    const mk = new Uint8Array(state[T].mate.length);
    for (let j = 0; j < 6; j++) {
      const on = allowed.has(edgeKey(T, j));
      for (let p = offs[T][j]; p < offs[T][j + 1]; p++) {
        if (on) mk[p] = 1;
        else queue.push({ T, p });
      }
    }
    marks[T] = mk;
  }
  // Every unmarked crossing strikes its mate and the crossings it meets.
  while (queue.length) {
    const { T, p } = queue.pop()!;
    const strike = (U: HexType, q: number): void => {
      if (marks[U][q]) { marks[U][q] = 0; queue.push({ T: U, p: q }); }
    };
    strike(T, state[T].mate[p]);
    let j = 0;
    while (p >= offs[T][j + 1]) j++;
    const i = p - offs[T][j], m = state[T].perEdge[j];
    for (const { U, jj } of NB.get(edgeKey(T, j)) ?? []) strike(U, offs[U][jj] + m - 1 - i);
  }
  return marks;
}

/** The marking one level up: a parent's border crossing is marked when the child crossing it is made of is. */
export function induce(prev: State, marks: Marks): Marks {
  const out = {} as Record<HexType, Uint8Array>;
  for (const P of HEX_TYPES) {
    const c = compose(prev, P);
    const type = new Map(c.kids.map((k) => [k.slot, k.type]));
    out[P] = Uint8Array.from(c.border, (x) => marks[type.get(x.slot)!][x.pos]);
  }
  return out;
}

/** The borders with only the marked crossings, renumbered in order along each edge. */
export function restrict(state: State, marks: Marks): State {
  const out = {} as Record<HexType, Border>;
  for (const T of HEX_TYPES) {
    const b = state[T], o = offsetsOf(b), mk = marks[T];
    const rank = new Int32Array(mk.length).fill(-1);
    let n = 0;
    for (let p = 0; p < mk.length; p++) if (mk[p]) rank[p] = n++;
    const perEdge = [0, 1, 2, 3, 4, 5].map((j) => { let c = 0; for (let p = o[j]; p < o[j + 1]; p++) c += mk[p]; return c; });
    const mate = new Int32Array(n), chords = new Float64Array(n);
    for (let p = 0; p < mk.length; p++) if (mk[p]) {
      if (!mk[b.mate[p]]) throw new Error('a marked crossing has an unmarked mate');
      mate[rank[p]] = rank[b.mate[p]];
      chords[rank[p]] = b.chords[p];
    }
    out[T] = { perEdge, mate, chords };
  }
  return out;
}

export const countMarks = (marks: Marks): number => HEX_TYPES.reduce((a, T) => a + marks[T].reduce((x, y) => x + y, 0), 0);
export const countCrossings = (state: State): number => HEX_TYPES.reduce((a, T) => a + state[T].mate.length, 0);

/** Per type, by border position: the component of the crossing, or −1. */
export type Labels = Readonly<Record<HexType, Int32Array>>;

/**
 * The components of a level: the finest partition of its crossings in which a
 * crossing shares a component with its mate and with every crossing it can meet.
 * A marking is closed exactly when it is a union of components. Only the components
 * whose crossings all lie on edges of `allowed` are numbered (0 to count − 1);
 * the rest get −1.
 */
export function components(state: State, allowed: ReadonlySet<string>): { labels: Labels; count: number } {
  const base = {} as Record<HexType, number>;
  let total = 0;
  for (const T of HEX_TYPES) { base[T] = total; total += state[T].mate.length; }
  const parent = new Int32Array(total).map((_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; }
    return x;
  };
  const union = (a: number, b: number): void => { a = find(a); b = find(b); if (a !== b) parent[a] = b; };
  const offs = Object.fromEntries(HEX_TYPES.map((T) => [T, offsetsOf(state[T])])) as Record<HexType, number[]>;
  const bad = new Uint8Array(total);
  for (const T of HEX_TYPES) {
    const b = state[T];
    for (let p = 0; p < b.mate.length; p++) union(base[T] + p, base[T] + b.mate[p]);
    for (let j = 0; j < 6; j++) {
      const m = b.perEdge[j];
      for (const { U, jj } of NB.get(edgeKey(T, j)) ?? []) {
        for (let i = 0; i < m; i++) union(base[T] + offs[T][j] + i, base[U] + offs[U][jj] + m - 1 - i);
      }
    }
  }
  for (const T of HEX_TYPES) for (let j = 0; j < 6; j++) {
    if (allowed.has(edgeKey(T, j))) continue;
    for (let p = offs[T][j]; p < offs[T][j + 1]; p++) bad[find(base[T] + p)] = 1;
  }
  const number = new Map<number, number>();
  const labels = {} as Record<HexType, Int32Array>;
  for (const T of HEX_TYPES) {
    labels[T] = Int32Array.from({ length: state[T].mate.length }, (_, p) => {
      const r = find(base[T] + p);
      if (bad[r]) return -1;
      let n = number.get(r);
      if (n === undefined) number.set(r, (n = number.size));
      return n;
    });
  }
  return { labels, count: number.size };
}

/** Labels one level up: a parent's border crossing takes the label of the child crossing it is made of. */
export function carry(prev: State, labels: Labels): Labels {
  const out = {} as Record<HexType, Int32Array>;
  for (const P of HEX_TYPES) {
    const c = compose(prev, P);
    const type = new Map(c.kids.map((k) => [k.slot, k.type]));
    out[P] = Int32Array.from(c.border, (x) => labels[type.get(x.slot)!][x.pos]);
  }
  return out;
}

/** Per component: the most tiles any of its lines passes at this level (0 if it has no crossing here). */
export function longest(state: State, labels: Labels, count: number): Float64Array {
  const out = new Float64Array(count);
  for (const T of HEX_TYPES) {
    const l = labels[T], ch = state[T].chords;
    for (let p = 0; p < l.length; p++) if (l[p] >= 0 && ch[p] > out[l[p]]) out[l[p]] = ch[p];
  }
  return out;
}
