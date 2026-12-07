/**
 * The line a strand is drawn as on a metatile: a cubic from one point of
 * the hexagon's boundary to another that leaves each side at a right angle.
 * Two metatiles that share a side therefore join their lines smoothly, and a
 * U-turn (both ends on one side) is a loop standing on that side.
 *
 * Each control point is its end moved inward along the side's normal by a
 * share of the distance between the ends. The share is the one that makes
 * the cubic a circular arc when the two ends are symmetric: it depends on
 * how many sides apart the ends are.
 *
 * The shape depends only on the two ends and the two normals, so turning or
 * flipping the hexagon turns or flips the line with it.
 */

const arcShare = (turnDegrees: number): number => {
  if (turnDegrees === 0) return 1 / 3;
  const phi = (turnDegrees * Math.PI) / 180;
  return ((2 / 3) * Math.tan(phi / 4)) / Math.sin(phi / 2);
};
/** By how many sides apart the ends are (0: a U-turn, 3: opposite sides). */
export const CONTROL_SHARE: readonly number[] = [arcShare(180), arcShare(120), arcShare(60), arcShare(0)];

/** How many sides apart two edges of a hexagon are: 0 to 3. */
export const sidesApart = (j: number, k: number): number => {
  const d = Math.abs(j - k) % 6;
  return Math.min(d, 6 - d);
};

export interface LineShape {
  readonly px: number; readonly py: number;
  readonly qx: number; readonly qy: number;
  /** The two control points: x, y, x, y. */
  readonly c: readonly [number, number, number, number];
}

/** (nax, nay) and (nbx, nby): unit normals of the sides the ends are on, pointing into the hexagon. */
export function lineShape(px: number, py: number, qx: number, qy: number, nax: number, nay: number, nbx: number, nby: number, apart: number, straight = false): LineShape {
  // straight: the segment between the two ends, its control points a third and two thirds of the way, so a parameter is a share of its length.
  // Both ends on one side give a segment along that side, as the Explorer draws a chord between two points of one edge.
  if (straight) return { px, py, qx, qy, c: [px + (qx - px) / 3, py + (qy - py) / 3, px + (2 * (qx - px)) / 3, py + (2 * (qy - py)) / 3] };
  const d = Math.hypot(qx - px, qy - py) * CONTROL_SHARE[apart];
  return { px, py, qx, qy, c: [px + nax * d, py + nay * d, qx + nbx * d, qy + nby * d] };
}

/** The point at parameter s (0 at the first end, 1 at the second), written to out[at], out[at + 1]. */
export function linePoint(l: LineShape, s: number, out: Float64Array | number[], at: number): void {
  if (s <= 0) { out[at] = l.px; out[at + 1] = l.py; return; }
  if (s >= 1) { out[at] = l.qx; out[at + 1] = l.qy; return; }
  const r = 1 - s;
  out[at] = r * r * r * l.px + 3 * r * r * s * l.c[0] + 3 * r * s * s * l.c[2] + s * s * s * l.qx;
  out[at + 1] = r * r * r * l.py + 3 * r * r * s * l.c[1] + 3 * r * s * s * l.c[3] + s * s * s * l.qy;
}
