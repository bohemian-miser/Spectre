/**
 * Checks on a morphing cluster that hold for every t at once.
 *
 * Each mesh vertex moves on a straight line, so a triangle's signed area is
 * a quadratic in t. Its minimum over [0, 1] has a closed form; if that is
 * positive the triangle never folds.
 */
import type { MorphCluster } from './cluster';

const area = (p: Float64Array, a: number, b: number, c: number): number =>
  ((p[2 * b] - p[2 * a]) * (p[2 * c + 1] - p[2 * a + 1]) - (p[2 * c] - p[2 * a]) * (p[2 * b + 1] - p[2 * a + 1])) / 2;

/** The least signed area triangle (a, b, c) has for t in [0, 1], and the t it has it at. */
export function leastArea(from: Float64Array, to: Float64Array, a: number, b: number, c: number): { area: number; t: number } {
  const A0 = area(from, a, b, c), A1 = area(to, a, b, c);
  const mid = new Float64Array(6);
  [a, b, c].forEach((v, i) => { mid[2 * i] = (from[2 * v] + to[2 * v]) / 2; mid[2 * i + 1] = (from[2 * v + 1] + to[2 * v + 1]) / 2; });
  const Ah = area(mid, 0, 1, 2);
  // f(t) = A0 + c1·t + c2·t², through f(0) = A0, f(1/2) = Ah, f(1) = A1
  const c2 = 2 * A0 + 2 * A1 - 4 * Ah, c1 = A1 - A0 - c2;
  let best = A0 <= A1 ? { area: A0, t: 0 } : { area: A1, t: 1 };
  if (c2 > 0) {
    const t = -c1 / (2 * c2);
    if (t > 0 && t < 1) {
      const f = A0 + c1 * t + c2 * t * t;
      if (f < best.area) best = { area: f, t };
    }
  }
  return best;
}

/** The least signed area of any triangle of the cluster's mesh at any t in [0, 1]. */
export function leastMeshArea(c: MorphCluster): { area: number; t: number; tri: number } {
  let best = { area: Infinity, t: 0, tri: -1 };
  for (let i = 0; i < c.tris.length; i += 3) {
    const m = leastArea(c.from, c.to, c.tris[i], c.tris[i + 1], c.tris[i + 2]);
    if (m.area < best.area) best = { ...m, tri: i / 3 };
  }
  return best;
}

/** The cluster's outline at time t: x, y of each border vertex in order round it. */
export function outlineAt(c: MorphCluster, t: number): number[] {
  const out: number[] = [];
  for (const side of c.sides) for (let i = 0; i + 1 < side.length; i++) {
    const v = side[i];
    out.push(c.from[2 * v] + (c.to[2 * v] - c.from[2 * v]) * t, c.from[2 * v + 1] + (c.to[2 * v + 1] - c.from[2 * v + 1]) * t);
  }
  return out;
}

/** Whether (x, y) is inside the polygon (even–odd rule). */
export function inside(poly: readonly number[], x: number, y: number): boolean {
  let hit = false;
  const n = poly.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[2 * i], yi = poly[2 * i + 1], xj = poly[2 * j], yj = poly[2 * j + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** Distance from (x, y) to the polygon's boundary. */
export function distanceToOutline(poly: readonly number[], x: number, y: number): number {
  let best = Infinity;
  const n = poly.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const ax = poly[2 * j], ay = poly[2 * j + 1], bx = poly[2 * i], by = poly[2 * i + 1];
    const dx = bx - ax, dy = by - ay;
    const len = dx * dx + dy * dy;
    const s = len === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len));
    best = Math.min(best, Math.hypot(x - ax - s * dx, y - ay - s * dy));
  }
  return best;
}
