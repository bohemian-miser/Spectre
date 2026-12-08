/**
 * A motion found by a tightening flow on the polylines alone, with no
 * triangulation. Inside the fixed hexagon the strands start where the
 * cluster's mesh carries them (W) and are moved to the metatile's cubics (M)
 * in small steps. Every step moves each interior point by
 *
 *   h * ( a * (mean of its neighbours - itself)
 *       + b * (its target on the cubic - itself)
 *       + e * (half the difference of its two segment lengths) * tangent )
 *
 * and is kept only if `firstContact` finds no touch for the step and no
 * point is nearer to a segment than a floor; otherwise h is halved. The
 * pictures kept are the hexagon-frame pictures Z_0 = W, ..., Z_K = M.
 *
 *  - `buildTwoStage`: the mesh carries the lines over t in [0, 0.5], then Z_k
 *    inside the hexagon. Outline progress g(t) = min(1, 2t).
 *  - `build`: the outline moves throughout, g(t) = t. The picture at t_k is
 *    Z at flow progress t_k drawn at mesh time t_k: each point of it keeps its
 *    weights in the fan triangle of the t = 1 mesh that holds it.
 */
import type { MorphCluster } from '../../cluster';
import { linePoint, lineShape, sidesApart, type LineShape } from '../../curves';
import { carryLine } from '../carried';
import { firstContact, type Moving } from '../certificate';
import type { Motion } from '../motion';

export const about = 'The strands relax and pull taut toward their arcs as one string while the outline moves; circuits shrink and fade riding the mesh, and the strands start tightening once they are gone.';

export interface FlowParams {
  /** Neighbour-mean rate a(rho) = lap * (1 - rho). */
  readonly lap: number;
  /** Pull-to-target rate b(rho) = pull0 + pull1 * rho^2. */
  readonly pull0: number; readonly pull1: number;
  /** Spacing term rate. */
  readonly space: number;
  /** The distance floor, as a share of the smaller least distance of W and of M. */
  readonly floor: number;
  /** Unused. */
  readonly samples: number;
  /** The most flow progress one step may take. */
  readonly maxStep: number;
  /** Each carried segment is split into this many parts before the flow. */
  readonly split: number;
  /** Smooth the difference from the target instead of the positions. */
  readonly diff: boolean;
  /** 0: the whole string tightens at once. Up to 1: tension starts at the two ends and travels inward. */
  readonly reel: number;
}

export const DEFAULTS: FlowParams = { lap: 1000, pull0: 0.5, pull1: 30, space: 3, floor: 0.3, samples: 200, maxStep: 0.02, split: 1, diff: true, reel: 0 };

/** Circuits are drawn until this much of the morph (flow progress and time) has passed. */
export const FADE_END = 1 / 3;

/** A circuit in the hexagon frame a share u (0 to 1) of the way through its fade: shrunk about its centroid, to a tenth of its size at u = 1. */
function loopAt(l: Float64Array, u: number, amount = 0.9): Float64Array {
  const n = l.length / 2;
  let cx = 0, cy = 0;
  for (let i = 0; i < n - 1; i++) { cx += l[2 * i]; cy += l[2 * i + 1]; }
  cx /= n - 1; cy /= n - 1;
  const k = 1 - amount * Math.min(1, u);
  const out = new Float64Array(l.length);
  for (let i = 0; i < n; i++) { out[2 * i] = cx + k * (l[2 * i] - cx); out[2 * i + 1] = cy + k * (l[2 * i + 1] - cy); }
  out[2 * n - 2] = out[0]; out[2 * n - 1] = out[1];
  return out;
}

/**
 * How far each circuit may shrink about its centroid (0 to 0.9) without touching a strand, another circuit
 * or the outline. The shrink is a straight move of every point in the hexagon frame, so `firstContact` settles
 * it exactly; a circuit that is touched is shrunk less (halved, then not at all) and the test is run again.
 */
function loopShrinks(p: Prob): number[] {
  const amount = p.loops.map(() => 0.9);
  const ns = p.W.length;
  for (let round = 0; round < 12; round++) {
    const lines: Moving[] = [
      ...p.W.map((w) => ({ from: w, to: w })),
      ...p.loops.map((l, i) => ({ from: l.mesh, to: loopAt(l.mesh, 1, amount[i]) })),
      ...p.hex.map((x) => ({ from: x, to: x })),
    ];
    const hit = firstContact(lines);
    if (!hit) return amount;
    let changed = false;
    for (const li of [hit.line, hit.onLine]) {
      const i = li - ns;
      if (i >= 0 && i < amount.length && amount[i] > 0) { amount[i] = amount[i] < 0.05 ? 0 : amount[i] / 2; changed = true; }
    }
    if (!changed) throw new Error(`a circuit-free touch in the mesh picture: line ${hit.line} point ${hit.point} on line ${hit.onLine} segment ${hit.segment}`);
  }
  return amount.map(() => 0);
}

export interface Prob {
  readonly c: MorphCluster;
  /** Per strand: the t = 0 points (with the carried cuts), the mesh picture W, the exact metatile picture M. */
  readonly from: Float64Array[]; readonly W: Float64Array[]; readonly M: Float64Array[];
  readonly shapes: LineShape[];
  readonly tau0: Float64Array[];
  readonly hex: Float64Array[];
  readonly loops: { readonly from: Float64Array; readonly mesh: Float64Array }[];
}

