/**
 * Constrained Delaunay triangulation.
 *
 * Points go in by Lawson insertion (each new point splits the triangle or
 * edge that holds it, then edges are flipped until every one passes the
 * in-circle test) inside a bounding triangle. Each constraint segment that
 * is missing is then recovered by flipping the edges it crosses (Sloan,
 * 1993), and the flipped edges are made Delaunay again where they are not
 * constraints. The bounding triangle's triangles are dropped at the end.
 * The edges of the convex hull are recovered as constraints too, so the
 * triangles cover the hull exactly. No jitter is used.
 *
 * Constraint segments must meet only at shared end points. A point that
 * lies exactly on a constraint segment splits it into two constraints.
 */

const K = 1 << 21;
const key = (a: number, b: number): number => a * K + b;
const ukey = (a: number, b: number): number => (a < b ? key(a, b) : key(b, a));

export interface Triangulation {
  /** Anticlockwise index triples into the input points. */
  readonly tris: Int32Array;
}

/**
 * @param xy points, x then y each
 * @param segs constraint segments, two point indices each
 */
export function triangulate(xy: ArrayLike<number>, segs: ArrayLike<number> = []): Triangulation {
  const n = xy.length / 2;
  if (n < 3) return { tris: new Int32Array(0) };
  if (n + 3 >= K) throw new Error('cdt: too many points');
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i++) {
    x0 = Math.min(x0, xy[2 * i]); x1 = Math.max(x1, xy[2 * i]);
    y0 = Math.min(y0, xy[2 * i + 1]); y1 = Math.max(y1, xy[2 * i + 1]);
  }
  const span = Math.max(x1 - x0, y1 - y0, 1e-12), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const P: number[] = Array.from({ length: 2 * n }, (_, i) => xy[i]);
  const big = span * 1e7;
  P.push(cx - big, cy - big, cx + big, cy - big, cx, cy + big);
  const S0 = n, S1 = n + 1, S2 = n + 2;

  const orient = (a: number, b: number, c: number): number =>
    (P[2 * b] - P[2 * a]) * (P[2 * c + 1] - P[2 * a + 1]) - (P[2 * b + 1] - P[2 * a + 1]) * (P[2 * c] - P[2 * a]);
  /** > 0 when d is inside the circle through the anticlockwise triangle a, b, c. */
  const incircle = (a: number, b: number, c: number, d: number): number => {
    const adx = P[2 * a] - P[2 * d], ady = P[2 * a + 1] - P[2 * d + 1];
    const bdx = P[2 * b] - P[2 * d], bdy = P[2 * b + 1] - P[2 * d + 1];
    const cdx = P[2 * c] - P[2 * d], cdy = P[2 * c + 1] - P[2 * d + 1];
    const al = adx * adx + ady * ady, bl = bdx * bdx + bdy * bdy, cl = cdx * cdx + cdy * cdy;
    return adx * (bdy * cl - bl * cdy) - ady * (bdx * cl - bl * cdx) + al * (bdx * cdy - bdy * cdx);
  };

  /** Whether a, b, c turn anticlockwise by more than rounding: the sine of the angle at a is above 1e-8. */
  const turns = (a: number, b: number, c: number): boolean => {
    const l = Math.hypot(P[2 * b] - P[2 * a], P[2 * b + 1] - P[2 * a + 1]) * Math.hypot(P[2 * c] - P[2 * a], P[2 * c + 1] - P[2 * a + 1]);
    return orient(a, b, c) > 1e-8 * l;
  };

  const tv: number[] = [];
  const alive: boolean[] = [];
  const edge = new Map<number, number>();
  const vt: number[] = new Array(n + 3).fill(-1);
  const addTri = (a: number, b: number, c: number): number => {
    const t = alive.length;
    alive.push(true);
    tv.push(a, b, c);
    edge.set(key(a, b), t); edge.set(key(b, c), t); edge.set(key(c, a), t);
    vt[a] = t; vt[b] = t; vt[c] = t;
    return t;
  };
  const kill = (t: number): void => {
    alive[t] = false;
    const a = tv[3 * t], b = tv[3 * t + 1], c = tv[3 * t + 2];
    edge.delete(key(a, b)); edge.delete(key(b, c)); edge.delete(key(c, a));
  };
  /** The vertex of the triangle on directed edge a to b that is not a or b; -1 if there is none. */
  const apex = (a: number, b: number): number => {
    const t = edge.get(key(a, b));
    if (t === undefined) return -1;
    for (let i = 0; i < 3; i++) { const v = tv[3 * t + i]; if (v !== a && v !== b) return v; }
    return -1;
  };

  addTri(S0, S1, S2);
  let last = 0;

  const legalise = (stack: number[]): void => {
    let guard = 0;
    while (stack.length) {
      const b = stack.pop()!, a = stack.pop()!;
      if (++guard > 1e7) throw new Error('cdt: legalise does not end');
      const p = apex(a, b), d = apex(b, a);
      if (p < 0 || d < 0) continue;
      if (!(incircle(a, b, p, d) > 0)) continue;
      if (!(turns(a, d, p) && turns(d, b, p) && turns(p, a, d) && turns(b, p, d))) continue;
      kill(edge.get(key(a, b))!); kill(edge.get(key(b, a))!);
      last = addTri(a, d, p); addTri(d, b, p);
      stack.push(a, d, d, b);
    }
  };

  const locate = (p: number): number => {
    let t = alive[last] ? last : alive.lastIndexOf(true);
    for (let step = 0; step < 4 * alive.length + 10; step++) {
      let moved = false;
      for (let i = 0; i < 3; i++) {
        const a = tv[3 * t + i], b = tv[3 * t + (i + 1) % 3];
        if (orient(a, b, p) < 0) {
          const u = edge.get(key(b, a));
          if (u !== undefined) { t = u; moved = true; break; }
        }
      }
      if (!moved) return t;
    }
    for (let t2 = 0; t2 < alive.length; t2++) {
      if (!alive[t2]) continue;
      let inside = true;
      for (let i = 0; i < 3; i++) if (orient(tv[3 * t2 + i], tv[3 * t2 + (i + 1) % 3], p) < 0) inside = false;
      if (inside) return t2;
    }
    throw new Error('cdt: point outside the bounding triangle');
  };

  const alias = new Int32Array(n).map((_, i) => i);
  for (let p = 0; p < n; p++) {
    const t = locate(p);
    const v = [tv[3 * t], tv[3 * t + 1], tv[3 * t + 2]];
    const dup = v.find((q) => q < n && P[2 * q] === P[2 * p] && P[2 * q + 1] === P[2 * p + 1]);
    if (dup !== undefined) { alias[p] = dup; continue; }
    // on an edge: the point is collinear with it, to rounding
    let onEdge = -1;
    for (let i = 0; i < 3; i++) {
      const a = v[i], b = v[(i + 1) % 3];
      const len = Math.hypot(P[2 * b] - P[2 * a], P[2 * b + 1] - P[2 * a + 1]);
      if (Math.abs(orient(a, b, p)) <= 1e-13 * len * Math.max(span, len) && edge.has(key(b, a))) { onEdge = i; break; }
    }
    if (onEdge < 0) {
      kill(t);
      const stack: number[] = [];
      for (let i = 0; i < 3; i++) { const a = v[i], b = v[(i + 1) % 3]; last = addTri(a, b, p); stack.push(a, b); }
      legalise(stack);
    } else {
      const a = v[onEdge], b = v[(onEdge + 1) % 3], c = v[(onEdge + 2) % 3];
      const d = apex(b, a);
      kill(t); kill(edge.get(key(b, a))!);
      last = addTri(a, p, c); addTri(p, b, c); addTri(b, p, d); addTri(p, a, d);
      legalise([a, c, c, b, b, d, d, a]);
    }
  }

  const constrained = new Set<number>();
  const incident = (a: number): number[] => {
    const out: number[] = [];
    let t = vt[a];
    if (t < 0 || !alive[t]) t = alive.findIndex((al, i) => al && tv.slice(3 * i, 3 * i + 3).includes(a));
    const start = t;
    do {
      out.push(t);
      let i = 0;
      while (tv[3 * t + i] !== a) i++;
      const y = tv[3 * t + (i + 2) % 3];
      const u = edge.get(key(a, y));
      if (u === undefined) break;
      t = u;
    } while (t !== start && out.length < 1000);
    return out;
  };

  const flipped: number[] = [];
  const insertConstraint = (a: number, b: number): void => {
    if (a === b) return;
    if (edge.has(key(a, b)) || edge.has(key(b, a))) { constrained.add(ukey(a, b)); return; }
    // find the triangle around a whose far edge the segment crosses
    let first = -1, ex = -1, ey = -1;
    for (const t of incident(a)) {
      let i = 0;
      while (tv[3 * t + i] !== a) i++;
      const x = tv[3 * t + (i + 1) % 3], y = tv[3 * t + (i + 2) % 3];
      for (const w of [x, y]) {
        if (w < n && Math.abs(orient(a, b, w)) <= 1e-12 * Math.hypot(P[2 * b] - P[2 * a], P[2 * b + 1] - P[2 * a + 1]) * Math.max(Math.hypot(P[2 * w] - P[2 * a], P[2 * w + 1] - P[2 * a + 1]), 1e-300)
          && (P[2 * w] - P[2 * a]) * (P[2 * b] - P[2 * a]) + (P[2 * w + 1] - P[2 * a + 1]) * (P[2 * b + 1] - P[2 * a + 1]) > 0
          && Math.hypot(P[2 * w] - P[2 * a], P[2 * w + 1] - P[2 * a + 1]) < Math.hypot(P[2 * b] - P[2 * a], P[2 * b + 1] - P[2 * a + 1])) {
          insertConstraint(a, w); insertConstraint(w, b);
          return;
        }
      }
      if (orient(a, b, x) < 0 && orient(a, b, y) > 0) { first = t; ex = x; ey = y; break; }
    }
    if (first < 0) throw new Error(`cdt: cannot start constraint ${a}-${b}`);
    const crossing: number[] = [ex, ey];
    let u = ex, v = ey;
    for (let guard = 0; ; guard++) {
      if (guard > 100000) throw new Error('cdt: constraint walk does not end');
      const w = apex(v, u);
      if (w === b) break;
      if (w < 0) throw new Error('cdt: constraint leaves the triangulation');
      const o = orient(a, b, w);
      if (o === 0 && w < n) { insertConstraint(a, w); insertConstraint(w, b); return; }
      if (o > 0) { crossing.push(u, w); v = w; } else { crossing.push(w, v); u = w; }
    }
    const queue: number[] = crossing;
    const made: number[] = [];
    let guard = 0;
    while (queue.length) {
      if (++guard > 1000000) throw new Error('cdt: constraint recovery does not end');
      const u2 = queue.shift()!, v2 = queue.shift()!;
      const p = apex(u2, v2), q = apex(v2, u2);
      if (p < 0 || q < 0) continue;
      const convex = orient(p, q, u2) * orient(p, q, v2) < 0;
      if (!convex) { queue.push(u2, v2); continue; }
      kill(edge.get(key(u2, v2))!); kill(edge.get(key(v2, u2))!);
      addTri(u2, q, p); addTri(q, v2, p);
      const cross = orient(a, b, p) * orient(a, b, q) < 0 && p !== a && p !== b && q !== a && q !== b;
      if (cross) queue.push(p, q); else made.push(p, q);
    }
    constrained.add(ukey(a, b));
    flipped.push(...made);
  };

  // hull edges, so that the triangles cover the hull
  const order = Array.from({ length: n }, (_, i) => i).filter((i) => alias[i] === i)
    .sort((i, j) => P[2 * i] - P[2 * j] || P[2 * i + 1] - P[2 * j + 1]);
  const half = (idx: number[]): number[] => {
    const h: number[] = [];
    for (const i of idx) {
      while (h.length >= 2 && orient(h[h.length - 2], h[h.length - 1], i) < -1e-12 * span * span) h.pop();
      h.push(i);
    }
    return h;
  };
  const lower = half(order), upper = half([...order].reverse());
  const hull = [...lower.slice(0, -1), ...upper.slice(0, -1)];
  for (let i = 0; i < hull.length; i++) insertConstraint(hull[i], hull[(i + 1) % hull.length]);
  for (let i = 0; i < segs.length; i += 2) insertConstraint(alias[segs[i]], alias[segs[i + 1]]);

  // flipped edges that are not constraints: back to Delaunay
  for (let pass = 0; pass < 50 && flipped.length; pass++) {
    const todo = flipped.splice(0);
    for (let i = 0; i < todo.length; i += 2) {
      const a = todo[i], b = todo[i + 1];
      if (constrained.has(ukey(a, b))) continue;
      const p = apex(a, b), d = apex(b, a);
      if (p < 0 || d < 0 || !(incircle(a, b, p, d) > 0) || !(turns(a, d, p) && turns(d, b, p) && turns(p, a, d) && turns(b, p, d))) continue;
      kill(edge.get(key(a, b))!); kill(edge.get(key(b, a))!);
      addTri(a, d, p); addTri(d, b, p);
      flipped.push(a, d, d, b, b, p, p, a);
    }
  }

  // Three points on one line can end up as a triangle of area 0: flip its long edge, which is never a constraint
  for (let pass = 0; pass < 5; pass++) {
    let changed = false;
    const count = alive.length;
    for (let t = 0; t < count; t++) {
      if (!alive[t]) continue;
      for (let i = 0; i < 3; i++) {
        const u = tv[3 * t + i], v = tv[3 * t + (i + 1) % 3], m = tv[3 * t + (i + 2) % 3];
        if (u >= n || v >= n || m >= n) break;
        // m between u and v on a line
        if (turns(u, v, m) || turns(v, m, u) || turns(m, u, v) || constrained.has(ukey(u, v))) continue;
        const dx = P[2 * v] - P[2 * u], dy = P[2 * v + 1] - P[2 * u + 1];
        const l = (P[2 * m] - P[2 * u]) * dx + (P[2 * m + 1] - P[2 * u + 1]) * dy;
        if (!(l > 0 && l < dx * dx + dy * dy)) continue;
        const w = apex(v, u);
        if (w < 0 || !turns(w, v, m) || !turns(m, u, w)) continue;
        kill(t); kill(edge.get(key(v, u))!);
        addTri(w, v, m); addTri(m, u, w);
        changed = true;
        break;
      }
    }
    if (!changed) break;
  }

  const out: number[] = [];
  for (let t = 0; t < alive.length; t++) {
    if (!alive[t]) continue;
    const a = tv[3 * t], b = tv[3 * t + 1], c = tv[3 * t + 2];
    if (a >= n || b >= n || c >= n) continue;
    out.push(a, b, c);
  }
  return { tris: Int32Array.from(out) };
}
