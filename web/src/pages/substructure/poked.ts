/**
 * A metatile with its pokes followed through
 * (docs/research/repeating-substructures/MATHS.md, "Pokes").
 *
 * A crossing x on edge j of a type T is **poked** when every type that can
 * lie across that edge sends a strand entering it there straight back
 * through the same edge, and all of them send it back to the same crossing
 * r(x) of T. Otherwise x is **free**. The poked metatile of T joins free
 * crossings: from a free crossing follow T's line; at a poked crossing step
 * to r(x) and follow the line from there; stop at the first free crossing.
 */
import { HEX_TYPES, type HexType } from '../../core';
import { adjacencies, neighboursByEdge } from '../harmonicProof/adjacency';
import type { Border, State } from '../period/period';

const NB = neighboursByEdge(adjacencies());

const offsetsOf = (b: Border): number[] => {
  const o = [0];
  for (const m of b.perEdge) o.push(o[o.length - 1] + m);
  return o;
};

/** By border position of each type: the crossing a poke returns to, or −1 if the crossing is free. */
export function pokes(state: State): Record<HexType, Int32Array> {
  const offs = Object.fromEntries(HEX_TYPES.map((T) => [T, offsetsOf(state[T])])) as Record<HexType, number[]>;
  const out = {} as Record<HexType, Int32Array>;
  for (const T of HEX_TYPES) {
    const b = state[T], o = offs[T];
    const back = new Int32Array(b.mate.length).fill(-1);
    for (let j = 0; j < 6; j++) {
      const m = b.perEdge[j], nb = NB.get(`${T}.${j}`) ?? [];
      for (let i = 0; i < m; i++) {
        let r = -2;
        for (const { U, jj } of nb) {
          const uo = offs[U], enter = uo[jj] + m - 1 - i, leave = state[U].mate[enter];
          const here = leave >= uo[jj] && leave < uo[jj + 1] ? o[j] + m - 1 - (leave - uo[jj]) : -1;
          if (r === -2) r = here;
          else if (r !== here) r = -1;
          if (r === -1) break;
        }
        back[o[j] + i] = r < 0 ? -1 : r;
      }
    }
    out[T] = back;
  }
  return out;
}

export interface Poked {
  /** The border on the free crossings alone, renumbered along each edge; `chords` counts the tiles passed inside the type only. */
  readonly border: Border;
  /** By free crossing (renumbered): pokes on the way to its mate. */
  readonly pokes: Int32Array;
  /** By free crossing (renumbered): its border position in the full border. */
  readonly at: Int32Array;
  /** Crossings on walks that never reach a free crossing. */
  readonly closed: number;
}

/** Every type's poked metatile. */
export function poked(state: State): Record<HexType, Poked> {
  const back = pokes(state);
  const out = {} as Record<HexType, Poked>;
  for (const T of HEX_TYPES) {
    const b = state[T], o = offsetsOf(b), r = back[T];
    const rank = new Int32Array(b.mate.length).fill(-1);
    const at: number[] = [];
    for (let p = 0; p < b.mate.length; p++) if (r[p] < 0) { rank[p] = at.length; at.push(p); }
    const perEdge = [0, 1, 2, 3, 4, 5].map((j) => { let c = 0; for (let p = o[j]; p < o[j + 1]; p++) if (r[p] < 0) c++; return c; });
    const mate = new Int32Array(at.length).fill(-1), chords = new Float64Array(at.length), count = new Int32Array(at.length);
    const seen = new Uint8Array(b.mate.length);
    for (const start of at) {
      if (mate[rank[start]] >= 0) continue;
      let p = start, tiles = 0, n = 0;
      for (;;) {
        seen[p] = 1;
        const q = b.mate[p];
        seen[q] = 1;
        tiles += b.chords[p];
        if (r[q] < 0) {
          mate[rank[start]] = rank[q];
          mate[rank[q]] = rank[start];
          chords[rank[start]] = chords[rank[q]] = tiles;
          count[rank[start]] = count[rank[q]] = n;
          break;
        }
        n++;
        p = r[q];
      }
    }
    let closed = 0;
    for (let p = 0; p < b.mate.length; p++) if (!seen[p]) closed++;
    out[T] = { border: { perEdge, mate, chords }, pokes: count, at: Int32Array.from(at), closed };
  }
  return out;
}
