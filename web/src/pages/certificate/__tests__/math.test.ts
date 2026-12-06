import { describe, expect, it } from 'vitest';
import { characteristicPolynomial, divide, factorSmall, polyString, substitutionMatrix, tileCounts } from '../math';

describe('the substitution matrix', () => {
  const S = substitutionMatrix();
  it('gives 8, 63, 496, 3,905 tiles in a Delta at levels 1 to 4', () => {
    const totals = tileCounts(S, 1, 4).map((r) => r.reduce((a, x) => a + x, 0n));
    expect(totals).toEqual([1n, 8n, 63n, 496n, 3905n]);
  });
  it('has x^2 - 8x + 1 as a factor of its characteristic polynomial', () => {
    const cp = characteristicPolynomial(S);
    expect(cp.length).toBe(10);
    expect(divide(cp, [1n, -8n, 1n]).r.every((x) => x === 0n)).toBe(true);
    expect(factorSmall(cp)).toContain('x² − 8x + 1');
  });
  it('writes polynomials out', () => {
    expect(polyString([-3n, 7n, -8n, 1n])).toBe('x³ − 8x² + 7x − 3');
  });
});
