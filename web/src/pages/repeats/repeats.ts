/**
 * A cyclic turn word cut into its repeated stretches, layer by layer.
 *
 * A stretch and a copy of it may differ by the way they are drawn: forwards,
 * backwards (letters reversed, left and right swapped), mirrored (left and
 * right swapped) or both (letters reversed). Copies never overlap.
 *
 * Layer 1 cuts the whole word, read as a ring; what lies between copies is a
 * piece too. Each later layer cuts every piece of the layer before in the
 * same way, as a line. A piece with no repeated stretch of `MIN_LENGTH`
 * letters stays whole. The layers end when no piece is cut.
 *
 * Within a layer, pieces that are copies of one another form a class, named
 * by the word of its first piece; a class keeps its id through every layer
 * it appears in. A piece with no copy in its layer has no class.
 *
 * How a word is cut, in order:
 *  1. a ring that has slices is cut into them (`slicesOf` in
 *     `structure.ts`): one word k times over, or all but one of the k alike.
 *     The slice that differs is then cut where the others are;
 *  2. any other word is cut as its one spelling reads: a ring from the
 *     letter and in the drawing that spell it least (`ringSpelling`), a
 *     line in the least of its four drawings. So the cut does not depend on
 *     the tile the walk started at, the way it went, or which copy of a
 *     piece is met first;
 *  3. the longest stretch with two copies that do not overlap;
 *  4. among stretches of that length, the one with the most copies that do
 *     not overlap;
 *  5. then the one whose own word holds the longest repeated stretch, so a
 *     cut is placed where the next layer has most to find;
 *  6. then the one whose word, taken as the least of its four drawings by
 *     character code, is least;
 *  7. then the one starting earliest;
 *  8. a stretch so chosen that is itself a shorter stretch several times
 *     over (L R L R L R L R) gives way to the shorter one, taken as many
 *     times as reaches `MIN_LENGTH` letters and read from whichever of its
 *     letters gives the most copies, then by 6 and 7. So a run is cut into
 *     its periods in one layer, not into halves layer after layer.
 * Copies of the chosen stretch are taken from the earliest on, each the first
 * that clears the one before; on a ring every first copy is tried and the
 * earliest that gives the most copies is kept.
 */

import { slicesOf } from './structure';
import { DRAWINGS, Hashed, backwards, canonical, drawingOf, drawings, linePeriod, mirrored, powers, reversed, ringSpelling, type Drawing } from './word';

export { DRAWINGS, backwards, canonical, drawingOf, drawings, mirrored, type Drawing } from './word';

export const MIN_LENGTH = 3;

export interface Piece {
  /** First letter, as an index into the word; a piece of layer 1 may run past the end and round to the start. */
  readonly start: number;
  readonly length: number;
  /** Class id, or null for a piece with no copy in its layer. */
  readonly cls: number | null;
  /** How the piece is drawn relative to its class's word. */
  readonly drawing: Drawing | null;
}

export interface RepeatClass {
  readonly id: number;
  /** The word of the first piece of the class. */
  readonly word: string;
}

export interface Layer {
  /** In order round the word, covering it once. */
  readonly pieces: readonly Piece[];
}

export interface Analysis {
  readonly word: string;
  readonly layers: readonly Layer[];
  readonly classes: readonly RepeatClass[];
}

export interface Segment { readonly start: number; readonly length: number }

