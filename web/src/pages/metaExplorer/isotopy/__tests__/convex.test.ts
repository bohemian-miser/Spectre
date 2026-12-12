import { describe, expect, it } from 'vitest';
import { drawingAt, leastOf, pathBetween, weightsOf, type Mesh } from '../convex';

/**
 * A ring of twelve points inside a fixed ring of twelve, with a point in
 * the middle, drawn twice: the inside ring turned by `from` and by `to`.
 */
function turned(from: number, to: number): { mesh: Mesh; p0: Float64Array; p1: Float64Array } {
  const n = 12;
  const ring = (r: number, a0: number): number[] => Array.from({ length: n }, (_, i) => [r * Math.cos(a0 + (2 * Math.PI * i) / n), r * Math.sin(a0 + (2 * Math.PI * i) / n)]).flat();
  const outer = ring(2, 0);
  const p0 = Float64Array.from([...outer, ...ring(1, from), 0, 0]), p1 = Float64Array.from([...outer, ...ring(1, to), 0, 0]);
  const tris: number[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    tris.push(i, j, n + i, j, n + j, n + i, n + i, n + j, 2 * n);
  }
  const fixed = new Uint8Array(2 * n + 1);
  fixed.fill(1, 0, n);
  return { mesh: { tris: Int32Array.from(tris), fixed }, p0, p1 };
}

describe('drawings between two drawings', () => {
  it('the mixed weights give back the two drawings at the ends, and unfolded ones between', () => {
    const { mesh, p0, p1 } = turned(-0.5, 1.1);
    expect(leastOf(mesh, p0)).toBeGreaterThan(0);
    expect(leastOf(mesh, p1)).toBeGreaterThan(0);
    const w = weightsOf(mesh, p0, p1);
    const mid = Float64Array.from(p0, (x, i) => (x + p1[i]) / 2);
    const a = drawingAt(w, 0, mid).p, b = drawingAt(w, 1, mid).p;
    for (let i = 0; i < p0.length; i++) { expect(a[i]).toBeCloseTo(p0[i], 8); expect(b[i]).toBeCloseTo(p1[i], 8); }
    for (const s of [0.1, 0.3, 0.5, 0.7, 0.9]) expect(leastOf(mesh, drawingAt(w, s, mid).p)).toBeGreaterThan(0.1);
  });

  it('a path is one step when the straight move passes, and more when it does not', () => {
    const { mesh, p0, p1 } = turned(-0.5, 1.1);
    // ask for the inside ring to stay 0.9 from the middle: moved straight through 1.6 radians it comes in to cos 0.8 = 0.70
    const wide = (a: Float64Array, b: Float64Array): boolean => {
      for (let k = 0; k <= 20; k++) for (let v = 12; v < 24; v++) {
        if (Math.hypot(a[2 * v] + (b[2 * v] - a[2 * v]) * (k / 20), a[2 * v + 1] + (b[2 * v + 1] - a[2 * v + 1]) * (k / 20)) < 0.9) return false;
      }
      return true;
    };
    expect(wide(p0, p1)).toBe(false);
    expect(pathBetween(mesh, p0, p1, () => true).at).toEqual([0, 1]);
    const path = pathBetween(mesh, p0, p1, wide);
    expect(path.at).toEqual([0, 0.5, 1]);
    expect(path.drawings[0]).toBe(p0);
    expect(path.drawings[2]).toBe(p1);
    expect(wide(path.drawings[0], path.drawings[1]) && wide(path.drawings[1], path.drawings[2])).toBe(true);
  });
});
