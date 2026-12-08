/**
 * The hexagon lattice in integers.
 *
 * A point is (a, b), standing for a·(1, 0) + b·(1/2, √3/2): the triangular
 * lattice with spacing 1, the side of a hexagon. Hexagon centres are the
 * points with a − b divisible by 3; the other points are hexagon corners.
 * A hexagon's corners are its centre plus `CORNER[k]`, at 60k degrees; its
 * side between corners k and k + 1 faces direction k, and the hexagon across
 * that side is centred `STEP[k]` away.
 *
 * A **motion** turns by 60r degrees about the origin and then shifts. A
 * hexagon is placed by a motion and a **hand**: with hand +1 its edge j
 * faces direction r + j and its edges run anticlockwise; with hand −1 edge
 * j faces r − j and they run clockwise.
 */

export interface Fine { readonly a: number; readonly b: number }
export interface Motion { readonly r: number; readonly a: number; readonly b: number }

export const CORNER: readonly Fine[] = [
  { a: 1, b: 0 }, { a: 0, b: 1 }, { a: -1, b: 1 }, { a: -1, b: 0 }, { a: 0, b: -1 }, { a: 1, b: -1 },
];
export const STEP: readonly Fine[] = [
  { a: 1, b: 1 }, { a: -1, b: 2 }, { a: -2, b: 1 }, { a: -1, b: -1 }, { a: 1, b: -2 }, { a: 2, b: -1 },
];

export const SQRT3_2 = Math.sqrt(3) / 2;
export const mod6 = (k: number): number => ((k % 6) + 6) % 6;
export const fineKey = (p: Fine): string => `${p.a},${p.b}`;
export const add = (p: Fine, q: Fine): Fine => ({ a: p.a + q.a, b: p.b + q.b });
/** Lexicographic order on points: the one order both sides of a shared edge agree on. */
export const cmpFine = (p: Fine, q: Fine): number => (p.a !== q.a ? p.a - q.a : p.b - q.b);
export const fx = (p: Fine): number => p.a + p.b / 2;
export const fy = (p: Fine): number => p.b * SQRT3_2;

export function turn(p: Fine, r: number): Fine {
  let { a, b } = p;
  for (let i = mod6(r); i > 0; i--) [a, b] = [-b, a + b];
  return { a, b };
}

export const IDENTITY: Motion = { r: 0, a: 0, b: 0 };
export const apply = (m: Motion, p: Fine): Fine => add(turn(p, m.r), m);
/** `m` after `n`. */
export function compose(m: Motion, n: Motion): Motion {
  const t = apply(m, n);
  return { r: mod6(m.r + n.r), a: t.a, b: t.b };
}
export function inverse(m: Motion): Motion {
  const t = turn({ a: -m.a, b: -m.b }, -m.r);
  return { r: mod6(-m.r), a: t.a, b: t.b };
}
export const sameMotion = (m: Motion, n: Motion): boolean => m.r === n.r && m.a === n.a && m.b === n.b;

/** The direction edge j of a placed hexagon faces. */
export const facing = (m: Motion, hand: number, j: number): number => mod6(m.r + hand * j);
/** The corner edge j starts at (the hexagon's vertex j) and the one it ends at. */
export function edgeEnds(m: Motion, hand: number, j: number): { start: Fine; end: Fine } {
  const d = facing(m, hand, j);
  const lo = add(m, CORNER[d]), hi = add(m, CORNER[mod6(d + 1)]);
  return hand > 0 ? { start: lo, end: hi } : { start: hi, end: lo };
}
/** The placement of the hexagon across edge j, given the edge of it that is met. */
export function acrossEdge(m: Motion, hand: number, j: number, met: number): Motion {
  const d = facing(m, hand, j);
  return { r: mod6(d + 3 - hand * met), a: m.a + STEP[d].a, b: m.b + STEP[d].b };
}

