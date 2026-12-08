/**
 * The longest lines of a metatile, compared between levels
 * (docs/research/repeating-substructures/MATHS.md, "Long lines").
 *
 * A line is ranked by the tiles it passes (`tiles`) or by the distance
 * between its two ends on the regular hexagon (`span`). The picture of a
 * set of lines is the border restricted to them: which edge each end is on
 * and the order of the ends round the hexagon, with every other line left
 * out.
 */
import type { HexType } from '../../core';
import { compose, type Border, type State } from '../period/period';

export type Ranking = 'tiles' | 'span';

export interface Line {
  /** Border positions of the two ends, lower first. */
  readonly p: number;
  readonly q: number;
  /** Edges of the two ends. */
  readonly a: number;
  readonly b: number;
  readonly tiles: number;
  /** Distance between the ends on the hexagon of side 1, crossing k of n at (k + 1)/(n + 1) along its edge. */
  readonly span: number;
}

const offsetsOf = (b: Border): number[] => {
  const o = [0];
  for (const m of b.perEdge) o.push(o[o.length - 1] + m);
  return o;
};

function point(j: number, i: number, n: number): [number, number] {
  const a0 = (j * Math.PI) / 3, a1 = ((j + 1) * Math.PI) / 3, u = (i + 1) / (n + 1);
  return [Math.cos(a0) + (Math.cos(a1) - Math.cos(a0)) * u, Math.sin(a0) + (Math.sin(a1) - Math.sin(a0)) * u];
}

/** Every line of a border, in order of its lower end. */
export function linesOf(b: Border): Line[] {
  const o = offsetsOf(b);
  const edge = new Int8Array(b.mate.length);
  for (let j = 0; j < 6; j++) edge.fill(j, o[j], o[j + 1]);
  const out: Line[] = [];
  for (let p = 0; p < b.mate.length; p++) {
    const q = b.mate[p];
    if (q < p) continue;
    const [x0, y0] = point(edge[p], p - o[edge[p]], b.perEdge[edge[p]]);
    const [x1, y1] = point(edge[q], q - o[edge[q]], b.perEdge[edge[q]]);
    out.push({ p, q, a: edge[p], b: edge[q], tiles: b.chords[p], span: Math.hypot(x1 - x0, y1 - y0) });
  }
  return out;
}

const SPAN_EPS = 1e-9;
const measure = (l: Line, by: Ranking): number => (by === 'tiles' ? l.tiles : l.span);

/** The lines longest first, and the sizes k at which the k-th line is strictly longer than the next (the last is every line). */
export function ranked(b: Border, by: Ranking, only: (l: Line) => boolean = () => true): { lines: Line[]; cuts: number[] } {
  const lines = linesOf(b).filter(only).sort((x, y) => measure(y, by) - measure(x, by) || x.p - y.p);
  const cuts: number[] = [];
  for (let k = 1; k <= lines.length; k++) {
    if (k === lines.length || measure(lines[k - 1], by) - measure(lines[k], by) > (by === 'span' ? SPAN_EPS : 0)) cuts.push(k);
  }
  return { lines, cuts };
}

/** The picture of some lines: ends per edge, then the pairs by the rank of their ends round the hexagon. */
export function picture(lines: readonly Line[]): string {
  const ends = lines.flatMap((l) => [l.p, l.q]).sort((x, y) => x - y);
  const rank = new Map(ends.map((p, i) => [p, i]));
  const perEdge = [0, 0, 0, 0, 0, 0];
  for (const l of lines) { perEdge[l.a]++; perEdge[l.b]++; }
  return `${perEdge.join(',')}|${lines.map((l) => `${rank.get(l.p)}-${rank.get(l.q)}`).sort().join(' ')}`;
}

/**
 * The largest k such that, for every size k' ≤ k that is a cut at both
 * levels, the k' longest lines of the two borders have the same picture,
 * and k itself is such a cut. 0 if the first common cut already differs.
 */
export function topMatch(x: Border, y: Border, by: Ranking, only: (l: Line) => boolean = () => true): number {
  const rx = ranked(x, by, only), ry = ranked(y, by, only);
  const common = rx.cuts.filter((k) => ry.cuts.includes(k));
  let best = 0;
  for (const k of common) {
    if (picture(rx.lines.slice(0, k)) !== picture(ry.lines.slice(0, k))) break;
    best = k;
  }
  return best;
}

/** A line that joins two different edges. */
export const isThrough = (l: Line): boolean => l.a !== l.b;

/** Where an end sits along its edge: crossing k of n at (k + 1)/(n + 1). */
export function placeOf(b: Border, p: number): number {
  const o = offsetsOf(b);
  let j = 0;
  while (p >= o[j + 1]) j++;
  return (p - o[j] + 1) / (b.perEdge[j] + 1);
}

