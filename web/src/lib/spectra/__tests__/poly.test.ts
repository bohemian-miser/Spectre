import { describe, expect, it } from 'vitest';
import { charPoly, factor, formatFactors, minimalDivisor, polyAtMatrix, polyMul, polyProduct } from '../poly';
import { tileMatrix } from '../substitution';

const zero = (M: bigint[][]) => M.every((r) => r.every((x) => x === 0n));

describe('charPoly', () => {
  it('is annulled by its matrix (Cayley–Hamilton), for the tiling and for another integer matrix', () => {
    const M = tileMatrix();
    expect(zero(polyAtMatrix(charPoly(M), M))).toBe(true);
    const A = [[2n, -1n, 0n, 3n], [1n, 0n, 4n, -2n], [0n, 5n, -3n, 1n], [7n, 0n, 1n, 1n]];
    expect(zero(polyAtMatrix(charPoly(A), A))).toBe(true);
  });
});

describe('factor', () => {
  it('takes a product of known irreducibles back to them, with powers', () => {
    const parts = [[1n, -1n], [1n, -62n, 1n], [1n, -10n, 1n], [1n, -3n, -15n, -1n], [1n, -62n, 1n], [1n, 0n]];
    const { factors, unresolved } = factor(polyProduct(parts));
    expect(unresolved).toBeNull();
    expect(formatFactors(factors)).toBe('(x − 1)x(x² − 62x + 1)²(x² − 10x + 1)(x³ − 3x² − 15x − 1)');
  });
  it('splits a product of two cubics', () => {
    const { factors } = factor(polyMul([1n, -3n, -15n, -1n], [1n, 0n, -2n, -1n]));
    expect(factors.map((f) => f.poly.length - 1)).toEqual([1, 2, 3]); // x³ − 2x − 1 = (x + 1)(x² − x − 1)
    expect(polyProduct(factors.flatMap((f) => Array(f.power).fill(f.poly)))).toEqual([...polyMul([1n, -3n, -15n, -1n], [1n, 0n, -2n, -1n])]);
  });
  it('factors the tiling matrix', () => {
    expect(formatFactors(factor(charPoly(tileMatrix())).factors)).toBe('(x − 1)x⁵(x + 1)(x² − 8x + 1)');
  });
});

describe('minimalDivisor', () => {
  it('finds the shortest recurrence among the divisors', () => {
    // a(j) = 3 + 2·(4 + √15)ʲ + 2·(4 − √15)ʲ: satisfies (x − 1)(x² − 8x + 1) but not (x² − 10x + 1)
    const fs = factor(polyProduct([[1n, -1n], [1n, -8n, 1n], [1n, -10n, 1n]])).factors;
    const a: bigint[] = [7n, 19n];
    a.push(8n * a[1] - a[0]);
    const lucas = [4n, 16n]; // 2·(θʲ + θ'ʲ)
    for (let j = 2; j < 12; j++) lucas.push(8n * lucas[j - 1] - lucas[j - 2]);
    const seq = lucas.map((x) => x + 3n);
    expect(minimalDivisor(fs, seq)).toEqual(polyMul([1n, -1n], [1n, -8n, 1n]));
    expect(minimalDivisor(fs, seq.map(() => 5n))).toEqual([1n, -1n]);
  });
});
