/**
 * Whether a combination's metatiles repeat level after level.
 *
 * The level-L metatile of a type is a hexagon of side 1 in the level's own
 * frame, its edges placed by the level's hand (`edgeEnds`, `handAt`), with
 * the crossings of its level-L border evenly along each edge (`crossingOn`)
 * and one segment per strand between its two crossings. Level 0 is the tile
 * itself with its chords.
 *
 * Two comparisons:
 *  - same: the criterion of the Meta Explorer's `same.ts` on the metatile:
 *    the same hand, and every segment in the same place. With the hand fixed,
 *    the places say the crossings per edge and which crossing each strand
 *    joins, so two metatiles are the same exactly when the hands and the
 *    borders (`sameBorder`) are.
 *  - mirror: the segments in the same places after one of the hexagon's six
 *    reflections, or as they are; hands are not compared.
 *
 * A combination settles at level s with period p when every type's level-L
 * metatile matches its level-(L − p) one for each L from s to the deepest
 * level checked. Under `same`, a match of all nine types at level s means the
 * level-s borders equal the level-(s − p) ones and p is even; borders at
 * level n + 1 are a function of those at level n (`step`), so every later
 * level matches too: proved. Under `mirror` it is checked up to a level only.
 *
 * Crossing counts follow from the counts one level down alone (`step`'s
 * `perEdge`), so they are compared first; borders are built only for levels
 * whose counts match.
 */
import { HEX_TYPES, childType, edgeParts, type HexType } from '../../core';
import { edgeOfPos, offsets } from '../harmonicProof/simulation';
import { Borders } from '../metaExplorer/borders';
import { crossingOn, edgeEnds, IDENTITY } from '../metaExplorer/lattice';
import { handAt } from '../metaExplorer/shape';
import { localCluster } from '../metaExplorer/view/local';
import { fingerprint, same, type Fingerprint } from '../metaExplorer/view/same';

export type Relation = 'same' | 'mirror';

export interface ClassifyOptions {
  /** Check at least to this level. */
  readonly minDepth?: number;
  /** Check at least to level s + `spans`·p. */
  readonly spans?: number;
  /** Never check past this level. */
  readonly maxDepth?: number;
}

export interface Settled {
  readonly p: number;
  /** The first level that matches p levels down, with every later level checked matching too. */
  readonly s: number;
  /** Per type (`HEX_TYPES` order): the earliest level from which that type's metatile matches the one p levels up, at every level checked. */
  readonly entry: readonly number[];
  /** Per type: the first level of the repeating part whose metatile matches the type's level-0 tile; null if none does. */
  readonly back: readonly (number | null)[];
}

export interface Verdict {
  readonly checked: number;
  readonly same: Settled | null;
  readonly mirror: Settled | null;
  /** Under `same`: the first level from which the Meta Explorer's clusters (`same.ts` fingerprints, children included) match p levels down; null if no `same` period. */
  readonly clusterS: number | null;
  /** Most crossings on one type's border at each level 0 to `checked`. */
  readonly crossings: readonly number[];
}

interface Drawing { readonly hand: number; readonly segs: Float64Array; readonly key: string }

const P = 1e6;
const r6 = (v: number): number => { const x = Math.round(v * P) / P; return x === 0 ? 0 : x; };
/** The segments as text, each with its ends in order and the list sorted. */
function keyOf(segs: Float64Array): string {
  const out: string[] = [];
  for (let k = 0; k < segs.length; k += 4) {
    const a = `${r6(segs[k])},${r6(segs[k + 1])}`, b = `${r6(segs[k + 2])},${r6(segs[k + 3])}`;
    out.push(a < b ? `${a};${b}` : `${b};${a}`);
  }
  return out.sort().join('|');
}

/** The hexagon's six mirror lines through its centre (the origin), as angles: through each corner and each edge's midpoint. */
const AXES: readonly number[] = Array.from({ length: 6 }, (_, k) => (k * Math.PI) / 6);

