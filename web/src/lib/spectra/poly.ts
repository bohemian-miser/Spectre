/**
 * Integer polynomials, exact (BigInt): characteristic polynomials of integer
 * matrices and factors over the integers.
 *
 * A polynomial is its coefficients from the highest degree down:
 * [1n, -8n, 1n] is x² − 8x + 1.
 */

export type Poly = readonly bigint[];

export const X: Poly = [1n, 0n];
export const ONE: Poly = [1n];

export function trim(p: Poly): bigint[] {
  let i = 0;
  while (i < p.length - 1 && p[i] === 0n) i++;
  return p.slice(i);
}

export const degree = (p: Poly): number => trim(p).length - 1;

export function polyMul(a: Poly, b: Poly): bigint[] {
  const out = new Array<bigint>(a.length + b.length - 1).fill(0n);
  a.forEach((x, i) => b.forEach((y, j) => { out[i + j] += x * y; }));
  return trim(out);
}

export function polyEq(a: Poly, b: Poly): boolean {
  const x = trim(a), y = trim(b);
  return x.length === y.length && x.every((c, i) => c === y[i]);
}

/** p / q when q divides p over the integers (q monic or dividing every step), else null. */
export function polyDiv(p: Poly, q: Poly): bigint[] | null {
  const r = trim(p), d = trim(q);
  if (d.length > r.length) return r.length === 1 && r[0] === 0n ? [0n] : null;
  const out: bigint[] = [];
  for (let i = 0; i + d.length <= r.length; i++) {
    if (r[i] % d[0] !== 0n) return null;
    const f = r[i] / d[0];
    out.push(f);
    for (let j = 0; j < d.length; j++) r[i + j] -= f * d[j];
  }
  return r.every((c) => c === 0n) ? out : null;
}

export const polyProduct = (ps: readonly Poly[]): bigint[] => ps.reduce<bigint[]>((a, p) => polyMul(a, p), [...ONE]);

/** p(M) for a square integer matrix M (Horner). */
export function polyAtMatrix(p: Poly, M: readonly (readonly bigint[])[]): bigint[][] {
  const n = M.length;
  let acc: bigint[][] = M.map((r) => r.map(() => 0n));
  for (const c of p) {
    acc = matMul(acc, M);
    for (let i = 0; i < n; i++) acc[i][i] += c;
  }
  return acc;
}

export function matMul(a: readonly (readonly bigint[])[], b: readonly (readonly bigint[])[]): bigint[][] {
  return a.map((row) => b[0].map((_, j) => row.reduce((s, x, k) => s + x * b[k][j], 0n)));
}

/** det(xI − M), by Faddeev–LeVerrier; every division is exact. */
export function charPoly(M: readonly (readonly bigint[])[]): bigint[] {
  const n = M.length;
  const c: bigint[] = [1n];
  let A: bigint[][] = M.map((r) => r.map(() => 0n));
  for (let k = 1; k <= n; k++) {
    A = A.map((r, i) => r.map((x, j) => x + (i === j ? c[k - 1] : 0n)));
    A = matMul(M, A);
    let tr = 0n;
    for (let i = 0; i < n; i++) tr += A[i][i];
    c.push(-tr / BigInt(k));
  }
  return c;
}

const abs = (x: bigint): bigint => (x < 0n ? -x : x);

function divisors(n: bigint): bigint[] {
  n = abs(n);
  const out: bigint[] = [];
  for (let d = 1n; d * d <= n; d++) if (n % d === 0n) { out.push(d); if (d * d !== n) out.push(n / d); }
  return out.flatMap((d) => [d, -d]);
}

/** One irreducible factor and how many times it divides. */
export interface Factor {
  readonly poly: Poly;
  readonly power: number;
}

/** Largest search for cubic factors: candidates tried, at most. */
const CUBIC_BUDGET = 2_000_000;

/**
 * Factor a monic integer polynomial into irreducibles over the integers.
 *
 * Linear factors come from the rational roots (divisors of the constant).
 * Quadratic factors x² + bx + c: c divides the constant and |b| ≤ 2R, R the
 * Cauchy bound 1 + max |aᵢ| on the roots, so the search is complete. Cubic
 * factors are searched the same way (|b| ≤ 3R, |c| ≤ 3R²) when what is left
 * has degree 6 or more and the search is small enough. A factor of degree up
 * to 3, or up to 5 with no quadratic factor, or up to 7 with no quadratic
 * or cubic factor, is then irreducible; `unresolved` is the part, if any,
 * whose factors were not searched.
 */
