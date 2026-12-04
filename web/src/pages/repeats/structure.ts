/**
 * Which cuts of a turn word its structure fixes, and which could be made
 * elsewhere.
 *
 * Run. A stretch of the word, as long as it can be made, in which every
 * letter equals the one `period` letters before it, at least two periods
 * long (a maximal repetition: Kolpakov and Kucherov, 1999). A mirrored run
 * has every letter the mirror image of the one `period` before it instead,
 * so its periods are alternately a word and its mirror image: L R L R is
 * a mirrored run of period 1. A run of period p can be cut into periods
 * from any of p letters, so a cut inside it is one choice of p. Copies
 * drawn backwards do not make runs: a word next to its backwards copy
 * meets it at one point, which the cut cannot leave.
 *
 * Slices. A ring that is one word k times over (k-fold turning symmetry of
 * the circuit) is cut into its k slices. So is a ring that is one word k - 1
 * times and then a word of the same length that differs from it in at most
 * one letter in `NEAR`. Every start gives slices; the one kept puts the cuts
 * furthest from the middle of the circuit (the corners of a triangle), and of
 * starts equally far, one whose slice reads the same reversed (a mirror axis
 * at each cut).
 *
 * Slack. In a layer, moving a cut moves others with it: the pieces on its
 * two sides gain and lose letters, so every copy of them must, at the end
 * that corresponds. The cuts that must move together are a set, and the set
 * slides by t when every piece with a copy keeps its length (what it gains
 * at one end it loses at the other), its copies gain the same letters, and
 * no piece is left empty. A cut's slack is how far its set slides each way.
 * A set does not slide when it holds a cut made in a layer above, or a piece
 * next to its own backwards copy (which would have to move both ways), or
 * one end only of a piece. So the cuts that slide are those of copies in a
 * row, drawn the same way round, with letters to spare beyond the row: a run
 * that the row does not fill.
 */
import { Hashed, mirrored, pathOf, powers, repeatOf, reversed, type Drawing } from './word';

/** The greatest length from `known` (which holds) to `most` that `holds`, when every shorter length holds too. */
function reach(known: number, most: number, holds: (len: number) => boolean): number {
  let lo = known, step = 1;
  // most stretches end soon: doubling steps first, then halving
  while (lo + step <= most && holds(lo + step)) { lo += step; step *= 2; }
  let hi = Math.min(most, lo + step - 1);
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (holds(mid)) lo = mid; else hi = mid - 1; }
  return lo;
}

export interface Run {
  readonly start: number;
  readonly length: number;
  readonly period: number;
  /** Each period is the mirror image of the one before. */
  readonly mirrored: boolean;
}

/** The letters a run repeats: one period, or two of a mirrored run. */
export const unitOf = (r: Run): number => (r.mirrored ? 2 * r.period : r.period);

/**
 * The runs of a word, by start. On a ring a run may pass the end of the
 * word; a period the whole ring has is not a run (`slicesOf` reports it).
 */
export function runsOf(word: string, ring: boolean): Run[] {
  const n = word.length;
  if (n < 2) return [];
  // a run of a ring is shorter than a turn and a half of it
  const text = ring ? word.repeat(4) : word;
  const size = text.length, from = ring ? n : 0;
  const [pow1, pow2] = powers(size);
  const plain = new Hashed(text, pow1, pow2), swapped = new Hashed(mirrored(text), pow1, pow2);
  const found = new Map<number, Run>();
  const longest = Math.floor(n / 2);
  for (const mirror of [false, true]) {
    const other = mirror ? swapped : plain;
    const same = (i: number, j: number, len: number): boolean => plain.key(i, len) === other.key(j, len);
    for (let p = 1; p <= longest; p++) {
      for (let i = 0; i + p < size; i += p) {
        if (!same(i, i + p, 1)) continue;
        // how far the stretch at i and the one a period on agree, forwards and back
        const fwd = reach(1, size - i - p, (len) => same(i, i + p, len));
        const back = reach(0, i, (len) => same(i - len, i + p - len, len));
        if (fwd + back < p) continue;
        const start = i - back, end = i + p + fwd;
        if (start >= from && start < from + n) {
          const key = (start - from) * (size + 1) + (end - start);
          const was = found.get(key);
          // one stretch found twice: the lesser period, and a mirrored period of half a plain one
          if (!was || (mirror ? p * 2 <= was.period : p < was.period)) found.set(key, { start: start - from, length: end - start, period: p, mirrored: mirror });
        }
        // the next run of this period starts within a period of this one's end
        while (i + p < end - p + 1) i += p;
      }
    }
  }
  return [...found.values()].sort((a, b) => a.start - b.start || b.length - a.length);
}

