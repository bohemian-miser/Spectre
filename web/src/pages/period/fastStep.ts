/**
 * `step(prev).state` (period.ts) in flat arrays: the same borders one level
 * up, without the routes and circuits `compose` lists. For sweeps that need
 * only the borders of levels with hundreds of thousands of crossings.
 */
import { HEX_TYPES, childType, edgeParts, gluedPairs, type HexType } from '../../core';
import type { Border, State } from './period';

const offsetsOf = (perEdge: readonly number[]): number[] => {
  const out = [0];
  for (const m of perEdge) out.push(out[out.length - 1] + m);
  return out;
};

function parentBorder(prev: State, parent: HexType): Border {
  // every child crossing gets one number: its slot's base plus its border position
  const base: number[] = [], offs: (number[] | null)[] = [], mates: (Int32Array | null)[] = [], passes: (Float64Array | null)[] = [];
  let total = 0;
  for (let s = 0; s < 8; s++) {
    const t = childType(parent, s);
    base.push(total);
    offs.push(t ? offsetsOf(prev[t].perEdge) : null);
    mates.push(t ? prev[t].mate : null);
    passes.push(t ? prev[t].chords : null);
    if (t) total += prev[t].mate.length;
  }
  const slotOf = new Uint8Array(total);
  for (let s = 0; s < 8; s++) if (mates[s]) slotOf.fill(s, base[s], base[s] + mates[s]!.length);

  const across = new Int32Array(total).fill(-1);
  for (const [a, b] of gluedPairs(parent)) {
    const oa = offs[a.s]!, ob = offs[b.s]!;
    const m = oa[a.e + 1] - oa[a.e];
    if (m !== ob[b.e + 1] - ob[b.e]) throw new Error(`${parent} glues ${m} crossings to ${ob[b.e + 1] - ob[b.e]}`);
    for (let i = 0; i < m; i++) {
      const x = base[a.s] + oa[a.e] + i, y = base[b.s] + ob[b.e] + (m - 1 - i);
      across[x] = y;
      across[y] = x;
    }
  }

  const perEdge: number[] = [];
  const border: number[] = [];
  for (let j = 0; j < 6; j++) {
    const before = border.length;
    for (const part of edgeParts(parent, j)) {
      const o = offs[part.s]!;
      for (let q = o[part.e + 1] - 1; q >= o[part.e]; q--) border.push(base[part.s] + q);
    }
    perEdge.push(border.length - before);
  }
  const posOf = new Int32Array(total).fill(-1);
  for (let p = 0; p < border.length; p++) posOf[border[p]] = p;

  const mate = new Int32Array(border.length).fill(-1);
  const chords = new Float64Array(border.length);
  for (let p = 0; p < border.length; p++) {
    if (mate[p] >= 0) continue;
    let c = border[p], n = 0;
    for (;;) {
      const s = slotOf[c];
      n += passes[s]![c - base[s]];
      const out = base[s] + mates[s]![c - base[s]];
      const q = posOf[out];
      if (q >= 0) {
        mate[p] = q;
        mate[q] = p;
        chords[p] = chords[q] = n;
        break;
      }
      c = across[out];
    }
  }
  return { perEdge, mate, chords };
}

/** Every type's border one level up. */
export function stepBorders(prev: State): State {
  const out = {} as Record<HexType, Border>;
  for (const t of HEX_TYPES) out[t] = parentBorder(prev, t);
  return out;
}
