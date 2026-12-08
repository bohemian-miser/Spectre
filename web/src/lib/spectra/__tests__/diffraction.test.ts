import { describe, expect, it } from 'vitest';
import { intensityAt, intensityGrid } from '../diffraction';
import { diffraction } from '../../../pages/spectra/compute';

const square = (m: number): Float64Array => {
  const p = new Float64Array(2 * m * m);
  for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) { p[2 * (i * m + j)] = i; p[2 * (i * m + j) + 1] = j; }
  return p;
};

describe('intensityGrid', () => {
  it('gives a square lattice I/N = N at integer k and 0 at k = (1/m, 0)', () => {
    const m = 12, pts = square(m), N = m * m;
    const g = intensityGrid(pts, 2, 9); // k from −2 to 2 in steps of 1/2
    const at = (kx: number, ky: number) => g.values[(ky + 2) * 2 * 9 + (kx + 2) * 2];
    for (const [kx, ky] of [[0, 0], [1, 0], [0, -1], [2, 2], [-1, 1]]) expect(at(kx, ky)).toBeCloseTo(N, 6);
    expect(intensityAt(pts, 1 / m, 0)).toBeCloseTo(0, 9);
    // half-integer k: (Σ (−1)ⁱ)² over an even side is 0
    expect(g.values[0 * 9 + 1]).toBeCloseTo(0, 6);
  });
  it('agrees with the intensity summed at each point on its own', () => {
    const pts = Float64Array.from([0, 0, 1.3, 0.2, -0.7, 2.9, 3.1, -1.4]);
    const g = intensityGrid(pts, 1.1, 7);
    const dk = 2.2 / 6;
    for (const [r, c] of [[0, 0], [3, 3], [6, 1], [2, 5]]) expect(g.values[r * 7 + c]).toBeCloseTo(intensityAt(pts, -1.1 + c * dk, -1.1 + r * dk), 9);
  });
});

describe('the Spectre tiling', () => {
  it('has a peak whose I/N² is the same at levels 3 and 5 to within a tenth: intensity in proportion to N²', () => {
    const d = diffraction(5, 1.5, 61, 4);
    const best = d.peaks.reduce((a, p) => (p.at > a.at ? p : a));
    expect(best.at).toBeGreaterThan(0.05);
    expect(Math.abs(best.at - best.before) / best.at).toBeLessThan(0.1);
    expect(d.median).toBeLessThan(5);
  }, 120_000);
});
