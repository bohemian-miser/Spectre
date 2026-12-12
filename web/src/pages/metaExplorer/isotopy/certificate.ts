/**
 * Whether polylines whose points each move in a straight line ever touch.
 *
 * Lines that are apart at the start first meet with a point of one on a
 * segment of another, or of the same line. For a point v and a segment ab,
 * all moving in straight lines at constant speed, the signed area of the
 * triangle (a, b, v) is a quadratic in t. Its roots in [0, 1] are the only
 * times v can be on the line through a and b; at each, v is on the segment
 * or it is not. So a finite list of quadratics settles every t at once.
 */

export interface Moving {
  /** x, y per point at the start and the end of the move. */
  readonly from: ArrayLike<number>;
  readonly to: ArrayLike<number>;
}

export interface Contact {
  /** The time, the line and point that touches, and the line and segment touched. */
  readonly t: number;
  readonly line: number; readonly point: number;
  readonly onLine: number; readonly segment: number;
}

const area = (ax: number, ay: number, bx: number, by: number, vx: number, vy: number): number =>
  (bx - ax) * (vy - ay) - (by - ay) * (vx - ax);

/** The times in [0, 1] at which the moving point v is on the moving segment ab. Each argument is x0, y0, x1, y1. */
export function touchTimes(a: readonly number[], b: readonly number[], v: readonly number[]): number[] {
  const at = (p: readonly number[], t: number): [number, number] => [p[0] + (p[2] - p[0]) * t, p[1] + (p[3] - p[1]) * t];
  const f = (t: number): number => { const A = at(a, t), B = at(b, t), V = at(v, t); return area(A[0], A[1], B[0], B[1], V[0], V[1]); };
  const on = (t: number): boolean => {
    const A = at(a, t), B = at(b, t), V = at(v, t);
    const dx = B[0] - A[0], dy = B[1] - A[1], len = dx * dx + dy * dy;
    if (len === 0) return V[0] === A[0] && V[1] === A[1];
    const s = ((V[0] - A[0]) * dx + (V[1] - A[1]) * dy) / len;
    return s >= 0 && s <= 1;
  };
  const f0 = f(0), fh = f(0.5), f1 = f(1);
  const c2 = 2 * f0 + 2 * f1 - 4 * fh, c1 = f1 - f0 - c2;
  const out: number[] = [];
  if (f0 === 0 && fh === 0 && f1 === 0) {
    // on one line throughout: the point's place along the segment, sampled
    for (let k = 0; k <= 16; k++) if (on(k / 16)) { out.push(k / 16); break; }
    return out;
  }
  const roots: number[] = [];
  if (c2 === 0) { if (c1 !== 0) roots.push(-f0 / c1); } else {
    const disc = c1 * c1 - 4 * c2 * f0;
    if (disc >= 0) {
      const q = -(c1 + (c1 >= 0 ? 1 : -1) * Math.sqrt(disc)) / 2;
      roots.push(q / c2);
      if (q !== 0) roots.push(f0 / q);
    }
  }
  for (const t of roots) if (t >= 0 && t <= 1 && on(t)) out.push(t);
  return out.sort((x, y) => x - y);
}

/**
 * The first time a point of one line is on a segment it is not an end of,
 * or null if that never happens for t in [0, 1]. A line whose last point is
 * its first at both times is closed.
 */