export function prepare(c: MorphCluster, split = 1): Prob {
  const F = c.from, T = c.to;
  const flat: number[] = [], sideOf: number[] = [];
  c.crossings.forEach((list, J) => list.forEach((v) => { flat.push(v); sideOf.push(J); }));
  let cx = 0, cy = 0;
  for (const v of c.corners) { cx += T[2 * v] / 6; cy += T[2 * v + 1] / 6; }
  const normal = (J: number): [number, number] => {
    const a = c.corners[J], b = c.corners[(J + 1) % 6];
    const x = cx - (T[2 * a] + T[2 * b]) / 2, y = cy - (T[2 * a + 1] + T[2 * b + 1]) / 2, len = Math.hypot(x, y);
    return [x / len, y / len];
  };
  const from: Float64Array[] = [], W: Float64Array[] = [], M: Float64Array[] = [], shapes: LineShape[] = [], tau0: Float64Array[] = [];
  const pt = [0, 0];
  for (const s of c.strands) {
    const k = carryLine(c, s);
    const va = flat[s.ends!.p], vb = flat[s.ends!.q], Ja = sideOf[s.ends!.p], Jb = sideOf[s.ends!.q];
    const na = normal(Ja), nb = normal(Jb);
    const big = lineShape(T[2 * va], T[2 * va + 1], T[2 * vb], T[2 * vb + 1], na[0], na[1], nb[0], nb[1], sidesApart(Ja, Jb));
    const n = k.from.length / 2;
    const f = Float64Array.from(k.from), w = Float64Array.from(k.mesh), m = new Float64Array(2 * n), tau = new Float64Array(n);
    f[0] = F[2 * va]; f[1] = F[2 * va + 1]; f[2 * n - 2] = F[2 * vb]; f[2 * n - 1] = F[2 * vb + 1];
    w[0] = T[2 * va]; w[1] = T[2 * va + 1]; w[2 * n - 2] = T[2 * vb]; w[2 * n - 1] = T[2 * vb + 1];
    tau[n - 1] = 1;
    for (let i = 1; i < n - 1; i++) {
      const j = k.source[i], u = k.share[i];
      tau[i] = s.along![j] + (s.along![j + 1] - s.along![j]) * u;
      linePoint(big, tau[i], pt, 0);
      m[2 * i] = pt[0]; m[2 * i + 1] = pt[1];
    }
    m[0] = w[0]; m[1] = w[1]; m[2 * n - 2] = w[2 * n - 2]; m[2 * n - 1] = w[2 * n - 1];
    if (split === 1) { from.push(f); W.push(w); M.push(m); shapes.push(big); tau0.push(tau); continue; }
    // more points: split every segment into `split` equal parts of the same carried segment
    const n2 = (n - 1) * split + 1;
    const f2 = new Float64Array(2 * n2), w2 = new Float64Array(2 * n2), m2 = new Float64Array(2 * n2), tau2 = new Float64Array(n2);
    for (let i = 0; i < n2; i++) {
      const j = Math.min(n - 2, Math.floor(i / split)), u = i === n2 - 1 ? 1 : (i - j * split) / split;
      for (let d = 0; d < 2; d++) {
        f2[2 * i + d] = f[2 * j + d] + (f[2 * j + 2 + d] - f[2 * j + d]) * u;
        w2[2 * i + d] = w[2 * j + d] + (w[2 * j + 2 + d] - w[2 * j + d]) * u;
      }
      tau2[i] = tau[j] + (tau[j + 1] - tau[j]) * u;
      if (i > 0 && i < n2 - 1) { linePoint(big, tau2[i], pt, 0); m2[2 * i] = pt[0]; m2[2 * i + 1] = pt[1]; }
    }
    for (const [arr, src] of [[f2, f], [w2, w], [m2, m]] as const) {
      arr[0] = src[0]; arr[1] = src[1]; arr[2 * n2 - 2] = src[2 * n - 2]; arr[2 * n2 - 1] = src[2 * n - 1];
    }
    from.push(f2); W.push(w2); M.push(m2); shapes.push(big); tau0.push(tau2);
  }
  const loops = c.loops.map((l) => {
    const k = carryLine(c, l), n = k.from.length;
    const f = Float64Array.from(k.from), m = Float64Array.from(k.mesh);
    f[n - 2] = f[0]; f[n - 1] = f[1]; m[n - 2] = m[0]; m[n - 1] = m[1];
    return { from: f, mesh: m };
  });
  const hex = c.sides.map((side) => Float64Array.from(side.flatMap((v) => [T[2 * v], T[2 * v + 1]])));
  return { c, from, W, M, shapes, tau0, hex, loops };
}

// ---- distances ----

/**
 * The least distance from an interior point of a line to a segment of
 * another part of the picture (its own segments but the two it is on, the
 * hexagon's sides, other lines), looking no farther than `cap`; stops early
 * when one is below `stop`. Infinity if none within `cap`.
 */