export interface Recurrence {
  /** Through lines at the lower and the higher level. */
  readonly before: number;
  readonly after: number;
  /** The largest k for which the k widest through lines of the two levels have the same picture (`topMatch`). */
  readonly k: number;
  /** Over those k lines paired in order round the hexagon: the largest move of an end along its edge. */
  readonly drift: number;
  /** The smallest and largest ratio of tiles passed, higher level over lower. */
  readonly growth: readonly [number, number];
}

/** How far the through lines of one border are found again, widest first, in another border of the same type. */
export function recurrence(x: Border, y: Border): Recurrence {
  const rx = ranked(x, 'span', isThrough), ry = ranked(y, 'span', isThrough);
  const k = topMatch(x, y, 'span', isThrough);
  const ax = rx.lines.slice(0, k).sort((l, m) => l.p - m.p), ay = ry.lines.slice(0, k).sort((l, m) => l.p - m.p);
  let drift = 0, lo = Infinity, hi = 0;
  for (let i = 0; i < k; i++) {
    drift = Math.max(drift, Math.abs(placeOf(x, ax[i].p) - placeOf(y, ay[i].p)), Math.abs(placeOf(x, ax[i].q) - placeOf(y, ay[i].q)));
    const g = ay[i].tiles / ax[i].tiles;
    lo = Math.min(lo, g);
    hi = Math.max(hi, g);
  }
  return { before: rx.lines.length, after: ry.lines.length, k, drift, growth: [k ? lo : 0, hi] };
}

/** By lower end position: how many lines of the border are strictly longer. */
export function ranks(b: Border, by: Ranking): Map<number, number> {
  const { lines } = ranked(b, by);
  const out = new Map<number, number>();
  let r = 0;
  lines.forEach((l, i) => {
    if (i > 0 && measure(lines[i - 1], by) - measure(l, by) > (by === 'span' ? SPAN_EPS : 0)) r = i;
    out.set(l.p, r);
  });
  return out;
}

export interface Piece { readonly path: readonly number[]; readonly type: HexType; readonly p: number }

/** How each line of each type at each level is made of its children's lines, built once per (level, type). */
export class Decomposer {
  private readonly compositions = new Map<string, { typeAt: Map<number, HexType>; route: Map<number, readonly { slot: number; pos: number }[]> }>();

  constructor(readonly states: readonly State[]) {}

  private at(level: number, type: HexType) {
    const key = `${level}.${type}`;
    let m = this.compositions.get(key);
    if (!m) {
      const c = compose(this.states[level - 1], type);
      m = { typeAt: new Map(c.kids.map((k) => [k.slot, k.type])), route: new Map(c.routes.map((r) => [r.from, r.enters])) };
      this.compositions.set(key, m);
    }
    return m;
  }

  /** A line of a level-`level` supertile (by either end) as the lines of its descendants `depth` levels down, in the order the strand passes them from its lower end. */
  pieces(level: number, type: HexType, p: number, depth: number): Piece[] {
    const lo = Math.min(p, this.states[level][type].mate[p]);
    if (depth === 0) return [{ path: [], type, p: lo }];
    const m = this.at(level, type);
    return m.route.get(lo)!.flatMap((x) => this.pieces(level - 1, m.typeAt.get(x.slot)!, x.pos, depth - 1)
      .map((piece) => ({ ...piece, path: [x.slot, ...piece.path] })));
  }
}

/** Lines joining each pair of distinct edges: counts[a][b] for a < b. U-turns are left out. */
export function skeleton(b: Border): number[][] {
  const out = Array.from({ length: 6 }, () => new Array<number>(6).fill(0));
  for (const l of linesOf(b)) if (l.a !== l.b) out[l.a][l.b]++;
  return out;
}

/**
 * Bundles: maximal runs of lines whose ends are consecutive crossings at
 * both ends (crossing p with q, p + 1 with q − 1, and so on) and stay on one
 * edge at each end. Each bundle as one line of width `width`.
 */
export function bundles(b: Border): { p: number; q: number; a: number; b: number; width: number }[] {
  const o = offsetsOf(b);
  const edge = new Int8Array(b.mate.length);
  for (let j = 0; j < 6; j++) edge.fill(j, o[j], o[j + 1]);
  const out: { p: number; q: number; a: number; b: number; width: number }[] = [];
  const used = new Uint8Array(b.mate.length);
  for (let p = 0; p < b.mate.length; p++) {
    const q = b.mate[p];
    if (q < p || used[p]) continue;
    let w = 1;
    while (p + w < q - w && b.mate[p + w] === q - w && edge[p + w] === edge[p] && edge[q - w] === edge[q]) { used[p + w] = 1; w++; }
    out.push({ p, q, a: edge[p], b: edge[q], width: w });
  }
  return out;
}
