/**
 * A cyclic turn word cut into its repeated stretches, layer by layer.
 *
 * A stretch and a copy of it may differ by the way they are drawn: forwards,
 * backwards (letters reversed, left and right swapped), mirrored (left and
 * right swapped) or both (letters reversed). Copies never overlap.
 *
 * Layer 1 cuts the whole word, read as a ring, at the copies of its longest
 * repeated stretch; what lies between copies is a piece too. Each later layer
 * cuts every piece of the layer before in the same way, as a line. A piece
 * with no repeated stretch of `MIN_LENGTH` letters stays whole. The layers
 * end when no piece is cut.
 *
 * Within a layer, pieces that are copies of one another form a class, named
 * by the word of its first piece; a class keeps its id through every layer
 * it appears in. A piece with no copy in its layer has no class.
 *
 * How a word is cut, in order:
 *  1. the longest stretch with two copies that do not overlap;
 *  2. among stretches of that length, the one with the most copies that do
 *     not overlap;
 *  3. then the one whose own word holds the longest repeated stretch, so a
 *     cut is placed where the next layer has most to find;
 *  4. then the one whose word, taken as the least of its four drawings by
 *     character code, is least;
 *  5. then the one starting earliest.
 * Copies of the chosen stretch are taken from the earliest on, each the first
 * that clears the one before; on a ring every first copy is tried and the
 * earliest that gives the most copies is kept.
 * Copies of one word are cut alike: the first piece met with that word is
 * cut, and the cuts are carried to the others, turned round for the ones read
 * backwards.
 */

export const MIN_LENGTH = 3;

export type Drawing = 'forwards' | 'backwards' | 'mirrored' | 'backwards and mirrored';
export const DRAWINGS: readonly Drawing[] = ['forwards', 'backwards', 'mirrored', 'backwards and mirrored'];

const SWAP: Record<string, string> = { L: 'R', R: 'L', l: 'r', r: 'l', S: 'S' };

const reversed = (w: string): string => [...w].reverse().join('');
export const mirrored = (w: string): string => [...w].map((c) => SWAP[c]).join('');
export const backwards = (w: string): string => mirrored(reversed(w));

/** `w` drawn each of the four ways, in the order of `DRAWINGS`. */
export const drawings = (w: string): [string, string, string, string] => [w, backwards(w), mirrored(w), reversed(w)];

/** The least of a word's four drawings: the same for every copy. */
export function canonical(w: string): string {
  return drawings(w).reduce((a, b) => (b < a ? b : a));
}

/** How `w` is drawn relative to `of`; null if it is not a copy. */
export function drawingOf(w: string, of: string): Drawing | null {
  const k = drawings(of).indexOf(w);
  return k < 0 ? null : DRAWINGS[k];
}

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

// Two polynomial hashes, each below 2^26, so every product stays below 2^53.
const M1 = 67108859, M2 = 67108837, B1 = 911, B2 = 3571;
const CODE: Record<string, number> = { L: 1, l: 2, S: 3, r: 4, R: 5 };

class Hashed {
  private readonly p1: Float64Array;
  private readonly p2: Float64Array;
  constructor(text: string, private readonly pow1: Float64Array, private readonly pow2: Float64Array) {
    const n = text.length;
    this.p1 = new Float64Array(n + 1);
    this.p2 = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) {
      const c = CODE[text[i]];
      this.p1[i + 1] = (this.p1[i] * B1 + c) % M1;
      this.p2[i + 1] = (this.p2[i] * B2 + c) % M2;
    }
  }
  key(i: number, len: number): number {
    const a = (this.p1[i + len] - ((this.p1[i] * this.pow1[len]) % M1) + M1) % M1;
    const b = (this.p2[i + len] - ((this.p2[i] * this.pow2[len]) % M2) + M2) % M2;
    return a * 67108864 + b;
  }
}

/** A word's windows, keyed so that two windows have one key exactly when they are copies. */
export class Windows {
  readonly n: number;
  private readonly size: number;
  private readonly h: readonly Hashed[];
  constructor(readonly word: string, readonly ring: boolean) {
    this.n = word.length;
    const text = ring ? word + word : word;
    this.size = text.length;
    const pow1 = new Float64Array(this.size + 1), pow2 = new Float64Array(this.size + 1);
    pow1[0] = pow2[0] = 1;
    for (let i = 0; i < this.size; i++) {
      pow1[i + 1] = (pow1[i] * B1) % M1;
      pow2[i + 1] = (pow2[i] * B2) % M2;
    }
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

/**
 * `word` cut at the copies of its longest repeated stretch, by the rules at
 * the top of this file: the copies and what lies between them, in order.
 * Null if nothing repeats.
 */
export function cut(word: string, ring: boolean): Segment[] | null {
  const w = new Windows(word, ring);
  const len = w.longest();
  if (len < MIN_LENGTH) return null;
  let cands = w.groups(len).map((g) => w.spread(g, len)).filter((s) => s.length > 1);
  const most = Math.max(...cands.map((s) => s.length));
  cands = cands.filter((s) => s.length === most);
  if (cands.length > 1) {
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
  /** Per canonical word: the word first cut, and its cuts. */
  const cuts = new Map<string, { word: string; segs: Segment[] | null }>();
  const cutOf = (piece: string): Segment[] | null => {
    const key = canonical(piece);
    let c = cuts.get(key);
    if (!c) cuts.set(key, (c = { word: piece, segs: cut(piece, false) }));
    if (!c.segs) return null;
    const d = drawingOf(piece, c.word);
    if (d === 'forwards' || d === 'mirrored') return c.segs;
    return c.segs.map((s) => ({ start: piece.length - s.start - s.length, length: s.length })).reverse();
  };

  const layers: Layer[] = [];
  let segs: Segment[] = cut(word, true) ?? [{ start: 0, length: n }];
  for (;;) {
    layers.push(layerOf(segs));
    let changed = false;
    const next: Segment[] = [];
    for (const s of segs) {
      const inner = cutOf(at(s));
      if (!inner) { next.push(s); continue; }
      changed = true;
      for (const t of inner) next.push({ start: (s.start + t.start) % n, length: t.length });
    }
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
  const by = new Map<number, { length: number; drawn: [number, number, number, number] }>();
  let unmatched = 0;
  for (const p of a.layers[layer].pieces) {
    if (p.cls === null) { unmatched += p.length; continue; }
    let c = by.get(p.cls);
    if (!c) by.set(p.cls, (c = { length: p.length, drawn: [0, 0, 0, 0] }));
    c.drawn[DRAWINGS.indexOf(p.drawing!)]++;
  }
  const classes = [...by].map(([cls, c]) => ({ cls, length: c.length, copies: c.drawn.reduce((x, y) => x + y, 0), drawn: c.drawn }));
  classes.sort((x, y) => y.length - x.length || x.cls - y.cls);
  return { classes, unmatched };
}
