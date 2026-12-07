/**
 * Whether two metatiles are the same picture: a hexagon with one line per
 * strand between crossings on its sides.
 *
 *  - `sameMeta`: the same as drawn. The same number of crossings on each
 *    side, the same pairs of crossings joined, in the same order, and every
 *    corner and line end in the same place.
 *  - `mirrorMeta`: the same after a reflection. One of them, flipped and
 *    turned by some sixth of a turn, has the other's corners and the other's
 *    lines (as a set, either way round).
 *
 * A metatile's lines are drawn from their two ends alone, so the ends say
 * where the whole line is. Nothing here knows the rule, the level or the
 * type; it reads positions and pairings.
 */
export interface MetaPrint {
  /** Crossings on sides 0 to 5. */
  readonly perEdge: readonly number[];
  /** Per line: side and crossing of each end (j, i, j, i). */
  readonly pairs: readonly number[];
  /** Corners 0 to 5 (x, y), the hexagon centred on the origin with side 1. */
  readonly corners: readonly number[];
  /** Per line: its two ends (x, y, x, y). */
  readonly ends: readonly number[];
}

const close = (a: readonly number[], b: readonly number[], tolerance: number): boolean => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > tolerance) return false;
  return true;
};

export function sameMeta(a: MetaPrint, b: MetaPrint, tolerance = 1e-9): boolean {
  return close(a.perEdge, b.perEdge, 0) && close(a.pairs, b.pairs, 0) && close(a.corners, b.corners, tolerance) && close(a.ends, b.ends, tolerance);
}

/** Points and lines as a set: each rounded to a millionth of a side, lines with their lower end first, sorted. */
function asSet(corners: readonly number[], ends: readonly number[]): string {
  const r = (v: number): number => Math.round(v * 1e6) + 0;
  const pts: string[] = [];
  for (let i = 0; i < corners.length; i += 2) pts.push(`${r(corners[i])},${r(corners[i + 1])}`);
  const lines: string[] = [];
  for (let i = 0; i < ends.length; i += 4) {
    const p = `${r(ends[i])},${r(ends[i + 1])}`, q = `${r(ends[i + 2])},${r(ends[i + 3])}`;
    lines.push(p < q ? `${p}-${q}` : `${q}-${p}`);
  }
  return `${pts.sort().join(' ')}|${lines.sort().join(' ')}`;
}

const sets = new WeakMap<MetaPrint, string>();
const mirrors = new WeakMap<MetaPrint, string[]>();

/** `xy` flipped (y to −y) and turned by k sixths of a turn. */
function flipped(xy: readonly number[], k: number): number[] {
  const c = Math.cos((k * Math.PI) / 3), s = Math.sin((k * Math.PI) / 3);
  const out: number[] = [];
  for (let i = 0; i < xy.length; i += 2) out.push(c * xy[i] + s * xy[i + 1], s * xy[i] - c * xy[i + 1]);
  return out;
}

export function mirrorMeta(a: MetaPrint, b: MetaPrint): boolean {
  if (a.ends.length !== b.ends.length) return false;
  let mine = sets.get(a);
  if (!mine) sets.set(a, (mine = asSet(a.corners, a.ends)));
  let theirs = mirrors.get(b);
  if (!theirs) mirrors.set(b, (theirs = [0, 1, 2, 3, 4, 5].map((k) => asSet(flipped(b.corners, k), flipped(b.ends, k)))));
  return theirs.includes(mine);
}

export interface Likeness {
  /** The first item this one is the same as; its own index if none before it is. */
  readonly sameAs: number;
  /** For an item that is the same as none before it: the first before it that it is a mirror of, or −1. */
  readonly mirrorOf: number;
}

/** Each item against every one before it. */
export function likeness(items: readonly MetaPrint[]): Likeness[] {
  const out: Likeness[] = [];
  items.forEach((x, i) => {
    let sameAs = i;
    for (let j = 0; j < i; j++) if (out[j].sameAs === j && sameMeta(items[j], x)) { sameAs = j; break; }
    let mirrorOf = -1;
    if (sameAs === i) for (let j = 0; j < i; j++) if (out[j].sameAs === j && mirrorMeta(items[j], x)) { mirrorOf = j; break; }
    out.push({ sameAs, mirrorOf });
  });
  return out;
}