function reflect(segs: Float64Array, axis: number): Float64Array {
  const c = Math.cos(2 * axis), s = Math.sin(2 * axis);
  const out = new Float64Array(segs.length);
  for (let k = 0; k < segs.length; k += 2) {
    const x = segs[k], y = segs[k + 1];
    out[k] = c * x + s * y;
    out[k + 1] = s * x - c * y;
  }
  return out;
}

const sorted = (xs: readonly number[]): string => [...xs].sort((a, b) => a - b).join(',');

export class Metatiles {
  readonly borders: Borders;
  private readonly counts: Record<HexType, readonly number[]>[] = [];
  private readonly drawings = new Map<string, Drawing>();
  private readonly mirrors = new Map<string, readonly string[]>();
  private readonly prints = new Map<string, Fingerprint>();

  constructor(readonly rule: readonly number[], readonly combo: string) {
    this.borders = new Borders(rule, combo);
    const base = this.borders.state(0);
    this.counts.push(Object.fromEntries(HEX_TYPES.map((T) => [T, base[T].perEdge])) as unknown as Record<HexType, readonly number[]>);
  }

  /** A type's crossings on each edge at level L. */
  perEdge(L: number, T: HexType): readonly number[] {
    while (this.counts.length <= L) {
      const prev = this.counts[this.counts.length - 1];
      this.counts.push(Object.fromEntries(HEX_TYPES.map((t) => [t, [0, 1, 2, 3, 4, 5].map((j) =>
        edgeParts(t, j).reduce((a, part) => a + prev[childType(t, part.s)!][part.e], 0))])) as unknown as Record<HexType, readonly number[]>);
    }
    return this.counts[L][T];
  }

  maxCrossings(L: number): number {
    return Math.max(...HEX_TYPES.map((T) => this.perEdge(L, T).reduce((a, x) => a + x, 0)));
  }

  /** Each strand's ends at level L: edge, crossing, edge, crossing. */
  lines(L: number, T: HexType): number[][] {
    return this.borders.lines(L, T).map((l) => [l.from.j, l.from.i, l.to.j, l.to.i]);
  }

  drawing(L: number, T: HexType): Drawing {
    const key = `${L}.${T}`;
    let d = this.drawings.get(key);
    if (!d) {
      const hand = handAt(L);
      const b = this.borders.state(L)[T], o = offsets(b);
      const segs = new Float64Array(2 * b.mate.length);
      let k = 0;
      const at = (pos: number): void => {
        const e = edgeOfPos(o, pos), ends = edgeEnds(IDENTITY, hand, e.j);
        crossingOn(ends.start, ends.end, e.i, b.perEdge[e.j], segs, k);
        k += 2;
      };
      for (let p = 0; p < b.mate.length; p++) if (b.mate[p] > p) { at(p); at(b.mate[p]); }
      d = { hand, segs, key: keyOf(segs) };
      this.drawings.set(key, d);
    }
    return d;
  }

  /** The keys of a drawing after each of the six reflections. */
  private reflections(L: number, T: HexType): readonly string[] {
    const key = `${L}.${T}`;
    let m = this.mirrors.get(key);
    if (!m) this.mirrors.set(key, (m = AXES.map((a) => keyOf(reflect(this.drawing(L, T).segs, a)))));
    return m;
  }

  /** Whether a type's level-a and level-b metatiles match under the relation. */
  match(rel: Relation, a: number, b: number, T: HexType): boolean {
    if (rel === 'same') {
      if (handAt(a) !== handAt(b)) return false;
      const x = this.perEdge(a, T), y = this.perEdge(b, T);
      for (let j = 0; j < 6; j++) if (x[j] !== y[j]) return false;
      return this.drawing(a, T).key === this.drawing(b, T).key;
    }
    if (sorted(this.perEdge(a, T)) !== sorted(this.perEdge(b, T))) return false;
    const kb = this.drawing(b, T).key;
    return this.drawing(a, T).key === kb || this.reflections(a, T).includes(kb);
  }

