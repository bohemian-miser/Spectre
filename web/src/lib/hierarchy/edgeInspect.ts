/**
 * One side of a metatile against everything that can lie across it
 * (docs/research/depoke/DEPOKE.md, D1). For a type T and side j of a state
 * (full, part way through depoking, or depoked), each (U, jj) of
 * `adjacencies()` is glued to T along the side with the crossings matched:
 * crossing i of T.j is crossing m − 1 − i of U.jj. All positions here are
 * T's crossing numbers on side j.
 *
 * What is read off each glued pair:
 *
 *  - **joins**: per crossing, what the neighbour's line through it does:
 *    comes back to the side at another crossing (`back`), or leaves the
 *    neighbour by one of its other sides (`out`);
 *  - **pokes**: crossings i and i + 1 that the neighbour joins with a
 *    U-turn while T does not. `every` when every neighbour has that turn
 *    (D8: such a pair can be taken off);
 *  - **circles**: strands that close across the side, alternating between
 *    T's lines and the neighbour's lines through crossings of the side.
 *
 * Over all neighbours: a crossing **joins uniquely** when every neighbour
 * does the same with it (back to the same crossing, or out). A **nested
 * family** is a U-turn (a line with both ends on the side, T's or a
 * neighbour's) inside no other, and every crossing between its ends;
 * `ways` says whether every neighbour joins those crossings the same way.
 */
import type { HexType } from '../../core';
import { adjacencies } from '../../pages/harmonicProof/adjacency';
import type { Border, State } from '../../pages/period/period';

export interface EdgeNeighbour { readonly type: HexType; readonly edge: number }

/** What a line through a crossing of the side does on one side of it. */
export type Join =
  | { readonly kind: 'back'; readonly to: number }
  | { readonly kind: 'out'; readonly side: number };

export interface Poke {
  /** Crossings i and i + 1. */
  readonly i: number;
  /** Every neighbour has this turn. */
  readonly every: boolean;
}

export interface GluedEdge {
  readonly neighbour: EdgeNeighbour;
  /** Per crossing: the neighbour's line through it. */
  readonly joins: readonly Join[];
  readonly pokes: readonly Poke[];
  /** Each circle's crossings, in order round it, starting from its lowest. */
  readonly circles: readonly (readonly number[])[];
}

export interface NestedFamily {
  /** Crossings `from` to `to`: the ends of a U-turn on the side (T's or a neighbour's) that is inside no other. */
  readonly from: number;
  readonly to: number;
  /** T's U-turns with both ends in the family. */
  readonly turns: number;
  /** Per neighbour: its U-turns in the family. */
  readonly far: readonly number[];
  /** Different ways the neighbours join the family's crossings; 1 when every neighbour joins them the same way. */
  readonly ways: number;
  /** Per neighbour (same order as `neighbours`): circles closed within the family. */
  readonly circles: readonly number[];
}

export interface EdgeInspection {
  readonly type: HexType;
  readonly edge: number;
  /** Crossings on the side. */
  readonly m: number;
  /** T's own line through each crossing. */
  readonly near: readonly Join[];
  readonly neighbours: readonly GluedEdge[];
  /** Per crossing: every neighbour joins it the same way. */
  readonly unique: readonly boolean[];
  readonly families: readonly NestedFamily[];
  /** Pairs every neighbour closes with a U-turn and T does not (D8). */
  readonly removable: number;
}

/** Everything `adjacencies()` lets lie across side j of T. */
export function edgeNeighbours(T: HexType, j: number): EdgeNeighbour[] {
  return adjacencies().filter((a) => a.T === T && a.j === j).map((a) => ({ type: a.U, edge: a.jj }));
}

const offsetsOf = (b: Border): number[] => {
  const o = [0];
  for (const m of b.perEdge) o.push(o[o.length - 1] + m);
  return o;
};

/** Side and place along it of border position p. */
function sideOf(o: readonly number[], p: number): [number, number] {
  let s = 0;
  while (p >= o[s + 1]) s++;
  return [s, p - o[s]];
}

