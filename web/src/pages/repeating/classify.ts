/**
 * Whether a combination's metatiles repeat level after level.
 *
 * The level-L metatile of a type is a hexagon with one line per strand
 * through that type's level-L supertile, between the two crossings it enters
 * and leaves by (edge j, crossing i along it in border order). Level 0 is the
 * tile itself with its chords. Every level is drawn in the tile's hand
 * (`edgeEnds` with hand 1, `crossingOn`): each supertile level is mirrored
 * against the one below, the same way for every combination, so the hand says
 * nothing about a combination and is left out.
 *
 * Two comparisons:
 *  - same: the same crossings on each edge, joined in the same pairs. That is
 *    the type's border (`sameBorder`).
 *  - mirror: the same lines after one of the hexagon's six reflections, or as
 *    they are.
 *
 * A combination repeats from level n with period p when every type's
 * metatile at each level L from n to the deepest level checked matches its
 * metatile at L + p. When the borders of all nine types at n equal those at
 * n + p, every later level repeats too (borders at level n + 1 are a function
 * of those at level n, `step`): proved. Under `same` that is always the case;
 * under `mirror` it is checked per row.
 *
 * Crossing counts follow from the counts one level down alone (`step`'s
 * `perEdge`), so they are compared first; borders are built only for levels
 * whose counts match.
 */
import { HEX_TYPES, childType, edgeParts, type HexType } from '../../core';
import { edgeOfPos, offsets } from '../harmonicProof/simulation';
import { Borders } from '../metaExplorer/borders';
import { crossingOn, edgeEnds, IDENTITY } from '../metaExplorer/lattice';
import { sameBorder } from '../period/period';

export type Relation = 'same' | 'mirror';

export interface ClassifyOptions {
  /** Check at least to this level. */
  readonly minDepth?: number;
  /** Check at least to level n + `spans`·p. */
  readonly spans?: number;
  /** Never check past this level. */
  readonly maxDepth?: number;
}

export interface Settled {
  readonly p: number;
  /** The level the period starts from: every type's metatile at each level from here matches the one p levels up. */
  readonly from: number;
  /** Per type (`HEX_TYPES` order): the earliest level from which that type's metatile matches the one p levels up, at every level checked. The largest is `from`. */
  readonly entry: readonly number[];
  /** Per type: 0 when its level-0 tile is in the cycle (entry 0); otherwise the first level from `from` to `from + p − 1` whose metatile matches the tile; null if none does. */
  readonly back: readonly (number | null)[];
  /** The borders of all nine types at `from` equal those at `from + p`, so every later level repeats. */
  readonly proved: boolean;
}

export interface Verdict {
  readonly checked: number;
  readonly same: Settled | null;
  readonly mirror: Settled | null;
  /** Most crossings on one type's border at each level 0 to `checked`. */
  readonly crossings: readonly number[];
}

interface Drawing { readonly segs: Float64Array; readonly key: string }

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
      const b = this.borders.state(L)[T], o = offsets(b);
      const segs = new Float64Array(2 * b.mate.length);
      let k = 0;
      const at = (pos: number): void => {
        const e = edgeOfPos(o, pos), ends = edgeEnds(IDENTITY, 1, e.j);
        crossingOn(ends.start, ends.end, e.i, b.perEdge[e.j], segs, k);
        k += 2;
      };
      for (let p = 0; p < b.mate.length; p++) if (b.mate[p] > p) { at(p); at(b.mate[p]); }
      d = { segs, key: keyOf(segs) };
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
      const x = this.perEdge(a, T), y = this.perEdge(b, T);
      for (let j = 0; j < 6; j++) if (x[j] !== y[j]) return false;
      return sameBorder(this.borders.state(a)[T], this.borders.state(b)[T]);
    }
    if (sorted(this.perEdge(a, T)) !== sorted(this.perEdge(b, T))) return false;
    const kb = this.drawing(b, T).key;
    return this.drawing(a, T).key === kb || this.reflections(a, T).includes(kb);
  }

  /** Whether every type's level-a metatile matches its level-b one; counts first for all nine. */
  matchLevel(rel: Relation, a: number, b: number): boolean {
    if (rel === 'same') return HEX_TYPES.every((T) => this.perEdge(a, T).join() === this.perEdge(b, T).join()) && this.bordersEqual(a, b);
    return HEX_TYPES.every((T) => sorted(this.perEdge(a, T)) === sorted(this.perEdge(b, T))) && HEX_TYPES.every((T) => this.match(rel, a, b, T));
  }

  /** Whether the borders of all nine types at level a equal those at level b (`Borders` keeps one object per distinct border set). */
  bordersEqual(a: number, b: number): boolean {
    return this.borders.id(a) === this.borders.id(b);
  }

  /** The smallest p, with the lowest n for it, such that levels n to N − p each match p levels up and n + spans·p ≤ N. */
  find(rel: Relation, N: number, spans: number): { p: number; from: number } | null {
    for (let p = 1; spans * p <= N; p++) {
      let n = N - p + 1;
      while (n - 1 >= 0 && this.matchLevel(rel, n - 1, n - 1 + p)) n--;
      if (n + spans * p <= N) return { p, from: n };
    }
    return null;
  }

  settled(rel: Relation, p: number, from: number, N: number): Settled {
    const entry = HEX_TYPES.map((T) => {
      let e = N - p + 1;
      while (e - 1 >= 0 && this.match(rel, e - 1, e - 1 + p, T)) e--;
      return e;
    });
    const back = HEX_TYPES.map((T, i) => {
      if (entry[i] === 0) return 0;
      for (let L = from; L < from + p; L++) if (this.match(rel, L, 0, T)) return L;
      return null;
    });
    return { p, from, entry, back, proved: this.bordersEqual(from, from + p) };
  }
}

/** Under one relation: the depth grows from minDepth until a period shows, or to maxDepth. */
function search(m: Metatiles, rel: Relation, minDepth: number, maxDepth: number, spans: number): { N: number; hit: { p: number; from: number } | null } {
  let N = minDepth;
  let hit = m.find(rel, N, spans);
  while (!hit && N < maxDepth) hit = m.find(rel, ++N, spans);
  return { N, hit };
}

export function classify(rule: readonly number[], combo: string, options: ClassifyOptions = {}): Verdict {
  const minDepth = options.minDepth ?? 10;
  const spans = options.spans ?? 4;
  const maxDepth = options.maxDepth ?? 30;
  const m = new Metatiles(rule, combo);
  const a = search(m, 'same', minDepth, maxDepth, spans);
  const b = search(m, 'mirror', minDepth, maxDepth, spans);
  const N = Math.max(a.N, b.N);
  const sameV = a.hit && m.settled('same', a.hit.p, a.hit.from, N);
  const mirrorV = b.hit && m.settled('mirror', b.hit.p, b.hit.from, N);
  return {
    checked: N,
    same: sameV,
    mirror: mirrorV,
    crossings: Array.from({ length: N + 1 }, (_, L) => m.maxCrossings(L)),
  };
}
