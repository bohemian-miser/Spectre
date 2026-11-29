/**
 * A circuit's kept visits as a tree, and names for its nodes.
 *
 * A circuit's kept visits at level m (backtracks A B A cancelled, as the
 * Foundations page reads it) are hung under its kept visits at level m + 1:
 * a kept visit owns the raw visits from itself up to the next kept one, its
 * excursions across a seam and back included, and so every kept visit one
 * level down that starts inside them.
 *
 * A node's depth-J name is its type and, for each child in order, the
 * child's slot, whether the child lies in the node's own supertile or in
 * the 1st, 2nd, ... other supertile its excursions reach, and the child's
 * depth-(J - 1) name. Depth 0 is the type alone. A node at level m has
 * names up to depth m; at depth m the name is its whole tile word.
 */
import { leafOrder } from '../src/core';
import { buildShapes, readVisits } from '../src/pages/foundations/foundations';
import { familyOf, type BornCircuit, type CircuitShapes } from '../src/pages/shapes/circuitShapes';

export const TYPES = leafOrder('hex') as readonly string[];

/** One level of a circuit's tree: per kept visit its type, slot, supertile address, and its children (indices into the level below). */
export interface TreeLevel {
  readonly type: Int8Array;
  readonly slot: Int8Array;
  readonly id: Float64Array;
  /** childStart[i]..childStart[i + 1] index `kids`. */
  readonly childStart: Int32Array;
  readonly kids: Int32Array;
  /** Tiles in the node's stretch. */
  readonly tiles: Float64Array;
}

/** The tree of a born circuit: levels[m] for m = birth - 1 down to 0. */
export function keptTree(cs: CircuitShapes, c: BornCircuit): TreeLevel[] {
  const v = readVisits(cs, c, 0);
  const n = c.level;
  const out: TreeLevel[] = [];
  /** owner[m][raw index] = kept node (index into kept) owning that raw visit. */
  let ownerUp: Int32Array | null = null;
  for (let m = n - 1; m >= 0; m--) {
    const lv = v[m]!;
    const kept = lv.kept;
    const N = lv.rawIds.length, K = kept.length;
    const owner = new Int32Array(N);
    {
      let j = K - 1; // raw visits before the first kept one go with the last
      let at = 0;
      for (let i = 0; i < N; i++) {
        while (at < K && kept[at] <= i) { j = at; at++; }
        owner[i] = j;
      }
    }
    const type = new Int8Array(K), slot = new Int8Array(K), id = new Float64Array(K);
    for (let q = 0; q < K; q++) { type[q] = lv.rawTypes[kept[q]]; slot[q] = lv.rawIds[kept[q]] % 8; id[q] = lv.rawIds[kept[q]]; }
    out[m] = { type, slot, id, childStart: new Int32Array(K + 1), kids: new Int32Array(0), tiles: new Float64Array(K) };
    if (m === 0) out[m].tiles.fill(1);
    if (m < n - 1) {
      // hang this level's kept visits under the level above
      const up = out[m + 1];
      const KU = up.type.length;
      const lists: number[][] = Array.from({ length: KU }, () => []);
      const wrapped: number[][] = Array.from({ length: KU }, () => []);
      const upKept = v[m + 1]!.kept;
      for (let q = 0; q < K; q++) {
        const r = lv.rawParents[kept[q]];
        const o = ownerUp![r];
        // the last kept visit's stretch wraps: raw visits before the first kept one come after the rest
        if (o === KU - 1 && r < upKept[KU - 1]) wrapped[o].push(q);
        else lists[o].push(q);
      }
      const kids: number[] = [];
      for (let o = 0; o < KU; o++) { up.childStart[o] = kids.length; for (const q of lists[o]) kids.push(q); for (const q of wrapped[o]) kids.push(q); }
      up.childStart[KU] = kids.length;
      (up as { kids: Int32Array }).kids = Int32Array.from(kids);
    }
    ownerUp = owner;
  }
  for (let m = 1; m < n; m++) {
    const T = out[m], D = out[m - 1];
    for (let o = 0; o < T.type.length; o++) { let s = 0; for (let x = T.childStart[o]; x < T.childStart[o + 1]; x++) s += D.tiles[T.kids[x]]; T.tiles[o] = s; }
  }
  return out;
}

const interned: Map<string, number>[] = [];
export function intern(J: number, s: string): number {
  const m = (interned[J] ??= new Map());
  let x = m.get(s);
  if (x === undefined) { x = m.size; m.set(s, x); }
  return x;
}

/** names[m][J][node]: depth-J names of the nodes at level m (J <= min(m, maxDepth)). */
export function nameTree(tree: TreeLevel[], maxDepth: number): Int32Array[][] {
  const names: Int32Array[][] = [];
  for (let m = 0; m < tree.length; m++) {
    const T = tree[m];
    const K = T.type.length;
    names[m] = [];
    names[m][0] = Int32Array.from(T.type, (t) => intern(0, TYPES[t]));
    for (let J = 1; J <= Math.min(m, maxDepth); J++) {
      const D = tree[m - 1];
      const below = names[m - 1][J - 1];
      const row = new Int32Array(K);
      for (let o = 0; o < K; o++) {
        const others: number[] = [];
        const parts: string[] = [];
        for (let x = T.childStart[o]; x < T.childStart[o + 1]; x++) {
          const q = T.kids[x];
          const home = Math.floor(D.id[q] / 8);
          let h = 0;
          if (home !== T.id[o]) { h = others.indexOf(home) + 1; if (!h) { others.push(home); h = others.length; } }
          parts.push(`${D.slot[q]}.${h}.${below[q]}`);
        }
        row[o] = intern(J, `${TYPES[T.type[o]]}|${parts.join(',')}`);
      }
      names[m][J] = row;
    }
  }
  return names;
}