function gap(lines: readonly Float64Array[], hex: readonly Float64Array[], cap: number, stop: number): number {
  const segs: { li: number; s: number; xy: Float64Array }[] = [];
  const all = [...lines, ...hex];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  all.forEach((xy, li) => {
    for (let i = 0; i < xy.length; i += 2) { minX = Math.min(minX, xy[i]); minY = Math.min(minY, xy[i + 1]); maxX = Math.max(maxX, xy[i]); maxY = Math.max(maxY, xy[i + 1]); }
    for (let s = 0; s + 1 < xy.length / 2; s++) segs.push({ li: li < lines.length ? li : -1, s, xy });
  });
  const cell = Math.max(cap, Math.max(maxX - minX, maxY - minY) / 150), W = 1 << 15;
  const grid = new Map<number, number[]>();
  segs.forEach((g, id) => {
    const { xy, s } = g;
    const x0 = Math.floor((Math.min(xy[2 * s], xy[2 * s + 2]) - minX) / cell), x1 = Math.floor((Math.max(xy[2 * s], xy[2 * s + 2]) - minX) / cell);
    const y0 = Math.floor((Math.min(xy[2 * s + 1], xy[2 * s + 3]) - minY) / cell), y1 = Math.floor((Math.max(xy[2 * s + 1], xy[2 * s + 3]) - minY) / cell);
    for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) {
      const k = gx * W + gy;
      const list = grid.get(k);
      if (list) list.push(id); else grid.set(k, [id]);
    }
  });
  const cums = lines.map((xy) => {
    const c = new Float64Array(xy.length / 2);
    for (let j = 1; j < c.length; j++) c[j] = c[j - 1] + Math.hypot(xy[2 * j] - xy[2 * j - 2], xy[2 * j + 1] - xy[2 * j - 1]);
    return c;
  });
  let best = Infinity;
  const seen = new Set<number>();
  for (let li = 0; li < lines.length; li++) {
    const xy = lines[li], n = xy.length / 2;
    const closed = n > 2 && xy[0] === xy[2 * n - 2] && xy[1] === xy[2 * n - 1];
    const lo = closed ? 0 : 1, hi = n - 1;
    for (let p = lo; p < hi; p++) {
      const x = xy[2 * p], y = xy[2 * p + 1];
      const gx0 = Math.floor((x - cap - minX) / cell), gx1 = Math.floor((x + cap - minX) / cell);
      const gy0 = Math.floor((y - cap - minY) / cell), gy1 = Math.floor((y + cap - minY) / cell);
      seen.clear();
      for (let gx = gx0; gx <= gx1; gx++) for (let gy = gy0; gy <= gy1; gy++) {
        const list = grid.get(gx * W + gy);
        if (!list) continue;
        for (const id of list) {
          if (seen.has(id)) continue;
          seen.add(id);
          const g = segs[id];
          if (g.li === li && (g.s === p - 1 || g.s === p)) continue;
          const s = g.s, ax = g.xy[2 * s], ay = g.xy[2 * s + 1], bx = g.xy[2 * s + 2], by = g.xy[2 * s + 3];
          const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
          const u = len > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len)) : 0;
          const d = Math.hypot(x - ax - dx * u, y - ay - dy * u);
          if (g.li === li) {
            // another stretch of the same line only counts when the way along the line is longer than the
            // way across, so that neighbouring points and tiny segments do not set the distance
            const c = cums[li];
            const a1 = Math.abs(c[s] - c[p]), a2 = Math.abs(c[s + 1] - c[p]);
            const arc = closed ? Math.min(a1, a2, c[n - 1] - Math.max(a1, a2)) : Math.min(a1, a2);
            if (arc <= 1.25 * d) continue;
          }
          if (d < best) { best = d; lastPair.a = li; lastPair.b = g.li; lastPair.p = p; lastPair.s = g.s; lastPair.d = d; if (best < stop) return best; }
        }
      }
    }
  }
  return best;
}

/** The least such distance, searching outward from a few segment lengths. */
function leastGap(lines: readonly Float64Array[], hex: readonly Float64Array[]): number {
  let total = 0, count = 0;
  for (const xy of lines) for (let i = 0; i + 3 < xy.length; i += 2) { total += Math.hypot(xy[i + 2] - xy[i], xy[i + 3] - xy[i + 1]); count++; }
  let cap = Math.max(1e-6, (2 * total) / Math.max(1, count));
  for (let k = 0; k < 20; k++, cap *= 2) {
    const g = gap(lines, hex, cap, 0);
    if (g < cap) return g;
  }
  return gap(lines, hex, cap, 0);
}

// ---- the flow ----

export interface Flow {
  /** Flow progress of each picture (0 to 1), and the picture per strand. */
  readonly rho: number[];
  readonly pics: Float64Array[][];
  readonly floor: number;
  /** Set when h underflowed: the progress where it stopped. */
  readonly stuck: number | null;
  readonly steps: number; readonly rejected: number;
}

const smooth = (x: number, a: number, b: number): number => { const u = Math.max(0, Math.min(1, (x - a) / (b - a))); return u * u * (3 - 2 * u); };

/**
 * One backward-Euler step of the neighbour-mean term with the other terms as
 * the right-hand side: (1 + ha) q_j - ha/2 (q_{j-1} + q_{j+1}) = p_j + h f_j,
 * with the two ends fixed. A tridiagonal solve, so a large ha is stable.
 */
function implicitStep(xy: Float64Array, f: Float64Array, h: number, a: number): Float64Array<ArrayBuffer> {
  const n = xy.length / 2, out = new Float64Array(xy);
  if (n < 3) return out;
  const m = n - 2, d = 1 + h * a, o = -0.5 * h * a;
  const cp = new Float64Array(m), xs = new Float64Array(m), ys = new Float64Array(m);
  for (let k = 0; k < m; k++) {
    const j = k + 1;
    let rx = xy[2 * j] + h * f[2 * j], ry = xy[2 * j + 1] + h * f[2 * j + 1];
    if (k === 0) { rx -= o * xy[0]; ry -= o * xy[1]; }
    if (k === m - 1) { rx -= o * xy[2 * n - 2]; ry -= o * xy[2 * n - 1]; }
    const den = k === 0 ? d : d - o * cp[k - 1];
    cp[k] = o / den;
    xs[k] = (rx - (k === 0 ? 0 : o * xs[k - 1])) / den;
    ys[k] = (ry - (k === 0 ? 0 : o * ys[k - 1])) / den;
  }
  for (let k = m - 2; k >= 0; k--) { xs[k] -= cp[k] * xs[k + 1]; ys[k] -= cp[k] * ys[k + 1]; }
  for (let k = 0; k < m; k++) { out[2 * (k + 1)] = xs[k]; out[2 * (k + 1) + 1] = ys[k]; }
  return out;
}

/**
 * The same step for the difference d = x - m from a target m: d moves toward
 * its neighbours' mean at rate a and toward 0 at rate b, backward Euler, and
 * the result is m + d.
 */
