/**
 * Taking crossings off a metatile in pairs. Each pair is two crossings of
 * one type's border that are deleted together: if they are mates the line
 * between them goes, otherwise the two lines that ended there become one.
 * Depoking takes off two neighbouring crossings of an edge (`depoke.ts`),
 * corner removal the two crossings of a ring that lie either side of a
 * corner (`corners.ts`).
 */
import type { Border } from '../../pages/period/period';

export interface TakenOff {
  /** The metatile left. `chords` adds up those of the lines joined. */
  readonly state: Border;
  /** Circuits closed by the joins alone: each one's lines (by lower position) and, in the same order, the edge of the pair that joins each line to the next. */
  readonly closed: { readonly lines: readonly number[]; readonly edges: readonly number[] }[];
  /** By border position after: the position before. */
  readonly from: Int32Array;
  /** By border position before: the line after (by its lower position) that the line through it is part of; −1 for a line taken off, −2 for one on a closed circuit. */
  readonly into: Int32Array;
}

/**
 * `partner[p]` is the other crossing of the pair that takes crossing p
 * off, or −1 for a crossing that stays. `o` is the border offsets of the
 * six edges.
 */
export function takeOff(b: Border, o: readonly number[], partner: Int32Array): TakenOff {
  const n = b.mate.length;
  const rank = new Int32Array(n).fill(-1), from: number[] = [];
  for (let p = 0; p < n; p++) if (partner[p] < 0) { rank[p] = from.length; from.push(p); }
  const perEdge = [0, 1, 2, 3, 4, 5].map((j) => { let k = 0; for (let p = o[j]; p < o[j + 1]; p++) if (partner[p] < 0) k++; return k; });
  const mate = new Int32Array(from.length).fill(-1), chords = new Float64Array(from.length);
  const into = new Int32Array(n).fill(-3);
  for (const start of from) {
    if (mate[rank[start]] >= 0) continue;
    const walked: number[] = [];
    let p = start, tiles = 0;
    for (;;) {
      const q = b.mate[p];
      walked.push(p, q);
      tiles += b.chords[p];
      if (partner[q] < 0) {
        const lo = Math.min(rank[start], rank[q]);
        mate[rank[start]] = rank[q];
        mate[rank[q]] = rank[start];
        chords[rank[start]] = chords[rank[q]] = tiles;
        for (const x of walked) into[x] = lo;
        break;
      }
      p = partner[q];
    }
  }
  const closed: { lines: number[]; edges: number[] }[] = [];
  const edgeAt = (p: number): number => { let j = 0; while (p >= o[j + 1]) j++; return j; };
  for (let s = 0; s < n; s++) {
    if (into[s] !== -3) continue;
    if (b.mate[s] === partner[s]) { into[s] = into[b.mate[s]] = -1; continue; }
    const lines: number[] = [], edges: number[] = [];
    let p = s;
    do {
      const q = b.mate[p];
      into[p] = into[q] = -2;
      lines.push(Math.min(p, q));
      edges.push(edgeAt(q));
      p = partner[q];
    } while (p !== s);
    closed.push({ lines, edges });
  }
  return { state: { perEdge, mate, chords }, closed, from: Int32Array.from(from), into };
}