export function firstContact(lines: readonly Moving[]): Contact | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, count = 0;
  const closed = lines.map((l) => {
    const n = l.from.length / 2;
    return n > 2 && l.from[0] === l.from[2 * n - 2] && l.from[1] === l.from[2 * n - 1] && l.to[0] === l.to[2 * n - 2] && l.to[1] === l.to[2 * n - 1];
  });
  for (const l of lines) for (let i = 0; i < l.from.length; i += 2) {
    minX = Math.min(minX, l.from[i], l.to[i]); maxX = Math.max(maxX, l.from[i], l.to[i]);
    minY = Math.min(minY, l.from[i + 1], l.to[i + 1]); maxY = Math.max(maxY, l.from[i + 1], l.to[i + 1]);
    count++;
  }
  if (count === 0) return null;
  const cell = Math.max(maxX - minX, maxY - minY, 1e-9) / Math.max(1, Math.ceil(Math.sqrt(count)));
  const W = 1 << 15;
  const grid = new Map<number, number[]>();
  const segs: number[] = [];
  lines.forEach((l, li) => {
    const n = l.from.length / 2;
    for (let s = 0; s + 1 < n; s++) {
      const id = segs.length / 2;
      segs.push(li, s);
      const xs = [l.from[2 * s], l.from[2 * s + 2], l.to[2 * s], l.to[2 * s + 2]], ys = [l.from[2 * s + 1], l.from[2 * s + 3], l.to[2 * s + 1], l.to[2 * s + 3]];
      const x0 = Math.floor((Math.min(...xs) - minX) / cell), x1 = Math.floor((Math.max(...xs) - minX) / cell);
      const y0 = Math.floor((Math.min(...ys) - minY) / cell), y1 = Math.floor((Math.max(...ys) - minY) / cell);
      for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) {
        const k = gx * W + gy;
        let list = grid.get(k);
        if (!list) grid.set(k, (list = []));
        list.push(id);
      }
    }
  });
  let best: Contact | null = null;
  const tried = new Set<number>();
  lines.forEach((l, li) => {
    const n = l.from.length / 2, last = closed[li] ? n - 1 : n;
    for (let p = 0; p < last; p++) {
      const v = [l.from[2 * p], l.from[2 * p + 1], l.to[2 * p], l.to[2 * p + 1]];
      const x0 = Math.floor((Math.min(v[0], v[2]) - minX) / cell), x1 = Math.floor((Math.max(v[0], v[2]) - minX) / cell);
      const y0 = Math.floor((Math.min(v[1], v[3]) - minY) / cell), y1 = Math.floor((Math.max(v[1], v[3]) - minY) / cell);
      tried.clear();
      for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) {
        const list = grid.get(gx * W + gy);
        if (!list) continue;
        for (const id of list) {
          if (tried.has(id)) continue;
          tried.add(id);
          const lj = segs[2 * id], s = segs[2 * id + 1];
          if (lj === li) {
            if (p === s || p === s + 1) continue;
            if (closed[li] && ((p === 0 && s + 1 === n - 1) || (p === n - 1 && s === 0))) continue;
          }
          const m = lines[lj];
          // a point that is an end of the segment in both pictures, as a strand's end is a point of the outline
          const same = (q: number): boolean => m.from[2 * q] === v[0] && m.from[2 * q + 1] === v[1] && m.to[2 * q] === v[2] && m.to[2 * q + 1] === v[3];
          if (same(s) || same(s + 1)) continue;
          const ts = touchTimes(
            [m.from[2 * s], m.from[2 * s + 1], m.to[2 * s], m.to[2 * s + 1]],
            [m.from[2 * s + 2], m.from[2 * s + 3], m.to[2 * s + 2], m.to[2 * s + 3]], v);
          if (ts.length && (!best || ts[0] < best.t)) best = { t: ts[0], line: li, point: p, onLine: lj, segment: s };
        }
      }
    }
  });
  return best;
}

/**
 * The most a polyline turns between two of its segments, in turns: the
 * directions of the segments are followed along it, and the result is the
 * spread of the angle. Segments shorter than `tiny` are passed over.
 *
 * A segment whose ends move in straight lines turns by less than half a
 * turn unless it shrinks to a point. So a move in k straight pieces, in
 * which no segment shrinks to a point and no two neighbouring segments fold
 * onto each other, changes the angle between two segments of a line by less
 * than k turns. A line that turns `a` between two of its segments at the
 * start and nowhere more than `b` at the end therefore needs k > a − b.
 */
export function turning(xy: ArrayLike<number>, tiny = 1e-6): number {
  const n = xy.length / 2;
  let lo = 0, hi = 0, sum = 0, before = NaN;
  for (let i = 0; i + 1 < n; i++) {
    const x = xy[2 * i + 2] - xy[2 * i], y = xy[2 * i + 3] - xy[2 * i + 1];
    if (Math.hypot(x, y) < tiny) continue;
    const dir = Math.atan2(y, x);
    if (!Number.isNaN(before)) {
      const d = dir - before;
      sum += d - 2 * Math.PI * Math.round(d / (2 * Math.PI));
      lo = Math.min(lo, sum); hi = Math.max(hi, sum);
    }
    before = dir;
  }
  return (hi - lo) / (2 * Math.PI);
}