/** A word's windows, keyed so that two windows have one key exactly when they are copies. */
export class Windows {
  readonly n: number;
  private readonly size: number;
  private readonly h: readonly Hashed[];
  constructor(readonly word: string, readonly ring: boolean) {
    this.n = word.length;
    const text = ring ? word + word : word;
    this.size = text.length;
    const [pow1, pow2] = powers(this.size);
    this.h = [text, mirrored(text), reversed(text), backwards(text)].map((t) => new Hashed(t, pow1, pow2));
  }
  /** Windows of length `len` start at 0 up to (not including) this. */
  count(len: number): number {
    return this.ring ? this.n : this.n - len + 1;
  }
  key(i: number, len: number): number {
    const j = this.size - i - len;
    return Math.min(this.h[0].key(i, len), this.h[1].key(i, len), this.h[2].key(j, len), this.h[3].key(j, len));
  }
  /** Starts of the windows of length `len`, grouped by key, each group ascending. */
  groups(len: number): number[][] {
    const by = new Map<number, number[]>();
    for (let i = 0, m = this.count(len); i < m; i++) {
      const k = this.key(i, len);
      const g = by.get(k);
      if (g) g.push(i); else by.set(k, [i]);
    }
    return [...by.values()];
  }
  /** The most copies of length `len` among `starts` that do not overlap, earliest first. */
  spread(starts: readonly number[], len: number): number[] {
    const from = (first: number): number[] => {
      const out = [starts[first]];
      const end = this.ring ? starts[first] + this.n : Infinity;
      for (let k = first + 1; k < starts.length; k++) {
        if (starts[k] >= out[out.length - 1] + len && starts[k] + len <= end) out.push(starts[k]);
      }
      return out;
    };
    let best = from(0);
    if (this.ring) {
      for (let f = 1; f < starts.length && starts[f] < starts[0] + len; f++) {
        const s = from(f);
        if (s.length > best.length) best = s;
      }
    }
    return best;
  }
  /** Whether some stretch of length `len` has two copies that do not overlap. */
  repeats(len: number): boolean {
    if (len < 1 || 2 * len > this.n) return false;
    if (this.ring) return this.groups(len).some((g) => g.length > 1 && this.spread(g, len).length > 1);
    // on a line, the first copy and any that clears it
    const first = new Map<number, number>();
    for (let i = 0, m = this.count(len); i < m; i++) {
      const k = this.key(i, len);
      const f = first.get(k);
      if (f === undefined) first.set(k, i);
      else if (i - f >= len) return true;
    }
    return false;
  }
  /**
   * The length of the longest stretch with two copies that do not overlap, if
   * it is longer than `above`; else `above`. A stretch that repeats still
   * repeats with its last letter dropped, so the length is found by halving.
   */
  longest(above = MIN_LENGTH - 1): number {
    if (!this.repeats(above + 1)) return above;
    let lo = above + 1, hi = Math.floor(this.n / 2);
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.repeats(mid)) lo = mid; else hi = mid - 1;
    }
    return lo;
  }
  /**
   * Per start: whether the stretch of `len` letters from it holds a stretch
   * of `d` letters twice without overlap. One pass over the word for all the
   * starts.
   */
  holding(starts: readonly number[], len: number, d: number): boolean[] {
    const last = this.size - d;
    // per window of d letters: where the nearest copy clear of it ends
    const ends = new Float64Array(last + 2).fill(Infinity);
    const by = new Map<number, number[]>();
    for (let i = 0; i <= last; i++) {
      const j = this.size - i - d;
      const k = Math.min(this.h[0].key(i, d), this.h[1].key(i, d), this.h[2].key(j, d), this.h[3].key(j, d));
      const g = by.get(k);
      if (g) g.push(i); else by.set(k, [i]);
    }
    for (const g of by.values()) {
      for (let a = 0, b = 0; a < g.length; a++) {
        while (b < g.length && g[b] < g[a] + d) b++;
        if (b < g.length) ends[g[a]] = g[b] + d;
      }
    }
    // the earliest such end among the windows from each letter on
    for (let i = last - 1; i >= 0; i--) if (ends[i + 1] < ends[i]) ends[i] = ends[i + 1];
    return starts.map((s) => s <= last && ends[s] <= s + len);
  }
  text(start: number, len: number): string {
    return start + len <= this.n ? this.word.slice(start, start + len) : this.word.slice(start) + this.word.slice(0, start + len - this.n);
  }
}

/** The longest repeated stretch inside `word` read as a line; 0 if below `MIN_LENGTH`. */
export function longestRepeat(word: string, ring = false): number {
  const len = new Windows(word, ring).longest();
  return len < MIN_LENGTH ? 0 : len;
}