function implicitDiff(xy: Float64Array, m: Float64Array, h: number, a: number, b: number, reach?: Float64Array): Float64Array<ArrayBuffer> {
  const n = xy.length / 2, out = new Float64Array(xy);
  if (n < 3) return out;
  // the smoothing acts on the difference as a function of length along the target's polyline, with the same
  // reach as the index-space form has on evenly spaced points
  const len = new Float64Array(n - 1);
  let tot = 0;
  for (let j = 0; j + 1 < n; j++) { len[j] = Math.max(1e-12, Math.hypot(m[2 * j + 2] - m[2 * j], m[2 * j + 3] - m[2 * j + 1])); tot += len[j]; }
  const kappa = (a * (tot / (n - 1)) ** 2) / 2;
  const M = n - 2;
  const lo = new Float64Array(M), up = new Float64Array(M), dg = new Float64Array(M);
  for (let k = 0; k < M; k++) {
    const j = k + 1, l0 = len[j - 1], l1 = len[j], w = (2 * h * kappa) / (l0 + l1);
    const rr = reach ? reach[j] : 1;
    lo[k] = -w * rr / l0; up[k] = -w * rr / l1; dg[k] = 1 + h * b * rr - lo[k] - up[k];
  }
  const cp = new Float64Array(M), xs = new Float64Array(M), ys = new Float64Array(M);
  for (let k = 0; k < M; k++) {
    const j = k + 1;
    const rx = xy[2 * j] - m[2 * j], ry = xy[2 * j + 1] - m[2 * j + 1];
    const den = k === 0 ? dg[k] : dg[k] - lo[k] * cp[k - 1];
    cp[k] = up[k] / den;
    xs[k] = (rx - (k === 0 ? 0 : lo[k] * xs[k - 1])) / den;
    ys[k] = (ry - (k === 0 ? 0 : lo[k] * ys[k - 1])) / den;
  }
  for (let k = M - 2; k >= 0; k--) { xs[k] -= cp[k] * xs[k + 1]; ys[k] -= cp[k] * ys[k + 1]; }
  for (let k = 0; k < M; k++) { out[2 * (k + 1)] = m[2 * (k + 1)] + xs[k]; out[2 * (k + 1) + 1] = m[2 * (k + 1) + 1] + ys[k]; }
  return out;
}

export function runFlow(p: Prob, prm: FlowParams, withLoops = false): Flow {
  // circuits shrink about their centroids and are obstacles while they are drawn (flow progress below FADE_END)
  const loopsAt = (r: number): Float64Array[] => (withLoops && r < FADE_END ? p.loops.map((l) => loopAt(l.mesh, r / FADE_END)) : []);
  const moving = (a: Float64Array[], b: Float64Array[], r: number, h: number): Moving[] => {
    const l0 = loopsAt(r), l1 = loopsAt(r + h);
    return [...a.map((f, i) => ({ from: f, to: b[i] })), ...p.hex.map((x) => ({ from: x, to: x })), ...l0.map((l, i) => ({ from: l, to: l1.length ? l1[i] : l }))];
  };
  const near = (a: Float64Array[], r: number, cap: number, stop: number): number => gap([...a, ...loopsAt(r)], p.hex, cap, stop);
  const floor = prm.floor * Math.min(leastGap([...p.W, ...(withLoops ? p.loops.map((l) => l.mesh) : [])], p.hex), leastGap(p.M, p.hex));
  let P = p.W.map((w) => Float64Array.from(w));
  const rho: number[] = [0], pics: Float64Array[][] = [P.map((x) => Float64Array.from(x))];
  const pt = [0, 0];
  const share = new Float64Array(p.W.length).fill(1);
  let r = 0, h = prm.maxStep / 4, steps = 0, rejected = 0, stuck: number | null = null;
  while (r < 1) {
    const a = prm.lap * (1 - r), b = prm.pull0 + prm.pull1 * r * r, e = prm.space;
    const hmax = Math.min(prm.maxStep, 0.35 / (b + e));
    h = Math.min(h, hmax);
    // each point is pulled to the cubic at its share of the strand's length so far, which turns into
    // its share on M (tau0) as the flow ends
    const kap = smooth(r, 0.5, 0.95);
    const vel = P.map((xy, i) => {
      const n = xy.length / 2, v = new Float64Array(xy.length);
      const cum = new Float64Array(n);
      for (let j = 1; j < n; j++) cum[j] = cum[j - 1] + Math.hypot(xy[2 * j] - xy[2 * j - 2], xy[2 * j + 1] - xy[2 * j - 1]);
      let seg = 0;
      for (let j = 1; j < n - 1; j++) {
        const x = xy[2 * j], y = xy[2 * j + 1];
        const share = (1 - kap) * (cum[j] / cum[n - 1]) + kap * p.tau0[i][j];
        linePoint(p.shapes[i], share, pt, 0);
        const want = ((1 - kap) * (j / (n - 1)) + kap * p.tau0[i][j]) * cum[n - 1];
        while (seg < n - 2 && cum[seg + 1] < want) seg++;
        const l = cum[seg + 1] - cum[seg], u = l > 0 ? (want - cum[seg]) / l : 0;
        const ex = xy[2 * seg] + (xy[2 * seg + 2] - xy[2 * seg]) * u, ey = xy[2 * seg + 1] + (xy[2 * seg + 3] - xy[2 * seg + 1]) * u;
        v[2 * j] = b * (pt[0] - x) + e * (ex - x);
        v[2 * j + 1] = b * (pt[1] - y) + e * (ey - y);
      }
      return v;
    });
    // with `reel`, the tension reaches a point later the farther along the string it is from the nearer end
    const reachAt = (n: number, at: number): Float64Array | undefined => {
      if (!(prm.reel > 0)) return undefined;
      const out = new Float64Array(n);
      for (let j = 0; j < n; j++) out[j] = smooth(at, 0.6 * prm.reel * (Math.min(j, n - 1 - j) / ((n - 1) / 2)), 0.6 * prm.reel * (Math.min(j, n - 1 - j) / ((n - 1) / 2)) + 0.4);
      return out;
    };
    // the slide toward the even share becomes complete as the flow ends
    const settle = (lam: number, at: number): number => lam + (1 - lam) * smooth(at, 0.8, 0.98);
    // the cubic at each point's share of the strand's length, slid toward its even share by `lam`
    const targetOf = (i: number, xy: Float64Array, lam: number, k: number): Float64Array => {
      const n = xy.length / 2, m = new Float64Array(xy.length);
      let tot = 0, run = 0;
      for (let j = 1; j < n; j++) tot += Math.hypot(xy[2 * j] - xy[2 * j - 2], xy[2 * j + 1] - xy[2 * j - 1]);
      m[0] = xy[0]; m[1] = xy[1]; m[2 * n - 2] = xy[2 * n - 2]; m[2 * n - 1] = xy[2 * n - 1];
      for (let j = 1; j < n - 1; j++) {
        run += Math.hypot(xy[2 * j] - xy[2 * j - 2], xy[2 * j + 1] - xy[2 * j - 1]);
        const even = (1 - k) * (j / (n - 1)) + k * p.tau0[i][j];
        linePoint(p.shapes[i], (1 - lam) * (run / tot) + lam * even, pt, 0);
        m[2 * j] = pt[0]; m[2 * j + 1] = pt[1];
      }
      return m;
    };
    for (;;) {
      // each strand has its own share of the step, cut where it is the one in the way
      const Q = prm.diff
        ? P.map((xy, i) => implicitDiff(xy, targetOf(i, xy, settle(Math.min(1, h * share[i] * e), r + h), kap), h * share[i], a, b, reachAt(xy.length / 2, r + h)))
        : P.map((xy, i) => implicitStep(xy, vel[i], h * share[i], a));
      const hit = firstContact(moving(P, Q, r, h));
      let bad: number[] = [];
      if (hit) bad = [hit.line, hit.onLine];
      else if (near(Q, r + h, floor, floor) < floor) bad = [lastPair.a, lastPair.b];
      if (!bad.length) {
        P = Q; r += h; steps++;
        rho.push(Math.min(r, 1)); pics.push(Q.map((x) => Float64Array.from(x)));
        h *= 1.4;
        for (let i = 0; i < share.length; i++) share[i] = Math.min(1, share[i] * 2);
        break;
      }
      rejected++;
      const strands = bad.filter((i) => i >= 0 && i < P.length);
      if (strands.length && strands.some((i) => share[i] > 1e-4)) for (const i of strands) share[i] /= 4;
      else { h /= 2; share.fill(1); }
      if (h < 1e-9) {
        stuck = r;
        lastWhy.value = { pair: { ...lastPair }, bad, contact: hit, floor, gapNow: near(P, r, floor, 0), pairNow: { ...lastPair }, W: p.W[lastPair.a]?.slice(2 * lastPair.p, 2 * lastPair.p + 2), nW: p.W[lastPair.a]?.length };
        break;
      }
    }
    if (stuck !== null) break;
  }
  return { rho, pics, floor, stuck, steps, rejected };
}

