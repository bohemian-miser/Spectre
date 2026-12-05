/**
 * The minimal polynomial of a vector under a sparse non-negative integer
 * matrix, exactly.
 *
 * With v_k = M^k v, the least d with v_d in the span of v_0 .. v_(d-1) is
 * found modulo a prime (independence mod p implies independence over Q, so d
 * is never too small); then v_d = sum c_i v_i is solved over Q from d
 * coordinates and checked on every coordinate in exact integers. The monic
 * x^d - sum c_i x^i then annihilates every sequence l . M^k v.
 */

export type Sparse = readonly (readonly (readonly [number, number])[] | null)[]; // row = symbol, entries [child, count]

/** One step: w = M v, where image[i] lists what symbol i becomes. */
export function apply(image: Sparse, v: readonly bigint[]): bigint[] {
  const w = new Array<bigint>(v.length).fill(0n);
  for (let i = 0; i < v.length; i++) {
    if (!v[i]) continue;
    for (const [j, c] of image[i] ?? []) w[j] += v[i] * BigInt(c);
  }
  return w;
}

const P = 2147483629n;
const modp = (x: bigint): bigint => ((x % P) + P) % P;
function inv(a: bigint): bigint {
  let [t, nt, r, nr] = [0n, 1n, P, modp(a)];
  while (nr) {
    const q = r / nr;
    [t, nt] = [nt, t - q * nt];
    [r, nr] = [nr, r - q * nr];
  }
  return modp(t);
}

/** Rational numbers as [num, den], den > 0. */
type Q = [bigint, bigint];
const gcd = (a: bigint, b: bigint): bigint => { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) [a, b] = [b, a % b]; return a; };
const norm = ([n, d]: Q): Q => { if (d < 0n) { n = -n; d = -d; } const g = gcd(n, d) || 1n; return [n / g, d / g]; };
const sub = (a: Q, b: Q): Q => norm([a[0] * b[1] - b[0] * a[1], a[1] * b[1]]);
const mul = (a: Q, b: Q): Q => norm([a[0] * b[0], a[1] * b[1]]);
const div = (a: Q, b: Q): Q => norm([a[0] * b[1], a[1] * b[0]]);

export interface MinPoly {
  /** coefficients of x^0 .. x^d, monic, as reduced fractions "n/d" or integers */
  readonly coefficients: string[];
  readonly degree: number;
  readonly integral: boolean;
  /** exact check of M^d v = sum c_i M^i v on every coordinate */
  readonly verified: boolean;
}

export function minimalPolynomial(image: Sparse, v0: readonly bigint[], maxDegree = 200): MinPoly {
  const vs: bigint[][] = [v0.slice()];
  // echelon basis mod p: rows with pivot column
  const basis: { row: bigint[]; pivot: number }[] = [];
  const reduce = (x: bigint[]): bigint[] => {
    const r = x.map(modp);
    for (const b of basis) {
      const c = r[b.pivot];
      if (c) for (let k = 0; k < r.length; k++) if (b.row[k]) r[k] = modp(r[k] - c * b.row[k]);
    }
    return r;
  };
  let d = 0;
  for (;;) {
    const r = reduce(vs[d]);
    const piv = r.findIndex((x) => x !== 0n);
    if (piv < 0) break;
    const s = inv(r[piv]);
    const row = r.map((x) => modp(x * s));
    for (const b of basis) {
      const c = b.row[piv];
      if (c) for (let k = 0; k < row.length; k++) if (row[k]) b.row[k] = modp(b.row[k] - c * row[k]);
    }
    basis.push({ row, pivot: piv });
    d++;
    if (d > maxDegree) throw new Error('degree above the cap');
    vs.push(apply(image, vs[d - 1]));
  }
  // exact solve: choose d coordinates where v_0..v_(d-1) are independent (the pivots)
  const cols = basis.map((b) => b.pivot);
  const A: Q[][] = cols.map((c) => [...Array.from({ length: d }, (_, i) => [vs[i][c], 1n] as Q), [vs[d][c], 1n] as Q]);
  for (let i = 0; i < d; i++) {
    let p = i;
    while (A[p][i][0] === 0n) p++;
    [A[i], A[p]] = [A[p], A[i]];
    for (let r = 0; r < d; r++) {
      if (r === i || A[r][i][0] === 0n) continue;
      const f = div(A[r][i], A[i][i]);
      for (let k = i; k <= d; k++) A[r][k] = sub(A[r][k], mul(f, A[i][k]));
    }
  }
  const c: Q[] = Array.from({ length: d }, (_, i) => div(A[i][d], A[i][i]));
  // verify on every coordinate: den * v_d = sum (den * c_i) v_i
  let L = 1n;
  for (const x of c) L = (L * x[1]) / gcd(L, x[1]);
  const ci = c.map((x) => (x[0] * L) / x[1]);
  let verified = true;
  for (let k = 0; k < v0.length && verified; k++) {
    let s = 0n;
    for (let i = 0; i < d; i++) s += ci[i] * vs[i][k];
    if (s !== L * vs[d][k]) verified = false;
  }
  const coefficients = [...c.map((x) => { const y = norm([-x[0], x[1]]); return y[1] === 1n ? `${y[0]}` : `${y[0]}/${y[1]}`; }), '1'];
  return { coefficients, degree: d, integral: c.every((x) => x[1] === 1n), verified };
}

/** The lengths l . M^k v for k = 0 .. K. */
export function lengths(image: Sparse, chords: readonly number[], v0: readonly bigint[], K: number): bigint[] {
  const out: bigint[] = [];
  let v = v0.slice();
  for (let k = 0; k <= K; k++) {
    out.push(v.reduce((a, x, i) => a + x * BigInt(chords[i]), 0n));
    if (k < K) v = apply(image, v);
  }
  return out;
}