/** `word` cut by rules 3 to 9 at the top of this file, as it is spelt. */
function cutSpelt(word: string, ring: boolean): Segment[] | null {
  const w = new Windows(word, ring);
  let len = w.longest();
  if (len < MIN_LENGTH) return null;
  /** Of stretches of one length, each by its copies: the one rules 5 to 7 keep. */
  const pick = (cands: number[][], inner: boolean): number[] => {
    const most = Math.max(...cands.map((s) => s.length));
    cands = cands.filter((s) => s.length === most);
    if (inner && cands.length > 1) {
      // the longest stretch any candidate holds twice, by halving, then the candidates that hold one
      const firsts = cands.map((s) => s[0]);
      const some = (d: number): boolean => w.holding(firsts, len, d).some(Boolean);
      if (some(MIN_LENGTH)) {
        let lo = MIN_LENGTH, hi = Math.floor(len / 2);
        while (lo < hi) {
          const mid = (lo + hi + 1) >> 1;
          if (some(mid)) lo = mid; else hi = mid - 1;
        }
        const held = w.holding(firsts, len, lo);
        cands = cands.filter((_, i) => held[i]);
      }
    }
    let copies = cands[0];
    if (cands.length > 1) {
      let least = canonical(w.text(copies[0], len));
      for (const s of cands.slice(1)) {
        const c = canonical(w.text(s[0], len));
        if (c < least || (c === least && s[0] < copies[0])) { least = c; copies = s; }
      }
    }
    return copies;
  };
  let copies = pick(w.groups(len).map((g) => w.spread(g, len)).filter((s) => s.length > 1), true);
  // a stretch that is a row of a shorter one: the shorter one, from whichever of its letters gives most copies
  const at = copies[0], period = linePeriod(w.text(at, len));
  const unit = period * Math.ceil(MIN_LENGTH / period);
  if (2 * period <= len && unit < len) {
    const turns = new Set<number>();
    for (let t = 0; t < period; t++) turns.add(w.key(at + t, unit));
    len = unit;
    copies = pick(w.groups(len).filter((g) => turns.has(w.key(g[0], len))).map((g) => w.spread(g, len)), false);
  }
  const first = canonical(w.text(copies[0], len));
  for (const s of copies) if (canonical(w.text(s, len)) !== first) throw new Error('two different stretches share a hash');
  const out: Segment[] = [];
  const n = word.length;
  if (!ring && copies[0] > 0) out.push({ start: 0, length: copies[0] });
  copies.forEach((s, i) => {
    out.push({ start: s, length: len });
    const next = i + 1 < copies.length ? copies[i + 1] : ring ? copies[0] + n : n;
    if (next > s + len) out.push({ start: ring ? (s + len) % n : s + len, length: next - s - len });
  });
  return out;
}

/** A ring's first cut, in order round it. `odd` is the slice that is not a copy of the others, when it is cut into slices and has one. */
export function cutRing(word: string): { segs: Segment[]; odd: number | null } | null {
  const n = word.length;
  const slices = slicesOf(word);
  if (slices) return { segs: Array.from({ length: slices.count }, (_, j) => ({ start: (slices.start + j * slices.length) % n, length: slices.length })), odd: slices.odd };
  const { form, drawing, start } = ringSpelling(word);
  const segs = cutSpelt(form, true);
  if (!segs) return null;
  // letter j of the spelling is letter start + j of the word, or of the word read from its far end
  if (drawing === 0 || drawing === 2) return { segs: segs.map((s) => ({ start: (start + s.start) % n, length: s.length })), odd: null };
  return { segs: segs.map((s) => ({ start: (((n - start - s.start - s.length) % n) + n) % n, length: s.length })).reverse(), odd: null };
}

/**
 * `word` cut by the rules at the top of this file: the pieces in order.
 * Null if nothing repeats.
 */
