/**
 * Turn words: the four ways a word is drawn, the one spelling of a ring, the
 * path a word walks, and hashes that compare stretches in constant time.
 *
 * A word and a copy of it may differ by the way they are drawn: forwards,
 * backwards (letters reversed, left and right swapped), mirrored (left and
 * right swapped) or both (letters reversed).
 */

export type Drawing = 'forwards' | 'backwards' | 'mirrored' | 'backwards and mirrored';
export const DRAWINGS: readonly Drawing[] = ['forwards', 'backwards', 'mirrored', 'backwards and mirrored'];

const SWAP: Record<string, string> = { L: 'R', R: 'L', l: 'r', r: 'l', S: 'S' };

export const reversed = (w: string): string => [...w].reverse().join('');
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

/** Where the least rotation of `w` starts (Booth, 1980). */
export function leastRotation(w: string): number {
  const n = w.length;
  const f = new Int32Array(2 * n).fill(-1);
  let k = 0;
  for (let j = 1; j < 2 * n; j++) {
    const c = w.charCodeAt(j % n);
    let i = f[j - k - 1];
    while (i !== -1 && c !== w.charCodeAt((k + i + 1) % n)) {
      if (c < w.charCodeAt((k + i + 1) % n)) k = j - i - 1;
      i = f[i];
    }
    if (i === -1 && c !== w.charCodeAt((k + i + 1) % n)) {
      if (c < w.charCodeAt((k + i + 1) % n)) k = j;
      f[j - k] = -1;
    } else f[j - k] = i + 1;
  }
  return k % n;
}

const turned = (w: string, by: number): string => w.slice(by) + w.slice(0, by);

/**
 * The ring's one spelling, the least rotation of the least of its four
 * drawings, and how to reach it: `word` drawn as `DRAWINGS[drawing]`, then
 * read from letter `start` of that.
 */
export function ringSpelling(word: string): { form: string; drawing: number; start: number } {
  let best: { form: string; drawing: number; start: number } | null = null;
  drawings(word).forEach((w, drawing) => {
    const start = leastRotation(w);
    const form = turned(w, start);
    if (!best || form < best.form) best = { form, drawing, start };
  });
  return best!;
}

export const ringForm = (word: string): string => ringSpelling(word).form;

/** The least period of `word` read as a line: the least p with word[i] = word[i + p] throughout. */
export function linePeriod(word: string): number {
  const n = word.length;
  const fail = new Int32Array(n + 1);
  for (let i = 1, k = 0; i < n; i++) {
    while (k && word[i] !== word[k]) k = fail[k];
    if (word[i] === word[k]) k++;
    fail[i + 1] = k;
  }
  return n - fail[n];
}

/** The largest k with `word` = unit*k. */
export function repeatOf(word: string): number {
  const n = word.length, period = linePeriod(word);
  return n > 0 && n % period === 0 ? n / period : 1;
}

const TURN: Record<string, number> = { L: 2, l: 1, S: 0, r: -1, R: -2 };
const STEP = [0, 1, 2, 3, 4, 5].map((h) => [Math.cos((h * Math.PI) / 3), Math.sin((h * Math.PI) / 3)] as const);

/**
 * The tile centres a word walks, up to where it starts and which way it
 * faces: one hexagon a step, the heading turned by each letter in sixths of
 * a turn. `x[i]`, `y[i]` is tile i.
 */
export function pathOf(word: string): { x: Float64Array; y: Float64Array } {
  const n = word.length;
  const x = new Float64Array(n), y = new Float64Array(n);
  let h = 0;
  for (let i = 0; i + 1 < n; i++) {
    h = (((h + TURN[word[i]]) % 6) + 6) % 6;
    x[i + 1] = x[i] + STEP[h][0];
    y[i + 1] = y[i] + STEP[h][1];
  }
  return { x, y };
}

// Two polynomial hashes, each below 2^26, so every product stays below 2^53.
const M1 = 67108859, M2 = 67108837, B1 = 911, B2 = 3571;
const CODE: Record<string, number> = { L: 1, l: 2, S: 3, r: 4, R: 5 };

/** The powers of the two bases up to `size`, shared by the hashes of texts that are compared. */
export function powers(size: number): [Float64Array, Float64Array] {
  const pow1 = new Float64Array(size + 1), pow2 = new Float64Array(size + 1);
  pow1[0] = pow2[0] = 1;
  for (let i = 0; i < size; i++) {
    pow1[i + 1] = (pow1[i] * B1) % M1;
    pow2[i + 1] = (pow2[i] * B2) % M2;
  }
  return [pow1, pow2];
}

/** A text whose stretches have keys: two stretches of texts hashed with the same powers have one key when they are equal. */
export class Hashed {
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