  /** Whether every type's level-a metatile matches its level-b one; counts first for all nine. */
  matchLevel(rel: Relation, a: number, b: number): boolean {
    const counts = rel === 'same'
      ? HEX_TYPES.every((T) => this.perEdge(a, T).join() === this.perEdge(b, T).join())
      : HEX_TYPES.every((T) => sorted(this.perEdge(a, T)) === sorted(this.perEdge(b, T)));
    return counts && HEX_TYPES.every((T) => this.match(rel, a, b, T));
  }

  /** The smallest p, with the lowest s for it, such that levels s to N each match p levels down and s + spans·p ≤ N. */
  find(rel: Relation, N: number, spans: number): { p: number; s: number } | null {
    for (let p = 1; p + spans * p <= N; p++) {
      let s = N + 1;
      while (s - 1 - p >= 0 && this.matchLevel(rel, s - 1, s - 1 - p)) s--;
      if (s + spans * p <= N) return { p, s };
    }
    return null;
  }

  settled(rel: Relation, p: number, s: number, N: number): Settled {
    const entry = HEX_TYPES.map((T) => {
      let e = N - p + 1;
      while (e - 1 >= 0 && this.match(rel, e - 1 + p, e - 1, T)) e--;
      return e;
    });
    const first = Math.max(1, s - p);
    const back = HEX_TYPES.map((T) => {
      for (let L = first; L < first + p; L++) if (this.match(rel, L, 0, T)) return L;
      return null;
    });
    return { p, s, entry, back };
  }

  /** The Meta Explorer's cluster for a type's level-L metatile (L ≥ 1), as `same.ts` compares it. */
  print(L: number, T: HexType): Fingerprint {
    const key = `${L}.${T}`;
    let f = this.prints.get(key);
    if (!f) this.prints.set(key, (f = fingerprint(localCluster(this.borders, L - 1, T, 4))));
    return f;
  }

  /** The first level from which every type's cluster is `same` as the one p levels down, up to N. */
  clusterFrom(p: number, N: number): number {
    let s = N + 1;
    while (s - 1 - p >= 1 && HEX_TYPES.every((T) => handAt(s - 1) === handAt(s - 1 - p) && this.perEdge(s - 1, T).join() === this.perEdge(s - 1 - p, T).join() && same(this.print(s - 1, T), this.print(s - 1 - p, T)))) s--;
    return s;
  }
}

/** Under one relation: the depth grows from minDepth until a period shows, or to maxDepth. */
function search(m: Metatiles, rel: Relation, minDepth: number, maxDepth: number, spans: number): { N: number; hit: { p: number; s: number } | null } {
  let N = minDepth;
  let hit = m.find(rel, N, spans);
  while (!hit && N < maxDepth) hit = m.find(rel, ++N, spans);
  return { N, hit };
}

export function classify(rule: readonly number[], combo: string, options: ClassifyOptions = {}): Verdict {
  const minDepth = options.minDepth ?? 10;
  const spans = options.spans ?? 3;
  const maxDepth = options.maxDepth ?? 30;
  const m = new Metatiles(rule, combo);
  const a = search(m, 'same', minDepth, maxDepth, spans);
  const b = search(m, 'mirror', minDepth, maxDepth, spans);
  const N = Math.max(a.N, b.N);
  const sameV = a.hit && m.settled('same', a.hit.p, a.hit.s, N);
  const mirrorV = b.hit && m.settled('mirror', b.hit.p, b.hit.s, N);
  return {
    checked: N,
    same: sameV,
    mirror: mirrorV,
    clusterS: a.hit ? m.clusterFrom(a.hit.p, N) : null,
    crossings: Array.from({ length: N + 1 }, (_, L) => m.maxCrossings(L)),
  };
}