// ---- two stages ----

const hexMoving = (hex: readonly Float64Array[]): Moving[] => hex.map((h) => ({ from: h, to: h }));

function displacement(a: Float64Array[], b: Float64Array[]): number {
  let d = 0;
  for (let i = 0; i < a.length; i++) for (let k = 0; k < a[i].length; k += 2) d += Math.hypot(a[i][k] - b[i][k], a[i][k + 1] - b[i][k + 1]);
  return d;
}

/** What `buildTwoStage` and `build` leave behind for the debugging scripts. */
export interface Note { stuck: number | null; steps: number; rejected: number; floor: number; recorded: number; lastToMOk: boolean; uncertified?: number[] }
export const lastPair = { a: -1, b: -1, p: -1, s: -1, d: 0 };
export const lastWhy: { value: unknown } = { value: null };
export const lastNote: { value: Note | null } = { value: null };

function appendM(p: Prob, fl: Flow): { rho: number[]; pics: Float64Array[][]; ok: boolean } {
  const last = fl.pics[fl.pics.length - 1];
  const ok = firstContact([...last.map((f, i) => ({ from: f, to: p.M[i] })), ...hexMoving(p.hex)]) === null;
  const rho = fl.rho.slice(), pics = fl.pics.slice();
  // the exact M, as the last picture
  rho[rho.length - 1] = Math.min(rho[rho.length - 1], 1 - 1e-6);
  rho.push(1); pics.push(p.M);
  return { rho, pics, ok };
}

function sidesAt(c: MorphCluster, g: number): Float64Array[] {
  return c.sides.map((side) => Float64Array.from(side.flatMap((v) => [(1 - g) * c.from[2 * v] + g * c.to[2 * v], (1 - g) * c.from[2 * v + 1] + g * c.to[2 * v + 1]])));
}

export function buildTwoStage(c: MorphCluster, prm: FlowParams = DEFAULTS): Motion {
  const p = prepare(c, prm.split);
  const fl = runFlow(p, prm);
  const { pics, ok } = appendM(p, fl);
  lastNote.value = { stuck: fl.stuck, steps: fl.steps, rejected: fl.rejected, floor: fl.floor, recorded: pics.length, lastToMOk: ok };
  const piece = (a: Float64Array[], b: Float64Array[]): boolean =>
    firstContact([...a.map((f, i) => ({ from: f, to: b[i] })), ...hexMoving(p.hex)]) === null && gap(a, p.hex, fl.floor, fl.floor) >= fl.floor && gap(b, p.hex, fl.floor, fl.floor) >= fl.floor;
  // keep a picture when the straight piece across it would not do; look at the farthest piece that does
  const keep = [0];
  let cap = 0;
  const total = pics.slice(1).reduce((s, q, k) => s + displacement(pics[k], q), 0);
  cap = total / 12;
  while (keep[keep.length - 1] < pics.length - 1) {
    const a = keep[keep.length - 1];
    let best = a + 1;
    let d = 0;
    for (let b = a + 1; b < pics.length; b++) {
      d += displacement(pics[b - 1], pics[b]);
      if (d > cap && b > a + 1) break;
      if (piece(pics[a], pics[b])) best = b;
    }
    keep.push(best);
  }
  const Z = keep.map((k) => pics[k]);
  // times: the first piece takes half; the rest by distance travelled
  const times = [0, 0.5];
  const cum = [0];
  for (let k = 1; k < Z.length; k++) cum.push(cum[k - 1] + displacement(Z[k - 1], Z[k]));
  for (let k = 1; k < Z.length; k++) times.push(0.5 + (0.5 * cum[k]) / cum[Z.length - 1]);
  times[times.length - 1] = 1;
  const from = sidesAt(c, 0), to = sidesAt(c, 1);
  const knots = times.length;
  return {
    name: 'flow, two stages',
    times,
    strands: p.from.map((f, i) => [f, ...Z.map((z) => z[i])]),
    loops: p.loops.map((l) => [l.from, ...Array.from({ length: knots - 1 }, () => l.mesh)]),
    outline: from.map((f, J) => [f, ...Array.from({ length: knots - 1 }, () => to[J])]),
    fade: [1, ...Array.from({ length: knots - 1 }, () => 0)],
  };
}

