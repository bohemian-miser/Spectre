/**
 * Where polylines cross or overlap.
 *
 * Two segments **cross** when each has its ends strictly on opposite sides
 * of the other. They **overlap** when they are collinear and share more
 * than a point. A shared end, or an end resting on the other segment, is
 * neither: lines of one strand meet end to end, and all lines end on the
 * border.
 */

export interface Polyline {
  /** x, y per point. */
  readonly xy: ArrayLike<number>;
  /** Lines with the same id are one curve; their crossings are counted as the curve crossing itself. */
  readonly id: number;
}

export interface Hit {
  /** Index of the two polylines, and the segment of each. */
  readonly a: number; readonly b: number;
  readonly sa: number; readonly sb: number;
  readonly x: number; readonly y: number;
  readonly overlap: boolean;
}

const orient = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number =>
  (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);

/** Lengths under this are a point; areas under its square are zero. */
export const EPS = 1e-12;

/** The crossing or overlap of segments p0p1 and q0q1, or null. */
export function segmentHit(p0x: number, p0y: number, p1x: number, p1y: number, q0x: number, q0y: number, q1x: number, q1y: number): { x: number; y: number; overlap: boolean } | null {
  const d1 = orient(q0x, q0y, q1x, q1y, p0x, p0y), d2 = orient(q0x, q0y, q1x, q1y, p1x, p1y);
  const d3 = orient(p0x, p0y, p1x, p1y, q0x, q0y), d4 = orient(p0x, p0y, p1x, p1y, q1x, q1y);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    const s = d1 / (d1 - d2);
    return { x: p0x + (p1x - p0x) * s, y: p0y + (p1y - p0y) * s, overlap: false };
  }
  const lp = Math.hypot(p1x - p0x, p1y - p0y), lq = Math.hypot(q1x - q0x, q1y - q0y);
  if (lp < EPS || lq < EPS) return null;
  if (Math.abs(d1) > EPS * lq || Math.abs(d2) > EPS * lq) return null;
  // collinear: the shared stretch, measured along p
  const ux = (p1x - p0x) / lp, uy = (p1y - p0y) / lp;
  const a = (q0x - p0x) * ux + (q0y - p0y) * uy, b = (q1x - p0x) * ux + (q1y - p0y) * uy;
  const lo = Math.max(0, Math.min(a, b)), hi = Math.min(lp, Math.max(a, b));
  if (hi - lo <= 1e-9) return null;
  const m = (lo + hi) / 2;
  return { x: p0x + ux * m, y: p0y + uy * m, overlap: true };
}

/**
 * Every crossing or overlap between segments of the polylines. Segments of
 * one polyline that share a point of it (neighbours, and the two ends of a
 * closed one) are skipped. `same` picks the hits inside one curve (equal
 * ids) instead of those between two.
 */
export function hitsAmong(lines: readonly Polyline[], same = false): Hit[] {
  // a grid over the segments' boxes
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, count = 0;
  for (const l of lines) for (let i = 0; i < l.xy.length; i += 2) {
    minX = Math.min(minX, l.xy[i]); maxX = Math.max(maxX, l.xy[i]);
    minY = Math.min(minY, l.xy[i + 1]); maxY = Math.max(maxY, l.xy[i + 1]);
    count++;
  }
  if (count === 0) return [];
  const cell = Math.max(maxX - minX, maxY - minY, 1e-9) / Math.max(1, Math.ceil(Math.sqrt(count)));
  const grid = new Map<number, number[]>();
  const segs: number[] = []; // line, segment
  const W = 1 << 15;
  lines.forEach((l, li) => {
    const n = l.xy.length / 2;
    for (let s = 0; s + 1 < n; s++) {
      const id = segs.length / 2;
      segs.push(li, s);
      const x0 = Math.floor((Math.min(l.xy[2 * s], l.xy[2 * s + 2]) - minX) / cell), x1 = Math.floor((Math.max(l.xy[2 * s], l.xy[2 * s + 2]) - minX) / cell);
      const y0 = Math.floor((Math.min(l.xy[2 * s + 1], l.xy[2 * s + 3]) - minY) / cell), y1 = Math.floor((Math.max(l.xy[2 * s + 1], l.xy[2 * s + 3]) - minY) / cell);
      for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) {
        const k = gx * W + gy;
        let list = grid.get(k);
        if (!list) grid.set(k, (list = []));
        list.push(id);
      }
    }
  });
  const seen = new Set<number>();
  const out: Hit[] = [];
  const total = segs.length / 2;
  for (const list of grid.values()) for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const u = list[i], v = list[j];
    const a = segs[2 * u], b = segs[2 * v], sa = segs[2 * u + 1], sb = segs[2 * v + 1];
    const one = lines[a].id === lines[b].id;
    if (one !== same) continue;
    const A = lines[a].xy, B = lines[b].xy;
    if (a === b) {
      const n = A.length / 2;
      if (Math.abs(sa - sb) <= 1) continue;
      const closed = A[0] === A[2 * n - 2] && A[1] === A[2 * n - 1];
      if (closed && Math.min(sa, sb) === 0 && Math.max(sa, sb) === n - 2) continue;
    }
    const key = u * total + v;
    if (seen.has(key)) continue;
    const h = segmentHit(A[2 * sa], A[2 * sa + 1], A[2 * sa + 2], A[2 * sa + 3], B[2 * sb], B[2 * sb + 1], B[2 * sb + 2], B[2 * sb + 3]);
    if (!h) continue;
    seen.add(key);
    out.push({ a, b, sa, sb, x: h.x, y: h.y, overlap: h.overlap });
  }
  return out;
}

/** A line of a morph at time t: (1 − t)·from + t·to. */
export function mixed(from: ArrayLike<number>, to: ArrayLike<number>, t: number): Float64Array {
  const out = new Float64Array(from.length);
  for (let i = 0; i < out.length; i++) out[i] = from[i] + (to[i] - from[i]) * t;
  return out;
}