export function cut(word: string, ring: boolean): Segment[] | null {
  if (ring) return cutRing(word)?.segs ?? null;
  const four = drawings(word);
  let d = 0;
  for (let k = 1; k < 4; k++) if (four[k] < four[d]) d = k;
  const segs = cutSpelt(four[d], false);
  if (!segs || d === 0 || d === 2) return segs;
  return segs.map((s) => ({ start: word.length - s.start - s.length, length: s.length })).reverse();
}

/** The layers of a cyclic turn word. */
export function analyse(word: string): Analysis {
  const n = word.length;
  const at = (s: Segment): string => (s.start + s.length <= n ? word.slice(s.start, s.start + s.length) : word.slice(s.start) + word.slice(0, s.start + s.length - n));
  const classIds = new Map<string, number>();
  const classes: RepeatClass[] = [];
  /** The pieces of a layer from its segments: a class for every word with a copy among them. */
  const layerOf = (segs: readonly Segment[]): Layer => {
    const words = segs.map(at);
    const keys = words.map(canonical);
    const copies = new Map<string, number>();
    for (const k of keys) copies.set(k, (copies.get(k) ?? 0) + 1);
    return {
      pieces: segs.map((s, i): Piece => {
        if (s.length < MIN_LENGTH || copies.get(keys[i])! < 2) return { ...s, cls: null, drawing: null };
        let id = classIds.get(keys[i]);
        if (id === undefined) {
          id = classes.length;
          classIds.set(keys[i], id);
          classes.push({ id, word: words[i] });
        }
        return { ...s, cls: id, drawing: drawingOf(words[i], classes[id].word) };
      }),
    };
  };
  const cuts = new Map<string, Segment[] | null>();
  const cutOf = (piece: string): Segment[] | null => {
    let c = cuts.get(piece);
    if (c === undefined) cuts.set(piece, (c = cut(piece, false)));
    return c;
  };

  const layers: Layer[] = [];
  const top = cutRing(word);
  let segs: Segment[] = top?.segs ?? [{ start: 0, length: n }];
  // the slice that differs is cut where the others are
  let like = top && top.odd !== null ? { odd: segs[top.odd], as: at(segs[top.odd ? 0 : 1]) } : null;
  for (;;) {
    layers.push(layerOf(segs));
    let changed = false;
    const next: Segment[] = [];
    for (const s of segs) {
      const inner = cutOf(like && s === like.odd ? like.as : at(s));
      if (!inner) { next.push(s); continue; }
      changed = true;
      for (const t of inner) next.push({ start: (s.start + t.start) % n, length: t.length });
    }
    like = null;
    if (!changed) break;
    segs = next;
  }
  return { word, layers, classes };
}

export interface ClassCount {
  readonly cls: number;
  readonly length: number;
  readonly copies: number;
  /** Copies drawn each way, in the order of `DRAWINGS`. */
  readonly drawn: readonly [number, number, number, number];
}

/** The classes of a layer, longest first, and the letters in no class. */
export function legend(a: Analysis, layer: number): { classes: ClassCount[]; unmatched: number } {
  return legendOf(a.layers[layer].pieces);
}

/** The classes of a row of pieces, longest first, and the letters in no class. */
export function legendOf(pieces: readonly Piece[]): { classes: ClassCount[]; unmatched: number } {
  const by = new Map<number, { length: number; drawn: [number, number, number, number] }>();
  let unmatched = 0;
  for (const p of pieces) {
    if (p.cls === null) { unmatched += p.length; continue; }
    let c = by.get(p.cls);
    if (!c) by.set(p.cls, (c = { length: p.length, drawn: [0, 0, 0, 0] }));
    c.drawn[DRAWINGS.indexOf(p.drawing!)]++;
  }
  const classes = [...by].map(([cls, c]) => ({ cls, length: c.length, copies: c.drawn.reduce((x, y) => x + y, 0), drawn: c.drawn }));
  classes.sort((x, y) => y.length - x.length || x.cls - y.cls);
  return { classes, unmatched };
}