// ---- pull-back ----

class Locator {
  private readonly tris: Uint32Array;
  private readonly T: Float64Array; private readonly F: Float64Array;
  private readonly minX: number; private readonly minY: number; private readonly cell: number;
  private readonly grid = new Map<number, number[]>();
  private readonly edgeGrid = new Map<number, number[]>();
  private readonly edges: number[] = [];
  private readonly W = 1 << 15;
  constructor(c: MorphCluster) {
    this.tris = c.tris; this.T = c.to; this.F = c.from;
    const T = c.to;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < T.length; i += 2) { minX = Math.min(minX, T[i]); maxX = Math.max(maxX, T[i]); minY = Math.min(minY, T[i + 1]); maxY = Math.max(maxY, T[i + 1]); }
    this.minX = minX; this.minY = minY;
    const nt = c.tris.length / 3;
    this.cell = Math.max(maxX - minX, maxY - minY) / Math.max(1, Math.sqrt(nt));
    const have = new Set<number>();
    const N = T.length / 2;
    for (let t = 0; t < nt; t++) {
      const v = [c.tris[3 * t], c.tris[3 * t + 1], c.tris[3 * t + 2]];
      this.put(this.grid, v, t);
      for (let k = 0; k < 3; k++) {
        const a = v[k], b = v[(k + 1) % 3], key = Math.min(a, b) * N + Math.max(a, b);
        if (have.has(key)) continue;
        have.add(key);
        const id = this.edges.length / 2;
        this.edges.push(a, b);
        this.put(this.edgeGrid, [a, b], id);
      }
    }
  }
  private put(grid: Map<number, number[]>, vs: number[], id: number): void {
    const T = this.T;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const v of vs) { x0 = Math.min(x0, T[2 * v]); x1 = Math.max(x1, T[2 * v]); y0 = Math.min(y0, T[2 * v + 1]); y1 = Math.max(y1, T[2 * v + 1]); }
    const gx0 = Math.floor((x0 - this.minX) / this.cell), gx1 = Math.floor((x1 - this.minX) / this.cell);
    const gy0 = Math.floor((y0 - this.minY) / this.cell), gy1 = Math.floor((y1 - this.minY) / this.cell);
    for (let gx = gx0; gx <= gx1; gx++) for (let gy = gy0; gy <= gy1; gy++) {
      const k = gx * this.W + gy, l = grid.get(k);
      if (l) l.push(id); else grid.set(k, [id]);
    }
  }
  /** The triangle holding (x, y) at t = 1 and its weights: out = [tri, w0, w1, w2]. */
  locate(x: number, y: number, out: number[]): void {
    const T = this.T;
    const cand = this.grid.get(Math.floor((x - this.minX) / this.cell) * this.W + Math.floor((y - this.minY) / this.cell));
    let best = -Infinity;
    const test = (t: number): void => {
      const a = this.tris[3 * t], b = this.tris[3 * t + 1], c = this.tris[3 * t + 2];
      const ax = T[2 * a], ay = T[2 * a + 1], bx = T[2 * b], by = T[2 * b + 1], cx = T[2 * c], cy = T[2 * c + 1];
      const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      const w0 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / den, w1 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / den, w2 = 1 - w0 - w1;
      const m = Math.min(w0, w1, w2);
      if (m > best) { best = m; out[0] = t; out[1] = w0; out[2] = w1; out[3] = w2; }
    };
    if (cand) for (const t of cand) test(t);
    if (best < -1e-9) for (let t = 0; t < this.tris.length / 3; t++) test(t);
  }
  /** Shares in (0, 1) of segment pq at which it crosses an edge of the t = 1 mesh. */
  cuts(px: number, py: number, qx: number, qy: number): number[] {
    const T = this.T, us: number[] = [];
    const gx0 = Math.floor((Math.min(px, qx) - this.minX) / this.cell), gx1 = Math.floor((Math.max(px, qx) - this.minX) / this.cell);
    const gy0 = Math.floor((Math.min(py, qy) - this.minY) / this.cell), gy1 = Math.floor((Math.max(py, qy) - this.minY) / this.cell);
    const seen = new Set<number>();
    const dx = qx - px, dy = qy - py;
    for (let gx = gx0; gx <= gx1; gx++) for (let gy = gy0; gy <= gy1; gy++) {
      const l = this.edgeGrid.get(gx * this.W + gy);
      if (!l) continue;
      for (const id of l) {
        if (seen.has(id)) continue;
        seen.add(id);
        const a = this.edges[2 * id], b = this.edges[2 * id + 1];
        const ox = T[2 * a], oy = T[2 * a + 1], ex = T[2 * b] - ox, ey = T[2 * b + 1] - oy;
        const den = dx * ey - dy * ex;
        if (den === 0) continue;
        const u = ((ox - px) * ey - (oy - py) * ex) / den, w = ((ox - px) * dy - (oy - py) * dx) / den;
        if (u > 1e-9 && u < 1 - 1e-9 && w >= 0 && w <= 1) us.push(u);
      }
    }
    return us;
  }
  /** The position at time t of the point of the t = 1 mesh that `locate` gave. */
  at(loc: readonly number[], t: number, out: Float64Array, o: number): void {
    const F = this.F, T = this.T;
    let x = 0, y = 0;
    for (let k = 0; k < 3; k++) {
      const v = this.tris[3 * loc[0] + k], w = loc[1 + k];
      x += w * ((1 - t) * F[2 * v] + t * T[2 * v]); y += w * ((1 - t) * F[2 * v + 1] + t * T[2 * v + 1]);
    }
    out[o] = x; out[o + 1] = y;
  }
}

