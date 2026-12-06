/**
 * Exact integer polynomial arithmetic for the Certificate page: the
 * substitution matrix of the nine hexagon types, its characteristic
 * polynomial, division by a factor, and a polynomial written out.
 * Polynomials are coefficient arrays from x^0 up.
 */
import { HEX_TYPES, SUPER_RULES } from '../../core';

/** S[t][u]: how many children of type u a supertile of type t has. */
export function substitutionMatrix(): bigint[][] {
  return HEX_TYPES.map((t) => HEX_TYPES.map((u) => BigInt(SUPER_RULES[t].filter((c) => c === u).length)));
}

/** Tiles of each type in a level-n supertile of type `t`, n = 0 .. N. */
export function tileCounts(S: readonly (readonly bigint[])[], t: number, N: number): bigint[][] {
  // the row vector e_t S^n: a level-n t is its children, each a level-(n-1) supertile
  const out: bigint[][] = [S.map((_, u) => (u === t ? 1n : 0n))];
  for (let n = 1; n <= N; n++) {
    const prev = out[n - 1];
    out.push(S.map((_, u) => prev.reduce((a, x, v) => a + x * S[v][u], 0n)));
  }
  return out;
}

/** det(xI - A) by Faddeev-LeVerrier, exact: every division is by k and comes out whole. */
export function characteristicPolynomial(A: readonly (readonly bigint[])[]): bigint[] {
  const n = A.length;
  const c: bigint[] = new Array(n + 1).fill(0n);
  c[n] = 1n;
  let M: bigint[][] = A.map((r) => r.map(() => 0n));
  for (let k = 1; k <= n; k++) {
    // M = A M + c[n - k + 1] I
    const AM = A.map((r) => r.map((_, j) => r.reduce((a, x, l) => a + x * M[l][j], 0n)));
    M = AM.map((r, i) => r.map((x, j) => (i === j ? x + c[n - k + 1] : x)));
    let tr = 0n;
    for (let i = 0; i < n; i++) tr += A[i].reduce((a, x, l) => a + x * M[l][i], 0n);
    if (tr % BigInt(k) !== 0n) throw new Error('trace not divisible');
    c[n - k] = -tr / BigInt(k);
  }
  return c;
}

/** p = q d + r for a monic divisor d. */
export function divide(p: readonly bigint[], d: readonly bigint[]): { q: bigint[]; r: bigint[] } {
  const r = p.slice();
  const dn = d.length - 1;
  if (d[dn] !== 1n) throw new Error('divisor must be monic');
  const q: bigint[] = new Array(Math.max(1, p.length - dn)).fill(0n);
  for (let i = p.length - 1; i >= dn; i--) {
    const c = r[i];
    if (!c) continue;
    q[i - dn] = c;
    for (let j = 0; j <= dn; j++) r[i - dn + j] -= c * d[j];
  }
  return { q, r: r.slice(0, dn) };
}

/** Strip the factor x^k: the power and what is left. */
export function stripX(p: readonly bigint[]): { k: number; rest: bigint[] } {
  let k = 0;
  while (k < p.length - 1 && p[k] === 0n) k++;
  return { k, rest: p.slice(k) };
}

const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const sup = (n: number) => (n === 1 ? '' : String(n).split('').map((d) => SUP[Number(d)]).join(''));

/** x³ − 8x² + 7x − 3 */
export function polyString(p: readonly bigint[]): string {
  const terms: string[] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const c = p[i];
    if (!c) continue;
    const a = c < 0n ? -c : c;
    const body = i === 0 ? String(a) : `${a === 1n ? '' : String(a)}x${sup(i)}`;
    terms.push(terms.length === 0 ? (c < 0n ? `−${body}` : body) : `${c < 0n ? '−' : '+'} ${body}`);
  }
  return terms.join(' ') || '0';
}

/** Factors pulled off in turn when they divide: x^k, x - 1, x + 1, then the rest. */
export function factorSmall(p: readonly bigint[]): string[] {
  const out: string[] = [];
  const { k, rest } = stripX(p);
  if (k) out.push(`x${sup(k)}`);
  let cur = rest;
  for (const [f, name] of [[[-1n, 1n], 'x − 1'], [[1n, 1n], 'x + 1'], [[1n, -8n, 1n], 'x² − 8x + 1']] as const) {
    for (;;) {
      if (cur.length <= f.length - 1) break;
      const { q, r } = divide(cur, f);
      if (r.some((x) => x !== 0n)) break;
      out.push(name);
      cur = q;
    }
  }
  if (cur.length > 1) out.push(polyString(cur));
  return out;
}
