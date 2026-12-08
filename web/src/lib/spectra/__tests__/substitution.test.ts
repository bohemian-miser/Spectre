import { describe, expect, it } from 'vitest';
import { HEX_TYPES, type HexType } from '../../../core/transducer';
import { buildSystem, flatten } from '../../../core/tiles';
import { Q15, THETA, countsAt, tileMatrix, tilingSpectrum } from '../substitution';

const drawn = (level: number): Record<HexType, bigint> => {
  const out = Object.fromEntries(HEX_TYPES.map((T) => [T, 0n])) as Record<HexType, bigint>;
  for (const t of flatten(buildSystem('hex', level).Delta)) out[t.type as HexType]++;
  return out;
};

describe('the substitution matrix', () => {
  it('counts the tiles of each type in the drawn Delta supertile, levels 0 to 5', () => {
    for (let n = 0; n <= 5; n++) expect(countsAt('Delta', n)).toEqual(drawn(n));
  });
  it('has the frequencies as a left eigenvector for 4 + √15, summing to 1', () => {
    const { frequency } = tilingSpectrum();
    const M = tileMatrix();
    const f = HEX_TYPES.map((T) => frequency[T]);
    HEX_TYPES.forEach((_, j) => {
      const fm = f.reduce((s, x, i) => Q15.add(s, Q15.mul(x, Q15.of(M[i][j]))), Q15.zero);
      expect(Q15.eq(fm, Q15.mul(THETA, f[j]))).toBe(true);
    });
    expect(Q15.eq(f.reduce((s, x) => Q15.add(s, x), Q15.zero), Q15.one)).toBe(true);
  });
  it('has frequencies the drawn level-5 supertile approaches', () => {
    const { frequency } = tilingSpectrum();
    const c = drawn(5), total = Number(HEX_TYPES.reduce((s, T) => s + c[T], 0n));
    for (const T of HEX_TYPES) expect(Math.abs(Number(c[T]) / total - Q15.toNumber(frequency[T]))).toBeLessThan(1e-3);
  });
});