export interface PullOptions {
  /** Flow progress as a function of time. */
  readonly progress?: (t: number) => number;
  /** Knots to start from, evenly spaced. */
  readonly start?: number;
  readonly maxKnots?: number;
  /** How many evenly spaced times the shares of mesh-edge crossings are collected at. */
  readonly probes?: number;
  /** Label flow states by displacement done (default) instead of by flow progress. */
  readonly even?: boolean;
}

/**
 * The hexagon-frame picture at flow progress r: the recorded pictures on either side, mixed in a straight line.
 * Each recorded step passed `firstContact` as a straight move, so every mix along it is free of touches too, and
 * a piece between two close times can be as short as the pull-back needs.
 */
function pictureAtProgress(rho: readonly number[], pics: Float64Array[][], r: number): Float64Array[] {
  if (r <= 0) return pics[0];
  if (r >= 1) return pics[pics.length - 1];
  let lo = 0, hi = rho.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (rho[m] <= r) lo = m; else hi = m; }
  const u = rho[hi] > rho[lo] ? (r - rho[lo]) / (rho[hi] - rho[lo]) : 0;
  if (u <= 0) return pics[lo];
  if (u >= 1) return pics[hi];
  return pics[lo].map((a, i) => { const b = pics[hi][i], out = new Float64Array(a.length); for (let k = 0; k < out.length; k++) out[k] = a[k] + (b[k] - a[k]) * u; return out; });
}