/** The runs long enough to draw: three of their units or more. */
export function longRuns(word: string, ring: boolean): Run[] {
  return runsOf(word, ring).filter((r) => r.length >= 3 * unitOf(r) && r.length >= 2 * MIN_SLICE);
}

/** A slice may differ from the others in one letter in this many. */
export const NEAR = 8;
/** A ring is not sliced into pieces shorter than this. */
const MIN_SLICE = 3;

export interface Slices {
  /** How many slices, and the letters of each. */
  readonly count: number;
  readonly length: number;
  /** The first letter of the first slice. */
  readonly start: number;
  /** The slice that differs from the rest, and in how many letters; null when all are copies. */
  readonly odd: number | null;
  readonly differs: number;
}

/** The slices of a ring (the rule at the top of this file); null when it has none. */
export function slicesOf(word: string): Slices | null {
  const n = word.length;
  let count = repeatOf(word);
  // per slice length: the starts that put every difference in the last slice, as a first start and how many
  let first = 0, starts = n / count, differs = 0;
  if (count < 2) {
    count = 0;
    for (let k = Math.floor(n / MIN_SLICE); k >= 3 && !count; k--) {
      if (n % k) continue;
      const p = n / k;
      // the letters that differ from the one a slice on, and the longest stretch round the ring without one
      const off: number[] = [];
      for (let i = 0; i < n; i++) if (word[i] !== word[(i + p) % n]) off.push(i);
      if (off.length / 2 > p / NEAR) continue;
      let clear = -1, at = 0;
      off.forEach((i, j) => {
        const gap = (off[(j + 1) % off.length] - i - 1 + n) % n;
        if (gap > clear) { clear = gap; at = (i + 1) % n; }
      });
      if (clear < (k - 2) * p) continue;
      count = k;
      first = at;
      starts = clear - (k - 2) * p + 1;
      differs = off.length / 2;
    }
    if (!count) return null;
  }
  const p = n / count;
  const two = word + word;
  const [pow1, pow2] = powers(2 * n);
  const plain = new Hashed(two, pow1, pow2), back = new Hashed(reversed(two), pow1, pow2);
  const axial = (s: number): boolean => plain.key(s, p) === back.key(2 * n - s - p, p);
  const cands = Array.from({ length: Math.min(starts, n) }, (_, i) => (first + i) % n);
  // a cut lies between two tiles: its distance from the middle of the circuit
  const { x, y } = pathOf(word);
  let cx = 0, cy = 0;
  for (let i = 0; i < n; i++) { cx += x[i] / n; cy += y[i] / n; }
  const far = (b: number): number => {
    const a = (b + n - 1) % n, c = b % n;
    return ((x[a] + x[c]) / 2 - cx) ** 2 + ((y[a] + y[c]) / 2 - cy) ** 2;
  };
  let start = cands[0], best = -1;
  for (const s of cands) {
    let d = 0;
    for (let j = 0; j < count; j++) d += far(s + j * p);
    if (d > best + 1e-6 || (d > best - 1e-6 && axial(s) && !axial(start))) { best = Math.max(d, best); start = s; }
  }
  return { count, length: p, start, odd: differs ? count - 1 : null, differs };
}

