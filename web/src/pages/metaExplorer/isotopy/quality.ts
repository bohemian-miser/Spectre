/**
 * Numbers that say how a `Motion` looks, measured on the pictures at
 * t = k/steps. Each is a ratio against the two ends of the motion where
 * that makes sense, so that 1 means "no worse than the start or the end"
 * and a larger number means the motion passes through something uglier
 * than both.
 */
import { hitsAmong, type Polyline } from './crossings';
import { pictureAt, type Motion, type Picture } from './motion';

export interface Quality {
  /** Samples taken, t = 0, 1/steps, ..., 1. */
  readonly samples: number;
  /** Crossings (between lines, and a line with itself) summed over the samples; circuits count while fade > 0. */
  readonly crossings: number;
  /** The first sampled t with any crossing, or -1. */
  readonly firstCrossing: number;
  /**
   * The most the strands turn in total at any sample, divided by the most
   * they turn at t = 0 or t = 1. Turning of a strand is the sum, over its
   * inner points, of the exterior angle (how far the direction changes
   * there) in turns; segments shorter than 1e-6 are skipped. Above 1 the
   * lines are at some time more wiggly than at either end. The end value
   * is held at 1e-6 or more so that straight lines give 0, not a division
   * by zero.
   */
  readonly wiggle: number;
  /** The largest exterior angle, in degrees, at any strand point at any sample. A needle is near 180. */
  readonly sharpest: number;
  /** The same at t = 0 and at t = 1, whichever is larger. */
  readonly sharpestEnds: number;
  /** The largest total strand length at any sample divided by the larger of the lengths at t = 0 and t = 1. Bloat shows as more than 1. */
  readonly stretch: number;
  /**
   * The smallest distance, at any sample, from a strand point or circuit
   * point (circuits while fade > 0) to a segment of another line, or to a
   * segment of its own line other than the two segments on each side of the
   * point; divided by the smaller of the same distance at t = 0 and t = 1.
   * Near 0 means lines nearly touch. Distances are capped at one grid cell
   * (the picture's width over the square root of its point count) so a
   * picture with nothing close does not read as large.
   */
  readonly clearance: number;
  /**
   * The largest change of direction, in degrees, of a point's velocity from
   * one piece to the next. A point counts at a knot only if it moves at
   * least 1% of the outline's width in both pieces, so points that barely
   * move are ignored. A seam between phases shows here. Strand points only.
   */
  readonly jerk: number;
}

/** Sum of exterior angles of a polyline in radians, and the largest one. */
function angles(xy: Float64Array): { sum: number; max: number } {
  let sum = 0, max = 0;
  const n = xy.length / 2;
  for (let i = 1; i + 1 < n; i++) {
    const ax = xy[2 * i] - xy[2 * i - 2], ay = xy[2 * i + 1] - xy[2 * i - 1];
    const bx = xy[2 * i + 2] - xy[2 * i], by = xy[2 * i + 3] - xy[2 * i + 1];
    if (Math.hypot(ax, ay) < 1e-6 || Math.hypot(bx, by) < 1e-6) continue;
    const a = Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by));
    sum += a;
    if (a > max) max = a;
  }
  return { sum, max };
}

function lengthOf(xy: Float64Array): number {
  let s = 0;
  for (let i = 0; i + 3 < xy.length; i += 2) s += Math.hypot(xy[i + 2] - xy[i], xy[i + 3] - xy[i + 1]);
  return s;
}

const distance = (px: number, py: number, ax: number, ay: number, bx: number, by: number): number => {
  const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
  const s = len === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len));
  return Math.hypot(px - ax - s * dx, py - ay - s * dy);
};

