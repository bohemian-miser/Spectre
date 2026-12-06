/**
 * Which edges of which hexagon types can meet in the tiling, exactly.
 *
 * Two child edges glued inside a parent (`gluedPairs`) meet. When edge j of a
 * T meets edge j' of a U, their child edges meet part for part in reverse
 * order (part i of `edgeParts(T, j)` against part n - 1 - i of
 * `edgeParts(U, j')`), as the neighbour transducer uses them. Every pair of
 * edges that meet anywhere in the tiling meet inside some supertile, so the
 * closure of the glued pairs under that rule is every adjacency there is.
 */
import { HEX_TYPES, childType, edgeParts, gluedPairs, type HexType } from '../../core';

/** Edge j of a T against edge jj of a U. */
export interface Adjacency { readonly T: HexType; readonly j: number; readonly U: HexType; readonly jj: number }

const key = (a: Adjacency): string => `${a.T}.${a.j}|${a.U}.${a.jj}`;

/** Every adjacency of the tiling, both ways round. */
export function adjacencies(): Adjacency[] {
  const seen = new Map<string, Adjacency>();
  const queue: Adjacency[] = [];
  const add = (a: Adjacency): void => {
    for (const x of [a, { T: a.U, j: a.jj, U: a.T, jj: a.j }]) {
      if (seen.has(key(x))) continue;
      seen.set(key(x), x);
      queue.push(x);
    }
  };
  for (const P of HEX_TYPES) {
    for (const [a, b] of gluedPairs(P)) add({ T: childType(P, a.s)!, j: a.e, U: childType(P, b.s)!, jj: b.e });
  }
  while (queue.length) {
    const a = queue.pop()!;
    const A = edgeParts(a.T, a.j), B = edgeParts(a.U, a.jj);
    if (A.length !== B.length) throw new Error(`${key(a)}: ${A.length} parts against ${B.length}`);
    for (let i = 0; i < A.length; i++) {
      const x = A[i], y = B[A.length - 1 - i];
      add({ T: childType(a.T, x.s)!, j: x.e, U: childType(a.U, y.s)!, jj: y.e });
    }
  }
  return [...seen.values()];
}

/** For each type and edge, the (type, edge) pairs it can meet. */
export function neighboursByEdge(adj: readonly Adjacency[] = adjacencies()): Map<string, { U: HexType; jj: number }[]> {
  const out = new Map<string, { U: HexType; jj: number }[]>();
  for (const a of adj) {
    const k = `${a.T}.${a.j}`;
    (out.get(k) ?? out.set(k, []).get(k)!).push({ U: a.U, jj: a.jj });
  }
  return out;
}