export function build(c: MorphCluster, prm: FlowParams = DEFAULTS, opt: PullOptions = {}): Motion {
  const p = prepare(c, prm.split);
  const fl = runFlow(p, prm, false);
  const { rho: rho0, pics, ok } = appendM(p, fl);
  lastNote.value = { stuck: fl.stuck, steps: fl.steps, rejected: fl.rejected, floor: fl.floor, recorded: pics.length, lastToMOk: ok };
  // flow states are labelled by the share of the total (root mean square) point displacement done so far,
  // so that a state shown at an evenly spaced time moves the points at an even pace
  const rho = opt.even === false ? rho0 : [0];
  if (opt.even !== false) {
    let tot = 0;
    const cum: number[] = [0];
    for (let k = 1; k < pics.length; k++) {
      let sum = 0, cnt = 0;
      pics[k].forEach((q, i) => { const o = pics[k - 1][i]; for (let j = 0; j < q.length; j += 2) { sum += (q[j] - o[j]) ** 2 + (q[j + 1] - o[j + 1]) ** 2; cnt++; } });
      tot += Math.sqrt(sum / Math.max(1, cnt));
      cum.push(tot);
    }
    for (let k = 1; k < pics.length; k++) rho.push(tot > 0 ? Math.max(rho[k - 1] + 1e-9, cum[k] / tot) : k / (pics.length - 1));
    const top = rho[rho.length - 1];
    for (let k = 0; k < rho.length; k++) rho[k] /= top;
  }
  const loc = new Locator(c);
  // with circuits the mesh carries everything until they have faded (FADE_END); the flow starts then
  const t0 = p.loops.length ? FADE_END : 0;
  const progress = opt.progress ?? ((t: number) => Math.max(0, (t - t0) / (1 - t0)));
  const ns = p.W.length;
  const nl = p.loops.length;
  // strands, then circuits, in the hexagon frame at the flow progress of time t
  const shrink = loopShrinks(p);
  const zAt = (t: number): Float64Array[] => [...pictureAtProgress(rho, pics, progress(t)), ...p.loops.map((l, i) => loopAt(l.mesh, Math.min(1, t / FADE_END), shrink[i]))];

  // per strand and segment: the shares at which the hexagon-frame picture, at any of a fixed set of times,
  // crosses an edge of the t = 1 mesh; every knot gets points at all of them
  const probe = opt.probes ?? 12;
  const shares: number[][][] = [];
  {
    const Zs: Float64Array[][] = [];
    for (let k = 0; k <= probe; k++) Zs.push(zAt(k / probe));
    for (let i = 0; i < ns + nl; i++) {
      const n = zAt(0)[i].length / 2, per: number[][] = [];
      for (let j = 0; j + 1 < n; j++) {
        const all: number[] = [];
        for (const z of Zs) all.push(...loc.cuts(z[i][2 * j], z[i][2 * j + 1], z[i][2 * j + 2], z[i][2 * j + 3]));
        all.sort((x, y) => x - y);
        const u: number[] = [];
        for (const x of all) if (!u.length || x - u[u.length - 1] > 1e-3) u.push(x);
        per.push(u);
      }
      shares.push(per);
    }
  }
  const loc4 = [0, 0, 0, 0];
  const cache = new Map<number, Float64Array[]>();
  const strandsAtKnot = (t: number): Float64Array[] => {
    const hit = cache.get(t);
    if (hit) return hit;
    const Z = zAt(t);
    const out = Z.map((z, i) => {
      const n = z.length / 2;
      let count = n;
      for (const u of shares[i]) count += u.length;
      const xy = new Float64Array(2 * count);
      let o = 0;
      const put = (x: number, y: number): void => { loc.locate(x, y, loc4); loc.at(loc4, t, xy, o); o += 2; };
      for (let j = 0; j < n; j++) {
        put(z[2 * j], z[2 * j + 1]);
        if (j + 1 < n) for (const u of shares[i][j]) put(z[2 * j] + (z[2 * j + 2] - z[2 * j]) * u, z[2 * j + 1] + (z[2 * j + 3] - z[2 * j + 1]) * u);
      }
      if (i >= ns) { xy[2 * count - 2] = xy[0]; xy[2 * count - 1] = xy[1]; return xy; }
      // the ends are the outline's own numbers
      for (const [pos, v] of [[0, endVertex(c, i, 0)], [2 * count - 2, endVertex(c, i, 1)]] as const) {
        xy[pos] = (1 - t) * c.from[2 * v] + t * c.to[2 * v]; xy[pos + 1] = (1 - t) * c.from[2 * v + 1] + t * c.to[2 * v + 1];
      }
      if (t === 1) {
        // on M: the cubic itself at the shares' parameters
        const pt = [0, 0];
        let q = 0;
        for (let j = 0; j < n; j++) {
          if (j > 0 && j < n - 1) { xy[2 * q] = p.M[i][2 * j]; xy[2 * q + 1] = p.M[i][2 * j + 1]; }
          q++;
          if (j + 1 < n) for (const u of shares[i][j]) {
            linePoint(p.shapes[i], p.tau0[i][j] + (p.tau0[i][j + 1] - p.tau0[i][j]) * u, pt, 0);
            xy[2 * q] = pt[0]; xy[2 * q + 1] = pt[1]; q++;
          }
        }
      }
      if (t === 0) {
        const f = p.from[i];
        let q = 0;
        for (let j = 0; j < n; j++) {
          xy[2 * q] = f[2 * j]; xy[2 * q + 1] = f[2 * j + 1]; q++;
          q += shares[i][j]?.length ?? 0;
        }
        for (const [pos, v] of [[0, endVertex(c, i, 0)], [2 * count - 2, endVertex(c, i, 1)]] as const) { xy[pos] = c.from[2 * v]; xy[pos + 1] = c.from[2 * v + 1]; }
      }
      return xy;
    });
    cache.set(t, out);
    return out;
  };
  const sideCache = new Map<number, Float64Array[]>();
  const sidesFor = (t: number): Float64Array[] => { let s = sideCache.get(t); if (!s) sideCache.set(t, (s = sidesAt(c, t))); return s; };
  const fadeAt = (t: number): number => Math.max(0, 1 - t / FADE_END);
  const pieceHit = (ta: number, tb: number): ReturnType<typeof firstContact> => {
    const A = strandsAtKnot(ta), B = strandsAtKnot(tb);
    const lines: Moving[] = A.slice(0, ns).map((f, i) => ({ from: f, to: B[i] }));
    if (fadeAt(ta) > 0) for (let i = ns; i < ns + nl; i++) lines.push({ from: A[i], to: B[i] });
    const sa = sidesFor(ta), sb = sidesFor(tb);
    sa.forEach((o, J) => lines.push({ from: o, to: sb[J] }));
    return firstContact(lines);
  };
  const pieceOk = (ta: number, tb: number): boolean => pieceHit(ta, tb) === null;
  // start with evenly spaced knots; a piece that does not pass is split in the middle, with no cap on the
  // knots while a piece fails (the cap only stops splitting pieces that already pass)
  const K0 = opt.start ?? 12;
  let ts: number[] = [];
  for (let k = 0; k <= K0; k++) ts.push(k / K0);
  const memo = new Map<string, boolean>();
  const okAt = (a: number, b: number): boolean => { const key = `${a} ${b}`; let v = memo.get(key); if (v === undefined) memo.set(key, (v = pieceOk(a, b))); return v; };
  const refine = (): void => {
    for (let guard = 0; guard < 40; guard++) {
      const next: number[] = [];
      for (let k = 0; k + 1 < ts.length; k++) if (ts[k + 1] - ts[k] > 1e-5 && !okAt(ts[k], ts[k + 1])) next.push((ts[k] + ts[k + 1]) / 2);
      if (!next.length) break;
      ts = [...ts, ...next].sort((x, y) => x - y);
    }
  };
  refine();
  // A piece can fail because the hexagon-frame picture at one of its two ends crosses an edge of the t = 1 mesh
  // at a share that no knot has a point at, so the pulled-back line cuts a corner. Add the shares of the failing
  // pieces' own pictures, for every strand, and test again.
  for (let again = 0; again < 8; again++) {
    const failing: number[] = [];
    for (let k = 0; k + 1 < ts.length; k++) if (!okAt(ts[k], ts[k + 1])) failing.push(k);
    if (!failing.length) break;
    for (const k of failing) {
      for (const t of [ts[k], (ts[k] + ts[k + 1]) / 2, ts[k + 1]]) {
        const z = zAt(t);
        for (let i = 0; i < ns + nl; i++) {
          for (let j = 0; j + 1 < z[i].length / 2; j++) {
            const have = shares[i][j];
            for (const x of loc.cuts(z[i][2 * j], z[i][2 * j + 1], z[i][2 * j + 2], z[i][2 * j + 3])) if (!have.some((y) => Math.abs(y - x) < 1e-7)) have.push(x);
            have.sort((x, y) => x - y);
          }
        }
      }
    }
    cache.clear(); memo.clear();
    refine();
  }
  const strands = ts.map(strandsAtKnot);
  const bad: number[] = [];
  for (let k = 0; k + 1 < ts.length; k++) if (!okAt(ts[k], ts[k + 1])) bad.push(k);
  lastNote.value = { ...lastNote.value!, uncertified: bad };
  if (bad.length) {
    const k = bad[0], h = pieceHit(ts[k], ts[k + 1])!;
    const nm = (i: number): string => (i < ns ? `strand ${i}` : i < ns + nl ? `circuit ${i - ns}` : `side ${i - ns - nl}`);
    throw new Error(`flow, pulled back: ${bad.length} pieces do not certify; piece ${k} (t ${ts[k]} to ${ts[k + 1]}): ${nm(h.line)} point ${h.point} touches ${nm(h.onLine)} segment ${h.segment} at share ${h.t}`);
  }
  return {
    name: 'flow, pulled back',
    times: ts,
    strands: Array.from({ length: ns }, (_, i) => strands.map((s) => s[i])),
    loops: p.loops.map((_, i) => strands.map((s) => s[ns + i])),
    outline: c.sides.map((_, J) => ts.map((t) => sidesFor(t)[J])),
    fade: ts.map(fadeAt),
  };
}

function endVertex(c: MorphCluster, i: number, which: 0 | 1): number {
  const flat: number[] = [];
  c.crossings.forEach((list) => list.forEach((v) => flat.push(v)));
  const e = c.strands[i].ends!;
  return flat[which === 0 ? e.p : e.q];
}
