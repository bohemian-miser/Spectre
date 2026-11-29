/**
 * Which pieces of two circuits stand in the same place of the same
 * arrangement, whatever their words are.
 *
 * A sentence is the row of pieces a piece is written in (for a circuit, its
 * own row round the ring). Two sentences have the same shape when
 *  - they have the same number of items, and
 *  - for every two positions, the items there are copies of each other in
 *    one sentence exactly when they are in the other, and some drawing
 *    (forwards, backwards, mirrored, both) takes the first to the second in
 *    both sentences.
 * An item is whatever stands between two cuts: a single letter counts like
 * any piece, so a letter in one sentence corresponds to the piece standing
 * at its position in the other. Words play no part.
 *
 * A line may fit read the same way as the other or the other way round, and
 * a ring from any of its items, either way round. Lengths play no part in
 * whether a sentence fits, but of several ways that fit, the one that keeps
 * the order of the items' lengths in the most pairs of positions is taken;
 * then, for a line, the way its parent was fitted, and for a ring, the
 * first from its start.
 *
 * The circuits' own rows correspond. Where two corresponding pieces are both
 * written in smaller pieces and the two sentences have the same shape, their
 * items correspond position by position, and so on down. Each circuit is
 * fitted to the one before it.
 *
 * Corresponding pieces share a place. Copies within one sentence share a
 * place too, since they are written alike.
 */
import type { Grammar, Node, Tree } from './grammar';
import { nodesOf } from './grammar';

/** The drawings that take item x to item y of one sentence, as a mask of 1 << d; 0 when they are not copies. */
function relation(g: Grammar, x: Node, y: Node): number {
  if (x.rule !== y.rule) return 0;
  const same = g.rules[x.rule].same;
  let mask = 0;
  for (let d = 0; d < 4; d++) if (same & (1 << (d ^ x.d ^ y.d))) mask |= 1 << d;
  return mask;
}

/** Whether sentence `a` and sentence `b` read through `at` have the same shape. */
function fits(g: Grammar, a: readonly Node[], b: readonly Node[], at: (i: number) => number): boolean {
  for (let i = 0; i < a.length; i++) {
    for (let j = i + 1; j < a.length; j++) {
      const p = relation(g, a[i], a[j]), q = relation(g, b[at(i)], b[at(j)]);
      if (p || q ? !(p & q) : false) return false;
    }
  }
  return true;
}

/** A fit: position i of the earlier sentence against position `at(i)` of the later, which is read the other way round when `flipped`. */
interface Fit { readonly at: (i: number) => number; readonly flipped: boolean }

/** How many pairs of positions have their two items' lengths in the same order in both sentences. */
function order(a: readonly Node[], b: readonly Node[], at: (i: number) => number): number {
  let same = 0;
  for (let i = 0; i < a.length; i++) {
    for (let j = i + 1; j < a.length; j++) if (Math.sign(a[i].length - a[j].length) === Math.sign(b[at(i)].length - b[at(j)].length)) same++;
  }
  return same;
}

/** The fit among `ways`, in their order, that keeps the order of lengths best; null when none fits. */
function best(g: Grammar, a: readonly Node[], b: readonly Node[], ways: readonly Fit[]): Fit | null {
  let fit: Fit | null = null, most = -1;
  for (const w of ways) {
    if (!fits(g, a, b, w.at)) continue;
    const o = order(a, b, w.at);
    if (o > most) { most = o; fit = w; }
  }
  return fit;
}

/** How line `b` fits line `a`, null when the shapes differ; of two ways that tie, the one given by `flipped`. */
function fitLine(g: Grammar, a: readonly Node[], b: readonly Node[], flipped: boolean): Fit | null {
  const n = a.length;
  if (b.length !== n) return null;
  const ways: Fit[] = [{ at: (i) => i, flipped: false }, { at: (i) => n - 1 - i, flipped: true }];
  if (flipped) ways.reverse();
  return best(g, a, b, ways);
}

function fitRing(g: Grammar, a: readonly Node[], b: readonly Node[]): Fit | null {
  const n = a.length;
  if (b.length !== n) return null;
  const ways: Fit[] = [];
  for (let r = 0; r < n; r++) ways.push({ at: (i) => (i + r) % n, flipped: false }, { at: (i) => (r + n - i) % n, flipped: true });
  return best(g, a, b, ways);
}

/**
 * Gives every node of the trees its place, and marks the ones that
 * correspond to a node of a neighbouring circuit; returns the number of
 * places.
 */
export function place(g: Grammar, trees: readonly Tree[]): number {
  const ids = new Map<string, number>();
  const id = (key: string): number => ids.get(key) ?? (ids.set(key, ids.size), ids.size - 1);
  /** A place of its own, by the place above and the piece. */
  const alone = (x: Node, above: string, m: number): void => {
    x.place = id(`${above}/${m}:${x.rule}`);
    for (const k of x.kids ?? []) alone(k, String(x.place), m);
  };
  const pair = (a: Node, b: Node, m: number, flipped: boolean): void => {
    b.place = a.place;
    a.matched = b.matched = true;
    b.partner = a;
    if (!b.kids) return;
    const way = a.kids && fitLine(g, a.kids, b.kids, flipped);
    if (way && a.kids) a.kids.forEach((k, i) => pair(k, b.kids![way.at(i)], m, way.flipped));
    else for (const k of b.kids) alone(k, String(b.place), m);
  };
  trees.forEach((t, m) => {
    const before = m ? trees[m - 1].row : null;
    const way = before && fitRing(g, before, t.row);
    if (way && before) before.forEach((k, i) => pair(k, t.row[way.at(i)], m, way.flipped));
    else for (const x of t.row) alone(x, 'top', m);
  });
  return ids.size;
}

export interface Agreement {
  /** The deepest layer, from 1, at which every piece of the later circuit corresponds to one of the earlier; 0 when the circuits' rows already differ. */
  readonly whole: number;
  /** The deepest layer at which any piece corresponds. */
  readonly some: number;
  /** Per layer, from 1: the pieces of the later circuit, how many correspond, and each `earlier length -> later length` met with its count. */
  readonly layers: readonly { readonly pieces: number; readonly matched: number; readonly lengths: readonly (readonly [number, number, number])[] }[];
}

/** How far down the tree of a circuit corresponds to the one before it, after `place`. */
export function agreement(tree: Tree): Agreement {
  const layers: { pieces: number; matched: number; by: Map<string, [number, number, number]> }[] = [];
  for (const x of nodesOf(tree)) {
    const l = (layers[x.depth] ??= { pieces: 0, matched: 0, by: new Map() });
    l.pieces++;
    if (!x.partner) continue;
    l.matched++;
    const key = `${x.partner.length} ${x.length}`;
    const e = l.by.get(key);
    if (e) e[2]++; else l.by.set(key, [x.partner.length, x.length, 1]);
  }
  let whole = 0, some = 0;
  layers.forEach((l, d) => {
    if (l.matched === l.pieces && whole === d) whole = d + 1;
    if (l.matched) some = d + 1;
  });
  return { whole, some, layers: layers.map((l) => ({ pieces: l.pieces, matched: l.matched, lengths: [...l.by.values()].sort((x, y) => y[1] - x[1]) })) };
}