/** The slice that differs: where it is, and the letters of the word that are not the first slice's at their place in it. */
export interface Odd {
  readonly start: number;
  readonly length: number;
  /** The letters to go back from one of its letters to the same place in the first slice. */
  readonly back: number;
  /** As indices into the word, ascending round the ring from `start`. */
  readonly off: readonly number[];
}

export function oddOf(word: string, s: Slices | null): Odd | null {
  if (!s || s.odd === null) return null;
  const n = word.length, start = (s.start + s.odd * s.length) % n, back = s.odd * s.length;
  const off: number[] = [];
  for (let i = 0; i < s.length; i++) if (word[(start + i) % n] !== word[(s.start + i) % n]) off.push((start + i) % n);
  return { start, length: s.length, back, off };
}

/**
 * Per piece of a row round the ring: the piece that stands where it does in
 * the first slice, when the piece is in the slice that differs, holds a
 * letter that differs and the other has its length; else -1.
 */
export function standsFor(pieces: readonly { readonly start: number; readonly length: number }[], odd: Odd | null, n: number): Int32Array {
  const out = new Int32Array(pieces.length).fill(-1);
  if (!odd) return out;
  const at = new Map(pieces.map((p, i) => [p.start, i]));
  const from = (i: number): number => (i - odd.start + n) % n;
  pieces.forEach((p, i) => {
    const a = from(p.start);
    if (a + p.length > odd.length || !odd.off.some((t) => from(t) >= a && from(t) < a + p.length)) return;
    const j = at.get((p.start - odd.back + n) % n);
    if (j !== undefined && pieces[j].length === p.length) out[i] = j;
  });
  return out;
}

/** A piece of a layer, as `slackOf` reads it. */
export interface SlackPiece {
  readonly start: number;
  readonly length: number;
  readonly cls: number | null;
  readonly drawing: Drawing | null;
}

export type CutKind =
  /** Its set slides: the cut could be up to `left` letters earlier or `right` later. */
  | 'slides'
  /** Between two copies of a piece drawn the same way round, held where it is by the layer above. */
  | 'row'
  /** Between a piece and its own backwards copy. */
  | 'axis'
  /** Where a repeat ends: a letter either way and a copy is lost. */
  | 'end';
export const CUT_KINDS: readonly CutKind[] = ['end', 'axis', 'row', 'slides'];

export interface Cut {
  readonly kind: CutKind;
  readonly left: number;
  readonly right: number;
  /** The layer the cut is first made in. */
  readonly layer: number;
}

/**
 * Per layer, per piece: the cut at the piece's start (the rule at the top of
 * this file). Each layer cuts the pieces of the one before, so a cut keeps
 * what it was given in the layer that made it.
 */
