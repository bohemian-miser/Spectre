import { describe, expect, it } from 'vitest';
import { clipEars, facesOf, overlay } from '../compatible';

const area = (xy: ArrayLike<number>, t: readonly number[]): number =>
  ((xy[2 * t[1]] - xy[2 * t[0]]) * (xy[2 * t[2] + 1] - xy[2 * t[0] + 1]) - (xy[2 * t[2]] - xy[2 * t[0]]) * (xy[2 * t[1] + 1] - xy[2 * t[0] + 1])) / 2;
const polygonArea = (xy: ArrayLike<number>): number => {
  let a = 0;
  const n = xy.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) a += xy[2 * j] * xy[2 * i + 1] - xy[2 * i] * xy[2 * j + 1];
  return a / 2;
};

/** A polygon that winds once round the origin, each vertex at its own distance: simple, and far from convex. */
function star(n: number, rnd: () => number): number[] {
  return Array.from({ length: n }, (_, i) => { const a = (2 * Math.PI * (i + 0.8 * rnd())) / n, r = 0.3 + rnd(); return [r * Math.cos(a), r * Math.sin(a)]; }).flat();
}

describe('one triangulation for two drawings', () => {
  it('the faces chords cut a polygon into', () => {
    // a hexagon 0..5 with a chord from 1 to 4 through 6, and one from 2 to 3 through 7 and 8
    const faces = facesOf({ boundary: [0, 1, 2, 3, 4, 5], chords: [[1, 6, 4], [2, 7, 8, 3]] });
    expect(faces).toEqual([[0, 1, 6, 4, 5], [1, 2, 7, 8, 3, 4, 6], [2, 3, 8, 7]]);
    // every chord is on two faces and every boundary edge on one
    const count = new Map<number, number>();
    for (const f of faces) for (const v of f) count.set(v, (count.get(v) ?? 0) + 1);
    expect([6, 7, 8].map((v) => count.get(v))).toEqual([2, 2, 2]);
  });

  it('clipping ears: n − 2 triangles the right way round that fill the polygon', () => {
    let seed = 3;
    const rnd = (): number => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let trial = 0; trial < 40; trial++) {
      const n = 4 + Math.floor(40 * rnd()), xy = star(n, rnd);
      const tris = clipEars(xy);
      expect(tris.length).toBe(n - 2);
      let sum = 0;
      for (const t of tris) { expect(area(xy, t)).toBeGreaterThan(0); sum += area(xy, t); }
      expect(sum).toBeCloseTo(polygonArea(xy), 10);
    }
  });

  it('a run of points on one line is not clipped as an ear', () => {
    // a square with three extra points along its bottom side
    const xy = [0, 0, 0.25, 0, 0.5, 0, 0.75, 0, 1, 0, 1, 1, 0, 1];
    const tris = clipEars(xy);
    expect(tris.length).toBe(5);
    for (const t of tris) expect(area(xy, t)).toBeGreaterThan(0.01);
  });

  it('two triangulations of a pentagon: three crossings, nine triangles', () => {
    const o = overlay(5, [[0, 1, 2], [0, 2, 3], [0, 3, 4]], [[1, 2, 3], [1, 3, 4], [1, 4, 0]]);
    expect(o.added.length).toBe(3);
    expect(o.tris.length).toBe(9);
    // along 0–2 from 0: first 1–4, then 1–3
    expect(o.added.filter((x) => x.a[0] === 0 && x.a[1] === 2).map((x) => [x.ra, ...x.b])).toEqual([[0, 1, 4], [1, 1, 3]]);
  });

  it('the refinement is the right way round in both drawings and fills both', () => {
    let seed = 9;
    const rnd = (): number => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    let most = 0;
    for (let trial = 0; trial < 40; trial++) {
      const n = 4 + Math.floor(60 * rnd());
      const A = star(n, rnd), B = star(n, rnd);
      const o = overlay(n, clipEars(A), clipEars(B));
      most = Math.max(most, o.added.length);
      // a triangulated polygon with n corners and k points inside has n + 2k − 2 triangles
      expect(o.tris.length).toBe(n - 2 + 2 * o.added.length);
      const a = [...A], b = [...B];
      for (const x of o.added) {
        const ua = (x.ra + 1) / (x.ma + 1), ub = (x.rb + 1) / (x.mb + 1);
        a.push(A[2 * x.a[0]] + (A[2 * x.a[1]] - A[2 * x.a[0]]) * ua, A[2 * x.a[0] + 1] + (A[2 * x.a[1] + 1] - A[2 * x.a[0] + 1]) * ua);
        b.push(B[2 * x.b[0]] + (B[2 * x.b[1]] - B[2 * x.b[0]]) * ub, B[2 * x.b[0] + 1] + (B[2 * x.b[1] + 1] - B[2 * x.b[0] + 1]) * ub);
      }
      let sa = 0, sb = 0;
      for (const t of o.tris) {
        expect(area(a, t)).toBeGreaterThan(0);
        expect(area(b, t)).toBeGreaterThan(0);
        sa += area(a, t); sb += area(b, t);
      }
      expect(sa).toBeCloseTo(polygonArea(A), 9);
      expect(sb).toBeCloseTo(polygonArea(B), 9);
    }
    expect(most).toBeGreaterThan(100);
  }, 120000);
});