/**
 * Crossing k of n on the edge from `from` to `to`: (k + 1)/(n + 1) of the way.
 * Worked from the lower end in `cmpFine` order, so the hexagons on both
 * sides of the edge get the same floats.
 */
export function crossingOn(from: Fine, to: Fine, k: number, n: number, out: Float64Array | number[], at: number): void {
  let A = from, B = to, i = k;
  if (cmpFine(A, B) > 0) { A = to; B = from; i = n - 1 - k; }
  const u = (i + 1) / (n + 1);
  out[at] = fx(A) + (fx(B) - fx(A)) * u;
  out[at + 1] = fy(A) + (fy(B) - fy(A)) * u;
}

/**
 * A point in gap g of the n + 1 gaps the n crossings cut the edge into: the
 * q-th of r points spread evenly inside that gap. Same ordering rule as
 * `crossingOn`.
 */
export function inGap(from: Fine, to: Fine, g: number, q: number, r: number, n: number, out: Float64Array | number[], at: number): void {
  let A = from, B = to, gg = g, qq = q;
  if (cmpFine(A, B) > 0) { A = to; B = from; gg = n - g; qq = r - 1 - q; }
  const u = (gg + (qq + 1) / (r + 1)) / (n + 1);
  out[at] = fx(A) + (fx(B) - fx(A)) * u;
  out[at + 1] = fy(A) + (fy(B) - fy(A)) * u;
}

/**
 * A point `num`/`den` of the way along the edge from `from` to `to`, for
 * crossings and corners not spread evenly (`Spacing` of `cluster.ts`).
 * Worked from the lower end in `cmpFine` order, as `crossingOn` is: the
 * hexagon across numbers the edge the other way, `den − num`, and gets the
 * same floats.
 */
export function shareOn(from: Fine, to: Fine, num: number, den: number, out: Float64Array | number[], at: number): void {
  let A = from, B = to, k = num;
  if (cmpFine(A, B) > 0) { A = to; B = from; k = den - num; }
  const u = k / den;
  out[at] = fx(A) + (fx(B) - fx(A)) * u;
  out[at + 1] = fy(A) + (fy(B) - fy(A)) * u;
}

/** The q-th of r points spread evenly between `lo`/`den` and `hi`/`den` of the way along the edge; the same ordering rule. */
export function betweenOn(from: Fine, to: Fine, lo: number, hi: number, q: number, r: number, den: number, out: Float64Array | number[], at: number): void {
  let A = from, B = to, a = lo, b = hi, qq = q;
  if (cmpFine(A, B) > 0) { A = to; B = from; a = den - hi; b = den - lo; qq = r - 1 - q; }
  const u = (a + ((qq + 1) / (r + 1)) * (b - a)) / den;
  out[at] = fx(A) + (fx(B) - fx(A)) * u;
  out[at + 1] = fy(A) + (fy(B) - fy(A)) * u;
}

/** The centre of the hexagon a point lies in. */
export function cellOf(x: number, y: number): Fine {
  const b0 = y / SQRT3_2, a0 = x - b0 / 2;
  let best: Fine = { a: 0, b: 0 }, bd = Infinity;
  const ra = Math.round(a0), rb = Math.round(b0);
  for (let a = ra - 2; a <= ra + 2; a++) for (let b = rb - 2; b <= rb + 2; b++) {
    if (((a - b) % 3 + 3) % 3 !== 0) continue;
    const d = (fx({ a, b }) - x) ** 2 + (fy({ a, b }) - y) ** 2;
    if (d < bd) { bd = d; best = { a, b }; }
  }
  return best;
}

/** The unit normal of a hexagon's side pointing into the hexagon, from the side's ends and the hexagon's centre. */
export function inwardNormal(start: Fine, end: Fine, centre: Fine): { x: number; y: number } {
  const x = fx(centre) - (fx(start) + fx(end)) / 2, y = fy(centre) - (fy(start) + fy(end)) / 2;
  const len = Math.hypot(x, y);
  return { x: x / len, y: y / len };
}