export function factor(p: Poly): { factors: Factor[]; unresolved: Poly | null } {
  let r = trim(p);
  if (r[0] !== 1n) throw new Error('factor: polynomial not monic');
  const found: Poly[] = [];
  const pull = (q: Poly): boolean => {
    const d = polyDiv(r, q);
    if (!d) return false;
    found.push(q);
    r = d;
    return true;
  };
  // x
  while (r.length > 1 && r[r.length - 1] === 0n) { found.push(X); r = r.slice(0, -1); }
  // linear
  for (const root of r.length > 1 ? divisors(r[r.length - 1]) : []) while (r.length > 1 && pull([1n, -root])) { /* repeat */ }
  // quadratic
  const quad = () => {
    if (r.length - 1 < 4) return;
    const R = 1n + r.slice(1).reduce((m, c) => (abs(c) > m ? abs(c) : m), 0n);
    for (const c of divisors(r[r.length - 1])) for (let b = -2n * R; b <= 2n * R; b++) while (r.length - 1 >= 4 && pull([1n, b, c])) { /* repeat */ }
  };
  quad();
  let unresolved: Poly | null = null;
  if (r.length - 1 >= 6) {
    const R = 1n + r.slice(1).reduce((m, c) => (abs(c) > m ? abs(c) : m), 0n);
    const ds = divisors(r[r.length - 1]);
    const tries = Number(6n * R + 1n) * Number(6n * R * R + 1n) * ds.length;
    if (tries <= CUBIC_BUDGET) {
      for (const d of ds) for (let b = -3n * R; b <= 3n * R; b++) for (let c = -3n * R * R; c <= 3n * R * R; c++) while (r.length - 1 >= 6 && pull([1n, b, c, d])) { /* repeat */ }
      if (r.length - 1 >= 8) { unresolved = r; r = [1n]; }
    } else { unresolved = r; r = [1n]; }
  }
  if (r.length > 1) {
    // degree 2 or 3 with no rational root, 4 or 5 with no quadratic factor, 6 or 7 with neither: irreducible
    found.push(r);
  }
  const factors: Factor[] = [];
  for (const q of found) {
    const hit = factors.findIndex((f) => polyEq(f.poly, q));
    if (hit >= 0) factors[hit] = { poly: factors[hit].poly, power: factors[hit].power + 1 };
    else factors.push({ poly: q, power: 1 });
  }
  factors.sort((a, b) => a.poly.length - b.poly.length || cmpPoly(a.poly, b.poly));
  return { factors, unresolved };
}

function cmpPoly(a: Poly, b: Poly): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  return 0;
}

const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const sup = (n: number): string => String(n).replace(/\d/g, (c) => SUP[Number(c)]);

/** x³ − 3x² − 15x − 1 */
export function formatPoly(p: Poly, v = 'x'): string {
  const c = trim(p), n = c.length - 1;
  const parts: string[] = [];
  c.forEach((a, i) => {
    if (a === 0n) return;
    const e = n - i;
    const mag = abs(a);
    const coef = mag === 1n && e > 0 ? '' : String(mag);
    const term = `${coef}${e === 0 ? '' : e === 1 ? v : v + sup(e)}`;
    parts.push(parts.length === 0 ? (a < 0n ? `−${term}` : term) : `${a < 0n ? '−' : '+'} ${term}`);
  });
  return parts.length ? parts.join(' ') : '0';
}

/** (x − 1)(x² − 62x + 1)², factors in the given order. */
export function formatFactors(fs: readonly Factor[], v = 'x'): string {
  if (!fs.length) return '1';
  return fs.map((f) => {
    const s = formatPoly(f.poly, v);
    const wrapped = f.poly.length === 2 && f.poly[1] === 0n ? s : `(${s})`;
    return f.power > 1 ? `${wrapped}${sup(f.power)}` : wrapped;
  }).join('');
}

/**
 * The shortest divisor q of `p` (from its factors) such that the sequence
 * `a` satisfies the recurrence of q. `a` must satisfy p's recurrence and
 * hold at least 2·deg p terms; then q(S)a vanishing on its first deg p terms
 * means it vanishes everywhere.
 */
export function minimalDivisor(fs: readonly Factor[], a: readonly bigint[]): Poly {
  const k = fs.reduce((s, f) => s + (f.poly.length - 1) * f.power, 0);
  if (a.length < 2 * k) throw new Error('minimalDivisor: sequence too short');
  // every divisor, by exponents
  const choices: Poly[] = [[1n]];
  for (const f of fs) {
    const next: Poly[] = [];
    for (const c of choices) {
      let q: Poly = c;
      for (let e = 0; e <= f.power; e++) { next.push(q); q = polyMul(q, f.poly); }
    }
    choices.splice(0, choices.length, ...next);
  }
  choices.sort((x, y) => x.length - y.length);
  for (const q of choices) {
    const d = q.length - 1;
    let ok = true;
    for (let j = 0; j < k && ok; j++) {
      // q(S)a at j: Σ q[i] a(j + d − i)
      let s = 0n;
      for (let i = 0; i <= d; i++) s += q[i] * a[j + d - i];
      if (s !== 0n) ok = false;
    }
    if (ok) return q;
  }
  throw new Error('minimalDivisor: the sequence does not satisfy the polynomial');
}
