/**
 * Whether two metatiles are the same: the same number of crossings on each
 * side, and the same pairs of crossings joined by a line.
 *
 * Only the pairing is compared. A metatile's lines are drawn from their two
 * ends alone, so the pairing is the whole picture; and the hand, which
 * flips at every level for every type and combination, says nothing about
 * the combination. A metatile and the same pairing one level up are the
 * same here, though one is drawn clockwise and the other anticlockwise.
 *
 * `mirrorMeta` is a different thing: the pairing read the other way round
 * the hexagon (side j for side k − j, each side's crossings in reverse),
 * for some k. Nothing here knows the rule, the level or the type.
 */
export interface MetaPrint {
  /** Crossings on sides 0 to 5. */
  readonly perEdge: readonly number[];
  /** Per line: side and crossing of each end (j, i, j, i). */
  readonly pairs: readonly number[];
}

/** The pairing as text: crossings per side, then the lines, each with its lower end first, sorted. */
function text(perEdge: readonly number[], pairs: readonly number[]): string {
  const lines: string[] = [];
  for (let i = 0; i < pairs.length; i += 4) {
    const a = pairs[i] * 1e6 + pairs[i + 1], b = pairs[i + 2] * 1e6 + pairs[i + 3];
    lines.push(a < b ? `${a}-${b}` : `${b}-${a}`);
  }
  return `${perEdge.join(',')}|${lines.sort().join(' ')}`;
}

const texts = new WeakMap<MetaPrint, string>();
const textOf = (p: MetaPrint): string => {
  let t = texts.get(p);
  if (t === undefined) texts.set(p, (t = text(p.perEdge, p.pairs)));
  return t;
};

export const sameMeta = (a: MetaPrint, b: MetaPrint): boolean => textOf(a) === textOf(b);

/** The pairing read the other way round: side j becomes side k − j, and crossing i of n becomes n − 1 − i. */
export function flipped(p: MetaPrint, k: number): MetaPrint {
  const side = (j: number): number => (((k - j) % 6) + 6) % 6;
  const perEdge = [0, 0, 0, 0, 0, 0];
  for (let j = 0; j < 6; j++) perEdge[side(j)] = p.perEdge[j];
  const pairs: number[] = [];
  for (let i = 0; i < p.pairs.length; i += 2) pairs.push(side(p.pairs[i]), p.perEdge[p.pairs[i]] - 1 - p.pairs[i + 1]);
  return { perEdge, pairs };
}

const flips = new WeakMap<MetaPrint, string[]>();

export function mirrorMeta(a: MetaPrint, b: MetaPrint): boolean {
  if (a.pairs.length !== b.pairs.length) return false;
  let f = flips.get(b);
  if (!f) flips.set(b, (f = [0, 1, 2, 3, 4, 5].map((k) => { const m = flipped(b, k); return text(m.perEdge, m.pairs); })));
  return f.includes(textOf(a));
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
  const first = new Map<string, number>();
  items.forEach((x, i) => {
    const t = textOf(x);
    const sameAs = first.get(t) ?? i;
    if (sameAs === i) first.set(t, i);
    let mirrorOf = -1;
    if (sameAs === i) for (let j = 0; j < i; j++) if (out[j].sameAs === j && mirrorMeta(items[j], x)) { mirrorOf = j; break; }
    out.push({ sameAs, mirrorOf });
  });
  return out;
}