export function slackOf(word: string, layers: readonly (readonly SlackPiece[])[]): Cut[][] {
  const n = word.length;
  const SWAPPED: Record<string, string> = { L: 'R', R: 'L', l: 'r', r: 'l', S: 'S' };
  const letter = (i: number, swap: boolean): string => { const c = word[((i % n) + n) % n]; return swap ? SWAPPED[c] : c; };
  const made = new Map<number, Cut>();
  return layers.map((pieces, layer) => {
    const m = pieces.length;
    if (m < 2) return pieces.map((): Cut => ({ kind: 'end', left: 0, right: 0, layer }));
    // nodes: the m cuts, then two ends per class, then one that does not move
    const classes = [...new Set(pieces.map((p) => p.cls).filter((c): c is number => c !== null))];
    const endOf = new Map(classes.map((c, i) => [c, m + 2 * i]));
    const still = m + 2 * classes.length;
    const parent = Int32Array.from({ length: still + 1 }, (_, i) => i);
    const sign = new Int8Array(still + 1).fill(1);
    const stuck = new Uint8Array(still + 1);
    const find = (a: number): number => {
      const path: number[] = [];
      while (parent[a] !== a) { path.push(a); a = parent[a]; }
      // from the node nearest the root down, so each sign is taken against the root
      for (let k = path.length - 2; k >= 0; k--) { sign[path[k]] *= sign[path[k + 1]]; parent[path[k]] = a; }
      return a;
    };
    /** x[a] = s * x[b]. */
    const join = (a: number, b: number, s: number): void => {
      const ra = find(a), rb = find(b);
      if (ra === rb) { if (sign[a] * sign[b] !== s) stuck[ra] = 1; return; }
      parent[ra] = rb;
      sign[ra] = sign[a] * sign[b] * s;
      stuck[rb] |= stuck[ra];
    };
    const turned = (p: SlackPiece): boolean => p.drawing === 'backwards' || p.drawing === 'backwards and mirrored';
    pieces.forEach((p, i) => {
      if (made.has(p.start)) join(i, still, 1);
      if (p.cls === null) return;
      const head = endOf.get(p.cls)!, tail = head + 1, left = i, right = (i + 1) % m;
      // a cut moved later is positive; an end is positive when its piece grows there
      if (turned(p)) { join(right, head, 1); join(left, tail, -1); } else { join(left, head, -1); join(right, tail, 1); }
    });
    stuck[find(still)] = 1;
    // a piece keeps its length: its two ends are in one set, one growing as the other shrinks
    for (const node of endOf.values()) {
      const head = find(node), tail = find(node + 1);
      if (head !== tail || sign[node] === sign[node + 1]) stuck[head] = stuck[tail] = 1;
    }
    // per class end: how many letters every copy could gain there and still be copies
    const gain = (cls: number, atHead: boolean): number => {
      const copies = pieces.filter((p) => p.cls === cls);
      for (let j = 0; j < n; j++) {
        let seen: string | null = null;
        for (const p of copies) {
          const before = turned(p) !== atHead;
          const c = letter(before ? p.start - 1 - j : p.start + p.length + j, p.drawing === 'mirrored' || p.drawing === 'backwards');
          if (seen === null) seen = c; else if (c !== seen) return j;
        }
      }
      return n;
    };
    // per set: how far it slides with its positive members going later, and earlier
    const later = new Map<number, number>(), earlier = new Map<number, number>();
    const cap = (root: number, s: number, by: number): void => {
      const to = s > 0 ? later : earlier;
      to.set(root, Math.min(to.get(root) ?? n, by));
    };
    const held = new Set<number>();
    classes.forEach((cls) => {
      for (const atHead of [true, false]) {
        const node = endOf.get(cls)! + (atHead ? 0 : 1), root = find(node);
        if (stuck[root]) continue;
        held.add(root);
        cap(root, sign[node], gain(cls, atHead));
      }
    });
    pieces.forEach((p, i) => {
      const l = i, r = (i + 1) % m;
      for (const root of new Set([find(l), find(r)])) {
        if (stuck[root]) continue;
        // the piece's length changes by c for each letter the set slides
        const c = (find(r) === root ? sign[r] : 0) - (find(l) === root ? sign[l] : 0);
        if (c) cap(root, -c, Math.floor((p.length - 1) / Math.abs(c)));
      }
    });
    return pieces.map((p, i): Cut => {
      const was = made.get(p.start);
      if (was) return was;
      const root = find(i), prev = pieces[(i + m - 1) % m];
      let cut: Cut;
      const free = !stuck[root] && held.has(root);
      const right = free ? (sign[i] > 0 ? later : earlier).get(root) ?? 0 : 0;
      const left = free ? (sign[i] > 0 ? earlier : later).get(root) ?? 0 : 0;
      if (left + right > 0) cut = { kind: 'slides', left, right, layer };
      else cut = { kind: p.cls === null || p.cls !== prev.cls ? 'end' : turned(p) === turned(prev) ? 'row' : 'axis', left: 0, right: 0, layer };
      made.set(p.start, cut);
      return cut;
    });
  });
}
