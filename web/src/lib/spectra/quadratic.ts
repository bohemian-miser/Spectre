/**
 * Numbers a + b√d with a, b rational (BigInt numerators and denominators),
 * exact: enough linear algebra to solve for an eigenvector of an integer
 * matrix whose eigenvalue lies in Q(√d).
 */

export interface Rat { readonly n: bigint; readonly d: bigint }
export interface Quad { readonly a: Rat; readonly b: Rat }

const gcd = (a: bigint, b: bigint): bigint => { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) [a, b] = [b, a % b]; return a; };

export function rat(n: bigint, d = 1n): Rat {
  if (d === 0n) throw new Error('rat: zero denominator');
  if (d < 0n) { n = -n; d = -d; }
  const g = gcd(n, d) || 1n;
  return { n: n / g, d: d / g };
}

const radd = (x: Rat, y: Rat): Rat => rat(x.n * y.d + y.n * x.d, x.d * y.d);
const rmul = (x: Rat, y: Rat): Rat => rat(x.n * y.n, x.d * y.d);
const rneg = (x: Rat): Rat => ({ n: -x.n, d: x.d });
const R0 = rat(0n);

export const ratToNumber = (x: Rat): number => Number(x.n) / Number(x.d);
export const ratString = (x: Rat): string => `${x.n < 0n ? "−" : ""}${x.n < 0n ? -x.n : x.n}${x.d === 1n ? "" : `/${x.d}`}`;

/** Arithmetic in Q(√d). */
export class Field {
  constructor(readonly d: bigint) {}
  of(a: bigint | Rat, b: bigint | Rat = 0n): Quad {
    return { a: typeof a === 'bigint' ? rat(a) : a, b: typeof b === 'bigint' ? rat(b) : b };
  }
  readonly zero: Quad = { a: R0, b: R0 };
  readonly one: Quad = { a: rat(1n), b: R0 };
  add = (x: Quad, y: Quad): Quad => ({ a: radd(x.a, y.a), b: radd(x.b, y.b) });
  sub = (x: Quad, y: Quad): Quad => ({ a: radd(x.a, rneg(y.a)), b: radd(x.b, rneg(y.b)) });
  mul = (x: Quad, y: Quad): Quad => ({ a: radd(rmul(x.a, y.a), rmul(rmul(x.b, y.b), rat(this.d))), b: radd(rmul(x.a, y.b), rmul(x.b, y.a)) });
  isZero = (x: Quad): boolean => x.a.n === 0n && x.b.n === 0n;
  eq = (x: Quad, y: Quad): boolean => this.isZero(this.sub(x, y));
  inv = (x: Quad): Quad => {
    // (a − b√d) / (a² − d b²)
    const norm = radd(rmul(x.a, x.a), rneg(rmul(rmul(x.b, x.b), rat(this.d))));
    if (norm.n === 0n) throw new Error('Field.inv: zero');
    const k = rat(norm.d, norm.n);
    return { a: rmul(x.a, k), b: rmul(rneg(x.b), k) };
  };
  div = (x: Quad, y: Quad): Quad => this.mul(x, this.inv(y));
  toNumber = (x: Quad): number => ratToNumber(x.a) + ratToNumber(x.b) * Math.sqrt(Number(this.d));
  toString = (x: Quad): string => {
    if (x.b.n === 0n) return ratString(x.a);
    const s = `√${this.d}`;
    const b = x.b.n < 0n ? rneg(x.b) : x.b;
    const bs = b.n === 1n && b.d === 1n ? s : b.d === 1n ? `${b.n}${s}` : `${b.n}${s}/${b.d}`;
    if (x.a.n === 0n) return x.b.n < 0n ? `−${bs}` : bs;
    return `${ratString(x.a)} ${x.b.n < 0n ? '−' : '+'} ${bs}`;
  };

  /**
   * A non-zero vector v with v·A = 0, by Gaussian elimination on Aᵀ; null
   * when A has full rank. The free coordinate set to 1 is the last one.
   */
  leftKernel(A: readonly (readonly Quad[])[]): Quad[] | null {
    const n = A.length;
    // rows of Aᵀ
    const m: Quad[][] = A[0].map((_, j) => A.map((row) => row[j]));
    const pivots: number[] = [];
    let row = 0;
    for (let col = 0; col < n && row < m.length; col++) {
      const p = m.findIndex((r, i) => i >= row && !this.isZero(r[col]));
      if (p < 0) continue;
      [m[row], m[p]] = [m[p], m[row]];
      const inv = this.inv(m[row][col]);
      m[row] = m[row].map((x) => this.mul(x, inv));
      for (let i = 0; i < m.length; i++) {
        if (i === row || this.isZero(m[i][col])) continue;
        const f = m[i][col];
        m[i] = m[i].map((x, j) => this.sub(x, this.mul(f, m[row][j])));
      }
      pivots.push(col);
      row++;
    }
    const free = Array.from({ length: n }, (_, j) => j).filter((j) => !pivots.includes(j));
    if (!free.length) return null;
    const f = free[free.length - 1];
    const v = Array.from({ length: n }, (_, j) => (j === f ? this.one : this.zero));
    pivots.forEach((col, r) => { v[col] = this.sub(this.zero, m[r][f]); });
    return v;
  }
}