/** The line through each crossing of side j of b, with crossings renumbered by `index` (crossing k of the side to the caller's numbering). */
function joinsOf(b: Border, j: number, index: (k: number) => number): Join[] {
  const o = offsetsOf(b), m = b.perEdge[j], out: Join[] = new Array(m);
  for (let k = 0; k < m; k++) {
    const [s, at] = sideOf(o, b.mate[o[j] + k]);
    out[index(k)] = s === j ? { kind: 'back', to: index(at) } : { kind: 'out', side: s };
  }
  return out;
}

const sameJoin = (a: Join, b: Join): boolean => (a.kind === 'back' ? b.kind === 'back' && a.to === b.to : b.kind === 'out');

/** Strands that close across the side: T's line, then the neighbour's, and so on, through crossings of the side only. */
function circlesOf(near: readonly Join[], far: readonly Join[]): number[][] {
  const seen = new Uint8Array(near.length), out: number[][] = [];
  for (let s = 0; s < near.length; s++) {
    if (seen[s]) continue;
    const path: number[] = [];
    let p = s, closed = false;
    for (let guard = 0; guard <= near.length; guard++) {
      const a = near[p];
      if (a.kind !== 'back') break;
      const b = far[a.to];
      if (b.kind !== 'back') break;
      path.push(p, a.to);
      p = b.to;
      if (p === s) { closed = true; break; }
    }
    if (!closed) continue;
    for (const x of path) seen[x] = 1;
    out.push(path);
  }
  return out;
}

export function inspectEdge(state: State, T: HexType, j: number): EdgeInspection {
  const m = state[T].perEdge[j];
  const near = joinsOf(state[T], j, (k) => k);
  const nbs = edgeNeighbours(T, j);
  const turnFar = (joins: readonly Join[], i: number): boolean => { const x = joins[i]; return x.kind === 'back' && x.to === i + 1; };
  const glued = nbs.map((n) => {
    if (state[n.type].perEdge[n.edge] !== m) throw new Error(`${T}.${j} has ${m} crossings, ${n.type}.${n.edge} has ${state[n.type].perEdge[n.edge]}`);
    return { neighbour: n, joins: joinsOf(state[n.type], n.edge, (k) => m - 1 - k) };
  });
  const every: boolean[] = [];
  for (let i = 0; i + 1 < m; i++) every.push(glued.length > 0 && glued.every((g) => turnFar(g.joins, i)));
  const neighbours: GluedEdge[] = glued.map((g) => {
    const pokes: Poke[] = [];
    for (let i = 0; i + 1 < m; i++) if (turnFar(g.joins, i) && !turnFar(near, i)) pokes.push({ i, every: every[i] });
    return { ...g, pokes, circles: circlesOf(near, g.joins) };
  });
  const unique = near.map((_, i) => neighbours.every((g) => sameJoin(g.joins[i], neighbours[0].joins[i])));
  let removable = 0;
  for (let i = 0; i + 1 < m; i++) if (every[i] && !turnFar(near, i)) removable++;

  // U-turns on the side, T's and every neighbour's: each one not inside another heads a family
  const spans: [number, number][] = [];
  for (const joins of [near, ...neighbours.map((g) => g.joins)]) {
    joins.forEach((x, k) => { if (x.kind === 'back' && x.to > k) spans.push([k, x.to]); });
  }
  spans.sort((x, y) => x[0] - y[0] || y[1] - x[1]);
  const families: NestedFamily[] = [];
  let reach = -1;
  for (const [a, b] of spans) {
    if (b <= reach) continue;
    reach = b;
    const turnsIn = (joins: readonly Join[]): number => { let n = 0; for (let k = a; k <= b; k++) { const y = joins[k]; if (y.kind === 'back' && y.to > k && y.to <= b) n++; } return n; };
    const ways: Join[][] = [];
    for (const g of neighbours) {
      const sig = g.joins.slice(a, b + 1);
      if (!ways.some((w) => w.every((v, k) => sameJoin(v, sig[k])))) ways.push(sig);
    }
    const inside = (c: readonly number[]): boolean => c.every((x) => x >= a && x <= b);
    families.push({ from: a, to: b, turns: turnsIn(near), far: neighbours.map((g) => turnsIn(g.joins)), ways: ways.length, circles: neighbours.map((g) => g.circles.filter(inside).length) });
  }
  return { type: T, edge: j, m, near, neighbours, unique, families, removable };
}