/** The smallest point-to-segment distance of a picture's lines, as `Quality.clearance` says (before the division). */
function nearest(lines: readonly Float64Array[]): number {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, count = 0;
  for (const l of lines) for (let i = 0; i < l.length; i += 2) {
    if (l[i] < minX) minX = l[i]; if (l[i] > maxX) maxX = l[i];
    if (l[i + 1] < minY) minY = l[i + 1]; if (l[i + 1] > maxY) maxY = l[i + 1];
    count++;
  }
  if (count < 3) return Infinity;
  const cell = Math.max(maxX - minX, maxY - minY, 1e-9) / Math.max(1, Math.ceil(Math.sqrt(count)));
  const W = 1 << 15;
  const grid = new Map<number, number[]>();
  const segs: number[] = []; // line, segment
  lines.forEach((l, li) => {
    for (let s = 0; 2 * s + 3 < l.length; s++) {
      const id = segs.length / 2;
      segs.push(li, s);
      const x0 = Math.floor((Math.min(l[2 * s], l[2 * s + 2]) - minX) / cell), x1 = Math.floor((Math.max(l[2 * s], l[2 * s + 2]) - minX) / cell);
      const y0 = Math.floor((Math.min(l[2 * s + 1], l[2 * s + 3]) - minY) / cell), y1 = Math.floor((Math.max(l[2 * s + 1], l[2 * s + 3]) - minY) / cell);
      for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) {
        const k = gx * W + gy;
        const list = grid.get(k);
        if (list) list.push(id); else grid.set(k, [id]);
      }
    }
  });
  let best = cell;
  lines.forEach((l, li) => {
    const n = l.length / 2, segCount = n - 1;
    const closed = n > 2 && l[0] === l[2 * n - 2] && l[1] === l[2 * n - 1];
    for (let i = 0; i < n; i++) {
      const px = l[2 * i], py = l[2 * i + 1];
      const gx = Math.floor((px - minX) / cell), gy = Math.floor((py - minY) / cell);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const list = grid.get((gx + dx) * W + (gy + dy));
        if (!list) continue;
        for (const id of list) {
          const lj = segs[2 * id], s = segs[2 * id + 1];
          if (lj === li) {
            // segments i - 2 to i + 1 (cyclic when closed)
            let d = s - i;
            if (closed) { d = (((d + Math.floor(segCount / 2)) % segCount) + segCount) % segCount - Math.floor(segCount / 2); }
            if (d >= -2 && d <= 1) continue;
          }
          const o = lines[lj];
          const d = distance(px, py, o[2 * s], o[2 * s + 1], o[2 * s + 2], o[2 * s + 3]);
          if (d < best) best = d;
        }
      }
    }
  });
  return best;
}

const visible = (p: Picture): Float64Array[] => (p.fade > 0 ? [...p.strands, ...p.loops] : p.strands);

export function quality(m: Motion, steps = 100): Quality {
  let crossings = 0, firstCrossing = -1;
  let wiggleMax = 0, sharpMax = 0, lengthMax = 0, clearMin = Infinity;
  let wiggleEnds = 0, sharpEnds = 0, lengthEnds = 0, clearEnds = Infinity;
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    const p = pictureAt(m, t);
    const lines: Polyline[] = visible(p).map((xy, id) => ({ xy, id }));
    const hits = hitsAmong(lines).length + hitsAmong(lines, true).length;
    if (hits > 0) { crossings += hits; if (firstCrossing < 0) firstCrossing = t; }
    let turn = 0, sharp = 0, length = 0;
    for (const s of p.strands) {
      const a = angles(s);
      turn += a.sum; if (a.max > sharp) sharp = a.max;
      length += lengthOf(s);
    }
    const clear = nearest(visible(p));
    turn /= 2 * Math.PI; sharp = (sharp * 180) / Math.PI;
    if (turn > wiggleMax) wiggleMax = turn;
    if (sharp > sharpMax) sharpMax = sharp;
    if (length > lengthMax) lengthMax = length;
    if (clear < clearMin) clearMin = clear;
    if (k === 0 || k === steps) {
      wiggleEnds = Math.max(wiggleEnds, turn); sharpEnds = Math.max(sharpEnds, sharp); lengthEnds = Math.max(lengthEnds, length);
      clearEnds = Math.min(clearEnds, clear);
    }
  }
  return {
    samples: steps + 1, crossings, firstCrossing,
    wiggle: wiggleMax / Math.max(wiggleEnds, 1e-6),
    sharpest: sharpMax, sharpestEnds: sharpEnds,
    stretch: lengthEnds > 0 ? lengthMax / lengthEnds : 1,
    clearance: clearMin / clearEnds,
    jerk: jerkOf(m),
  };
}

/** `Quality.jerk`. */
function jerkOf(m: Motion): number {
  const n = m.times.length;
  if (n < 3) return 0;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const side of m.outline) for (let i = 0; i < side[0].length; i += 2) {
    minX = Math.min(minX, side[0][i]); maxX = Math.max(maxX, side[0][i]);
    minY = Math.min(minY, side[0][i + 1]); maxY = Math.max(maxY, side[0][i + 1]);
  }
  const width = Math.max(maxX - minX, maxY - minY);
  const floor = Number.isFinite(width) ? 0.01 * width : 0;
  let best = 0;
  for (const f of m.strands) for (let k = 1; k + 1 < n; k++) {
    const a = f[k - 1], b = f[k], c = f[k + 1];
    for (let i = 0; i < b.length; i += 2) {
      const ux = b[i] - a[i], uy = b[i + 1] - a[i + 1], vx = c[i] - b[i], vy = c[i + 1] - b[i + 1];
      const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
      if (lu < floor || lv < floor) continue;
      const ang = Math.abs(Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy));
      if (ang > best) best = ang;
    }
  }
  return (best * 180) / Math.PI;
}
