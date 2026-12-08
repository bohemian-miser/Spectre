import { describe, expect, it } from 'vitest';
import { comboSpectrum, spectrumKind } from '../circuitSpectrum';
import { measure } from '../geometry';
import { formatFactors, formatPoly } from '../poly';

describe('128 · 000000000', () => {
  const s = comboSpectrum([1, 2, 8], '000000000')!;
  it('has fractal circuits growing by the cubic x³ − 3x² − 15x − 1', () => {
    expect(spectrumKind(s)).toBe('fractal');
    expect(formatFactors(s.circuitFactors)).toBe('(x − 1)(x³ − 3x² − 15x − 1)');
    expect(s.dimension).toBeCloseTo(1.6826, 4);
  });
  it('the largest circuits traced on drawn patches, levels 2 to 6, satisfy that recurrence, and their measured dimension is near D', () => {
    const m = measure([1, 2, 8], '000000000', [2, 3, 4, 5, 6]);
    const L = m.map((x) => BigInt(x.length));
    expect(L).toEqual([6n, 27n, 149n, 834n, 4740n]);
    const fastest = s.classes.reduce((a, c) => (c.perLevel > a.perLevel ? c : a));
    expect(formatPoly(fastest.poly)).toBe('x⁴ − 4x³ − 12x² + 14x + 1');
    const q = fastest.poly; // a(j+4) = −Σ q[i] a(j+4−i)
    expect(-(q[1] * L[3] + q[2] * L[2] + q[3] * L[1] + q[4] * L[0])).toBe(L[4]);
    expect(Math.abs(m[4].dimension! - s.dimension)).toBeLessThan(0.01);
  }, 60_000);
});

describe('258 · 001010110', () => {
  it('has circuits of bounded size and lines that grow with the area', () => {
    const s = comboSpectrum([2, 5, 8], '001010110')!;
    expect(spectrumKind(s)).toBe('filling');
    expect(formatFactors(s.lineFactors)).toBe('(x − 1)(x² − 62x + 1)(x² − 10x + 1)');
    expect(s.circuitPerLevel).toBe(1);
  });
});

describe('128 · 011100000', () => {
  it('has circuits growing by (1 + √2)⁴ every two levels', () => {
    const s = comboSpectrum([1, 2, 8], '011100000')!;
    expect(s.period).toBe(2);
    expect(formatFactors(s.circuitFactors)).toBe('(x − 1)(x² − 34x + 1)');
    expect(s.circuitPerLevel).toBeCloseTo(3 + 2 * Math.SQRT2, 9);
  });
});

describe('every class of every combination of rules 15, 128 and 258', () => {
  it('has counts that satisfy its recurrence well past the terms it was found from', async () => {
    const { combosOf } = await import('../../../pages/spectra/compute');
    const { repeatingBorders } = await import('../circuitSpectrum');
    const { classCount } = await import('../../hierarchy/catalogue');
    for (const rule of ['15', '128', '258']) for (const combo of combosOf(rule)) {
      const digits = [...rule].map(Number);
      const s = comboSpectrum(digits, combo)!;
      const { cat } = repeatingBorders(digits, combo)!;
      const byFirst = new Map(s.classes.map((c) => [`${c.first}|${c.kind}|${c.counts.join(',')}`, c]));
      for (const c of cat.classes) {
        const a = Array.from({ length: 3 * s.linePoly.length + 4 }, (_, j) => classCount(cat, c, j));
        const cls = byFirst.get(`${c.first}|${c.kind}|${a.slice(0, Math.min(4, 2 * (s.linePoly.length - 1))).join(',')}`)!;
        const d = cls.poly.length - 1;
        for (let j = 0; j + d < a.length; j++) {
          let x = 0n;
          for (let i = 0; i <= d; i++) x += cls.poly[i] * a[j + d - i];
          expect(x).toBe(0n);
        }
      }
    }
  }, 120_000);
});
