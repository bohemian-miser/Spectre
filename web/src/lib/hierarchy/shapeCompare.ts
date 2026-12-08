/**
 * How alike two drawings of a closed curve are, whatever their size.
 *
 * A drawing is a closed chain of cubics (`CircuitExpansion.curves`: eight
 * numbers per piece, each piece starting where the one before ends). It is
 * sampled at points evenly spaced by length, moved so its centroid is at
 * the origin and scaled to unit root-mean-square radius. Drawings made in
 * one frame (every depth of a circuit is drawn in the frame of its first)
 * need no turning to be compared; the frame's similarity is the alignment.
 */

/** Points of a cubic per piece when measuring length. */
const STEPS = 4;

function cubicAt(c: ArrayLike<number>, o: number, t: number, out: number[]): void {
  const r = 1 - t, a = r * r * r, b = 3 * r * r * t, d = 3 * r * t * t, e = t * t * t;
  out[0] = a * c[o] + b * c[o + 2] + d * c[o + 4] + e * c[o + 6];
  out[1] = a * c[o + 1] + b * c[o + 3] + d * c[o + 5] + e * c[o + 7];
}

/** `n` points evenly spaced by length round a closed chain of cubics, x, y each. */
export function sampleClosed(curves: ArrayLike<number>, n: number): Float64Array {
  const pieces = curves.length / 8;
  const pts: number[] = [];
  const p = [0, 0];
  for (let k = 0; k < pieces; k++) for (let s = 0; s < STEPS; s++) { cubicAt(curves, 8 * k, s / STEPS, p); pts.push(p[0], p[1]); }
  pts.push(pts[0], pts[1]);
  const m = pts.length / 2, len = new Float64Array(m);
  for (let i = 1; i < m; i++) len[i] = len[i - 1] + Math.hypot(pts[2 * i] - pts[2 * i - 2], pts[2 * i + 1] - pts[2 * i - 1]);
  const total = len[m - 1], out = new Float64Array(2 * n);
  let j = 0;
  for (let i = 0; i < n; i++) {
    const want = (total * i) / n;
    while (j + 2 < m && len[j + 1] < want) j++;
    const span = len[j + 1] - len[j], u = span > 0 ? (want - len[j]) / span : 0;
    out[2 * i] = pts[2 * j] + (pts[2 * j + 2] - pts[2 * j]) * u;
    out[2 * i + 1] = pts[2 * j + 1] + (pts[2 * j + 3] - pts[2 * j + 1]) * u;
  }
  return out;
}

/** The points moved to centroid 0 and scaled to root-mean-square radius 1. */
export function normalised(xy: Float64Array): Float64Array {
  const n = xy.length / 2;
  let cx = 0, cy = 0;
  for (let i = 0; i < n; i++) { cx += xy[2 * i]; cy += xy[2 * i + 1]; }
  cx /= n; cy /= n;
  let r2 = 0;
  for (let i = 0; i < n; i++) r2 += (xy[2 * i] - cx) ** 2 + (xy[2 * i + 1] - cy) ** 2;
  const s = r2 > 0 ? 1 / Math.sqrt(r2 / n) : 1;
  const out = new Float64Array(xy.length);
  for (let i = 0; i < n; i++) { out[2 * i] = (xy[2 * i] - cx) * s; out[2 * i + 1] = (xy[2 * i + 1] - cy) * s; }
  return out;
}

/** The shape of a drawing: `n` points round it, normalised. */
export const shapeOf = (curves: ArrayLike<number>, n = 512): Float64Array => normalised(sampleClosed(curves, n));

/** The largest distance from a point of either set to the nearest point of the other. */
export function hausdorff(a: Float64Array, b: Float64Array): number {
  const one = (p: Float64Array, q: Float64Array): number => {
    let worst = 0;
    for (let i = 0; i < p.length; i += 2) {
      let best = Infinity;
      for (let j = 0; j < q.length; j += 2) {
        const d = (p[i] - q[j]) ** 2 + (p[i + 1] - q[j + 1]) ** 2;
        if (d < best) best = d;
      }
      if (best > worst) worst = best;
    }
    return Math.sqrt(worst);
  };
  return Math.max(one(a, b), one(b, a));
}
