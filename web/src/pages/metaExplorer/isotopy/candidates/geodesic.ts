/**
 * Strands pulled taut in the hyperbolic picture of the hexagon.
 *
 * Inside the fixed hexagon the strands start where the cluster's mesh carries
 * them (W) and end on the metatile's cubics (M). In between, the hexagon is
 * sent to the unit disk by (r, theta) -> (r / R(theta), theta) about its
 * centre, where R is the distance from the centre to the outline. In the
 * Poincare disk the geodesic between two boundary points is a circular arc,
 * and the geodesics of strands that do not interleave never meet.
 *
 * Three hexagon-frame stages, each kept only where `firstContact` finds no
 * touch for the piece:
 *  1. Discrete curve shortening in the hyperbolic metric (`build`): each
 *     interior point moves a fraction of the way to the hyperbolic midpoint of
 *     its two neighbours, computed on the hyperboloid.
 *  2. The points are moved along their strand to the shares they have on M.
 *  3. A straight move to M, split where a piece fails.
 * The pictures are then drawn at mesh time t as in `flow.ts` (the t = 1 mesh
 * triangle that holds each point keeps its weights), so the outline moves
 * throughout: g(t) = t. Circuits are carried by the mesh and fade out over
 * the first third; the strands start to move when they are gone.
 */
import type { MorphCluster } from '../../cluster';
import { linePoint } from '../../curves';
import { firstContact, type Moving } from '../certificate';
import type { Motion } from '../motion';
import { FADE_END, prepare, type Prob } from './flow';

export const about = 'Strands are pulled taut as round arcs in a hyperbolic picture of the hexagon, then eased onto the metatile\'s cubics.';

/** Points are kept this far (as a share of the radius) inside the disk's edge when their hyperbolic position is computed. */
const EDGE = 2e-3;

// ---- the hexagon and the disk ----

export class Disk {
  readonly cx: number; readonly cy: number;
  readonly corner: number[][];
  constructor(c: MorphCluster) {
    let cx = 0, cy = 0;
    for (const v of c.corners) { cx += c.to[2 * v] / 6; cy += c.to[2 * v + 1] / 6; }
    this.cx = cx; this.cy = cy;
    this.corner = c.corners.map((v) => [c.to[2 * v] - cx, c.to[2 * v + 1] - cy]);
  }
  /** Distance from the centre to the outline in the direction (dx, dy). */
  radius(dx: number, dy: number): number {
    let best = Infinity;
    for (let J = 0; J < 6; J++) {
      const [ax, ay] = this.corner[J], [bx, by] = this.corner[(J + 1) % 6];
      const ex = bx - ax, ey = by - ay, den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-14) continue;
      const t = (ax * ey - ay * ex) / den, u = (ax * dy - ay * dx) / den;
      if (t > 0 && u >= -1e-9 && u <= 1 + 1e-9 && t < best) best = t;
    }
    return best;
  }
  /** Hexagon point to disk point, written to out[o], out[o + 1]. */
  toDisk(x: number, y: number, out: Float64Array, o: number): void {
    const rx = x - this.cx, ry = y - this.cy, rho = Math.hypot(rx, ry);
    if (rho === 0) { out[o] = 0; out[o + 1] = 0; return; }
    const R = this.radius(rx / rho, ry / rho);
    out[o] = rx / R; out[o + 1] = ry / R;
  }
  toHex(px: number, py: number, out: Float64Array, o: number): void {
    const rho = Math.hypot(px, py);
    if (rho === 0) { out[o] = this.cx; out[o + 1] = this.cy; return; }
    const R = this.radius(px / rho, py / rho);
    out[o] = this.cx + px * R; out[o + 1] = this.cy + py * R;
  }
}

// ---- the hyperboloid model: (X0, X1, X2) with X0^2 - X1^2 - X2^2 = 1, X0 > 0 ----

function toHyper(px: number, py: number, out: Float64Array, o: number): void {
  let r2 = px * px + py * py;
  const cap = (1 - EDGE) ** 2;
  if (r2 > cap) { const s = Math.sqrt(cap / r2); px *= s; py *= s; r2 = cap; }
  const k = 1 / (1 - r2);
  out[o] = (1 + r2) * k; out[o + 1] = 2 * px * k; out[o + 2] = 2 * py * k;
}

function normalise(v: Float64Array, o: number): void {
  const n2 = v[o] * v[o] - v[o + 1] * v[o + 1] - v[o + 2] * v[o + 2];
  const k = n2 > 0 ? 1 / Math.sqrt(n2) : 1;
  v[o] *= k; v[o + 1] *= k; v[o + 2] *= k;
}

// ---- curve shortening ----

/** One Jacobi step: each interior point goes the share `a` of the way to the hyperbolic midpoint of its neighbours. */
export function shorten(X: Float64Array, a: number, Y: Float64Array): void {
  const n = X.length / 3;
  Y.set(X);
  for (let j = 1; j < n - 1; j++) {
    const o = 3 * j;
    const s0 = X[o - 3] + X[o + 3], s1 = X[o - 2] + X[o + 4], s2 = X[o - 1] + X[o + 5];
    const k = 1 / Math.sqrt(Math.max(1e-300, s0 * s0 - s1 * s1 - s2 * s2));
    Y[o] = (1 - a) * X[o] + a * s0 * k; Y[o + 1] = (1 - a) * X[o + 1] + a * s1 * k; Y[o + 2] = (1 - a) * X[o + 2] + a * s2 * k;
    normalise(Y, o);
  }
}

/** Hexagon-frame polyline of a hyperboloid polyline; the end points are given. */
export function hexOf(d: Disk, X: Float64Array, first: ArrayLike<number>, last: ArrayLike<number>): Float64Array {
  const n = X.length / 3, out = new Float64Array(2 * n);
  for (let j = 1; j < n - 1; j++) {
    const k = 1 / (1 + X[3 * j]);
    d.toHex(X[3 * j + 1] * k, X[3 * j + 2] * k, out, 2 * j);
  }
  out[0] = first[0]; out[1] = first[1]; out[2 * n - 2] = last[0]; out[2 * n - 1] = last[1];
  return out;
}

export function hyperOf(d: Disk, xy: Float64Array): Float64Array {
  const n = xy.length / 2, X = new Float64Array(3 * n), p = new Float64Array(2);
  for (let j = 0; j < n; j++) { d.toDisk(xy[2 * j], xy[2 * j + 1], p, 0); toHyper(p[0], p[1], X, 3 * j); }
  return X;
}

/** The polyline's points moved along it to the given shares (0 to 1) of its length; ends kept. */
export function resample(xy: Float64Array, shares: ArrayLike<number>, count = xy.length / 2): Float64Array {
  const n = xy.length / 2, cum = new Float64Array(n);
  for (let j = 1; j < n; j++) cum[j] = cum[j - 1] + Math.hypot(xy[2 * j] - xy[2 * j - 2], xy[2 * j + 1] - xy[2 * j - 1]);
  const out = new Float64Array(2 * count);
  let seg = 0;
  for (let j = 0; j < count; j++) {
    if (j === 0) { out[0] = xy[0]; out[1] = xy[1]; continue; }
    if (j === count - 1) { out[2 * j] = xy[2 * n - 2]; out[2 * j + 1] = xy[2 * n - 1]; continue; }
    const want = shares[j] * cum[n - 1];
    while (seg < n - 2 && cum[seg + 1] < want) seg++;
    const l = cum[seg + 1] - cum[seg], u = l > 0 ? (want - cum[seg]) / l : 0;
    out[2 * j] = xy[2 * seg] + (xy[2 * seg + 2] - xy[2 * seg]) * u;
    out[2 * j + 1] = xy[2 * seg + 1] + (xy[2 * seg + 3] - xy[2 * seg + 1]) * u;
  }
  return out;
}

const even = (n: number): Float64Array => Float64Array.from({ length: n }, (_, j) => j / (n - 1));

export function lengthShares(xy: Float64Array): Float64Array {
  const n = xy.length / 2, cum = new Float64Array(n);
  for (let j = 1; j < n; j++) cum[j] = cum[j - 1] + Math.hypot(xy[2 * j] - xy[2 * j - 2], xy[2 * j + 1] - xy[2 * j - 1]);
  for (let j = 0; j < n; j++) cum[j] /= cum[n - 1] || 1;
  return cum;
}

const lerp = (a: Float64Array, b: Float64Array, t: number): Float64Array => {
  const o = new Float64Array(a.length);
  for (let i = 0; i < o.length; i++) o[i] = (1 - t) * a[i] + t * b[i];
  return o;
};

// ---- the hexagon-frame states ----

export interface States {
  readonly pics: Float64Array[][];
  /** Index of the last curve-shortening state, of the state after the slide to M's shares. */
  readonly tight: number; readonly slid: number;
  /** The geodesics mapped back, against M: largest distance between points at the same share of length, and largest distance from a point of one to the other's polyline, in the hexagon's units. */
  readonly maxToM: number; readonly apart: number;
  readonly hexRadius: number;
  readonly rejected: number;
}

export const lastNote: { value: (States & { stepsDone: number }) | null } = { value: null };

const hexMoving = (hex: readonly Float64Array[]): Moving[] => hex.map((h) => ({ from: h, to: h }));

/** Whether the straight piece from picture A to picture B has no touch. */
function pieceOk(p: Prob, A: Float64Array[], B: Float64Array[]): boolean {
  return firstContact([...A.map((f, i) => ({ from: f, to: B[i] })), ...hexMoving(p.hex)]) === null;
}

/**
 * Pictures from `A` to `B` in which every straight piece passes: `B` is
 * tried; if the piece fails the middle is inserted, recursively. Returns the
 * pictures after A, ending with B.
 */
function bridge(p: Prob, A: Float64Array[], B: Float64Array[], depth: number, note: { rejected: number }): Float64Array[][] {
  if (depth === 0 || pieceOk(p, A, B)) return [B];
  note.rejected++;
  const mid = A.map((a, i) => lerp(a, B[i], 0.5));
  return [...bridge(p, A, mid, depth - 1, note), ...bridge(p, mid, B, depth - 1, note)];
}

export interface ShortenParams {
  /** Share of the way to the neighbours' midpoint per step. */
  readonly rate: number;
  /** Steps between two kept states, at the start. */
  readonly stride: number;
  /** Most kept states in the curve shortening. */
  readonly maxStates: number;
  /** Stop when the largest hexagon-frame move of a kept state is under this, as a share of the hexagon radius. */
  readonly tol: number;
  /** Jump to the geodesics as soon as the straight piece to them passes. */
  readonly jump: boolean;
}

export const SHORTEN: ShortenParams = { rate: 0.8, stride: 20, maxStates: 120, tol: 2e-4, jump: false };

/**
 * The geodesic of each strand, in the hexagon frame, with points at the
 * shares of M's length. In the Klein model a geodesic is the chord between its
 * two boundary points; its Poincare image is k / (1 + sqrt(1 - |k|^2)).
 */
export function geodesicTargets(p: Prob, d: Disk): Float64Array[] {
  const N = 600, dense = new Float64Array(2 * (N + 1)), a = new Float64Array(2), b = new Float64Array(2), q = new Float64Array(2);
  return p.W.map((w, i) => {
    const n = w.length;
    d.toDisk(w[0], w[1], a, 0); d.toDisk(w[n - 2], w[n - 1], b, 0);
    for (let k = 0; k <= N; k++) {
      const u = 0.5 - 0.5 * Math.cos((Math.PI * k) / N);
      const kx = a[0] + (b[0] - a[0]) * u, ky = a[1] + (b[1] - a[1]) * u;
      const s = 1 / (1 + Math.sqrt(Math.max(0, 1 - kx * kx - ky * ky)));
      q[0] = kx * s; q[1] = ky * s;
      d.toHex(q[0], q[1], dense, 2 * k);
    }
    dense[0] = w[0]; dense[1] = w[1]; dense[2 * N] = w[n - 2]; dense[2 * N + 1] = w[n - 1];
    return resample(dense, lengthShares(p.M[i]), p.M[i].length / 2);
  });
}

/** Largest distance from a point of a picture to the polyline of the same strand in another picture. */
export function farthestFrom(A: Float64Array[], B: Float64Array[]): number {
  let worst = 0;
  A.forEach((a, i) => {
    const b = B[i], m = b.length / 2;
    for (let j = 0; j < a.length; j += 2) {
      let best = Infinity;
      for (let k = 0; k + 1 < m; k++) {
        const ax = b[2 * k], ay = b[2 * k + 1], dx = b[2 * k + 2] - ax, dy = b[2 * k + 3] - ay, l = dx * dx + dy * dy;
        const u = l > 0 ? Math.max(0, Math.min(1, ((a[j] - ax) * dx + (a[j + 1] - ay) * dy) / l)) : 0;
        best = Math.min(best, Math.hypot(a[j] - ax - dx * u, a[j + 1] - ay - dy * u));
      }
      worst = Math.max(worst, best);
    }
  });
  return worst;
}

export function curveShorteningStates(p: Prob, prm: ShortenParams = SHORTEN): States {
  const c = p.c, d = new Disk(c), note = { rejected: 0 };
  const radius = Math.hypot(d.corner[0][0], d.corner[0][1]);
  const W = p.W;
  let X = W.map((w) => hyperOf(d, w));
  const first = W.map((w) => [w[0], w[1]]), last = W.map((w) => [w[w.length - 2], w[w.length - 1]]);
  const hexAt = (Xs: Float64Array[]): Float64Array[] => Xs.map((x, i) => hexOf(d, x, first[i], last[i]));
  let P = W.map((w) => Float64Array.from(w));
  const pics: Float64Array[][] = [P];
  const bufs = X.map((x) => new Float64Array(x.length));
  const G = geodesicTargets(p, d);
  let stride = prm.stride, steps = 0, jumped = false;
  while (pics.length < prm.maxStates) {
    // `stride` steps; the state is kept if the piece passes, else the stride is halved
    let Xn = X.map((x) => Float64Array.from(x));
    for (let s = 0; s < stride; s++) Xn.forEach((x, i) => { shorten(x, prm.rate, bufs[i]); x.set(bufs[i]); });
    // the points are spread evenly along the curve again, so that each stride starts from a round picture
    let Q = hexAt(Xn);
    const spread = Q.map((q) => resample(q, even(q.length / 2)));
    if (pieceOk(p, P, spread)) { Q = spread; Q.forEach((q, i) => Xn[i].set(hyperOf(d, q))); }
    if (!pieceOk(p, P, Q)) {
      if (stride === 1) { note.rejected++; break; }
      stride = Math.max(1, stride >> 1);
      note.rejected++;
      continue;
    }
    steps += stride;
    let move = 0;
    Q.forEach((q, i) => { for (let j = 0; j < q.length; j++) move = Math.max(move, Math.abs(q[j] - P[i][j])); });
    X = Xn; P = Q; pics.push(Q);
    if (prm.jump && pieceOk(p, P, G)) { jumped = true; break; }
    if (move < prm.tol * radius) break;
    stride = Math.min(4 * prm.stride, Math.ceil(stride * 1.25));
  }
  const tight = pics.length - 1;
  // the points are moved along each strand to their shares on M
  const slidTo = jumped ? G : P.map((q, i) => resample(q, lengthShares(p.M[i])));
  for (const B of bridge(p, P, slidTo, 6, note)) pics.push(B);
  const slid = pics.length - 1;
  let maxToM = 0;
  G.forEach((q, i) => { for (let j = 0; j < q.length; j += 2) maxToM = Math.max(maxToM, Math.hypot(q[j] - p.M[i][j], q[j + 1] - p.M[i][j + 1])); });
  const apart = Math.max(farthestFrom(G, p.M), farthestFrom(p.M, G));
  for (const B of bridge(p, slidTo, p.M, 6, note)) pics.push(B);
  const out = { pics, tight, slid, maxToM, apart, hexRadius: radius, rejected: note.rejected };
  lastNote.value = { ...out, stepsDone: steps };
  return out;
}

// ---- the mesh locator, as in flow.ts ----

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

// ---- drawing the hexagon-frame pictures at mesh time t ----

const sidesAt = (c: MorphCluster, g: number): Float64Array[] =>
  c.sides.map((side) => Float64Array.from(side.flatMap((v) => [(1 - g) * c.from[2 * v] + g * c.to[2 * v], (1 - g) * c.from[2 * v + 1] + g * c.to[2 * v + 1]])));

function endVertex(c: MorphCluster, i: number, which: 0 | 1): number {
  const flat: number[] = [];
  c.crossings.forEach((list) => list.forEach((v) => flat.push(v)));
  const e = c.strands[i].ends!;
  return flat[which === 0 ? e.p : e.q];
}

/** The recorded picture nearest to progress r. */
function pictureAtProgress(rho: readonly number[], pics: Float64Array[][], r: number): Float64Array[] {
  if (r <= 0) return pics[0];
  if (r >= 1) return pics[pics.length - 1];
  let lo = 0, hi = rho.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (rho[m] <= r) lo = m; else hi = m; }
  return r - rho[lo] <= rho[hi] - r ? pics[lo] : pics[hi];
}

/**
 * The motion in which the hexagon-frame picture at progress progress(t) is
 * drawn at mesh time t. Pictures are labelled by the share of the total point
 * displacement done so far. Knots start evenly spaced; a piece that fails is
 * split in the middle.
 */
export function drawStates(c: MorphCluster, p: Prob, pics: Float64Array[][], name: string, start = 12, maxKnots = 64): Motion {
  const rho = [0];
  {
    const cum: number[] = [0];
    for (let k = 1; k < pics.length; k++) {
      let sum = 0, cnt = 0;
      pics[k].forEach((q, i) => { const o = pics[k - 1][i]; for (let j = 0; j < q.length; j += 2) { sum += (q[j] - o[j]) ** 2 + (q[j + 1] - o[j + 1]) ** 2; cnt++; } });
      cum.push(cum[k - 1] + Math.sqrt(sum / Math.max(1, cnt)));
    }
    const tot = cum[cum.length - 1];
    for (let k = 1; k < pics.length; k++) rho.push(tot > 0 ? Math.max(rho[k - 1] + 1e-9, cum[k] / tot) : k / (pics.length - 1));
    const top = rho[rho.length - 1];
    for (let k = 0; k < rho.length; k++) rho[k] /= top;
  }
  const loc = new Locator(c);
  const t0 = p.loops.length ? FADE_END : 0;
  const progress = (t: number): number => Math.max(0, (t - t0) / (1 - t0));
  const ns = p.W.length, nl = p.loops.length;
  // the picture drawn at a knot time is the hexagon-frame picture the knot was made from, so that a piece
  // between two knots moves from one picture to the next with nothing skipped
  const exact = new Map<number, Float64Array[]>();
  const zAt = (t: number): Float64Array[] => [...(exact.get(t) ?? pictureAtProgress(rho, pics, progress(t))), ...p.loops.map((l) => l.mesh)];

  // per strand and segment: the shares at which the picture, at any of a fixed set of times, crosses an edge of the t = 1 mesh
  const probe = 12;
  const shares: number[][][] = [];
  {
    const Zs: Float64Array[][] = [];
    for (let k = 0; k <= probe; k++) Zs.push(zAt(k / probe));
    for (let i = 0; i < ns + nl; i++) {
      const n = Zs[0][i].length / 2, per: number[][] = [];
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
      for (const [pos, v] of [[0, endVertex(c, i, 0)], [2 * count - 2, endVertex(c, i, 1)]] as const) {
        xy[pos] = (1 - t) * c.from[2 * v] + t * c.to[2 * v]; xy[pos + 1] = (1 - t) * c.from[2 * v + 1] + t * c.to[2 * v + 1];
      }
      if (t === 1) {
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
  const ok = (ta: number, tb: number): boolean => {
    const A = strandsAtKnot(ta), B = strandsAtKnot(tb);
    const lines: Moving[] = A.slice(0, ns).map((f, i) => ({ from: f, to: B[i] }));
    if (fadeAt(ta) > 0) for (let i = ns; i < ns + nl; i++) lines.push({ from: A[i], to: B[i] });
    const sa = sidesFor(ta), sb = sidesFor(tb);
    sa.forEach((o, J) => lines.push({ from: o, to: sb[J] }));
    return firstContact(lines) === null;
  };
  interface Knot { t: number; pic: Float64Array[]; idx: number | null }
  const timeOf = (r: number): number => t0 + (1 - t0) * r;
  let knots: Knot[] = [{ t: 0, pic: pics[0], idx: 0 }];
  if (nl) knots.push({ t: t0, pic: pics[0], idx: 0 });
  for (let k = 1; k <= start; k++) {
    let idx = 0;
    for (let q = 1; q < pics.length; q++) if (Math.abs(rho[q] - k / start) < Math.abs(rho[idx] - k / start)) idx = q;
    const t = k === start ? 1 : timeOf(rho[idx]);
    if (t > knots[knots.length - 1].t) knots.push({ t, pic: pics[k === start ? pics.length - 1 : idx], idx: k === start ? pics.length - 1 : idx });
  }
  knots.forEach((k) => exact.set(k.t, k.pic));
  const piece = (a: Knot, b: Knot): boolean => ok(a.t, b.t);
  for (let guard = 0; guard < 200; guard++) {
    const next: Knot[] = [];
    for (let k = 0; k + 1 < knots.length; k++) {
      const a = knots[k], b = knots[k + 1];
      if (b.t - a.t < 1e-4 || piece(a, b)) continue;
      if (a.idx !== null && b.idx !== null && b.idx - a.idx > 1) {
        const idx = (a.idx + b.idx) >> 1;
        next.push({ t: timeOf(rho[idx]), pic: pics[idx], idx });
      } else {
        next.push({ t: (a.t + b.t) / 2, pic: a.pic.map((x, i) => lerp(x, b.pic[i], 0.5)), idx: null });
      }
    }
    const fresh = next.filter((k) => k.t > 0 && k.t < 1);
    if (!fresh.length) break;
    fresh.forEach((k) => exact.set(k.t, k.pic));
    knots = [...knots, ...fresh].sort((x, y) => x.t - y.t).filter((k, q, all) => q === 0 || k.t > all[q - 1].t);
    if (knots.length >= maxKnots) break;
  }
  const ts = knots.map((k) => k.t);
  const strands = ts.map(strandsAtKnot);
  return {
    name,
    times: ts,
    strands: Array.from({ length: ns }, (_, i) => strands.map((s) => s[i])),
    loops: p.loops.map((_, i) => strands.map((s) => s[ns + i])),
    outline: c.sides.map((_, J) => ts.map((t) => sidesFor(t)[J])),
    fade: ts.map(fadeAt),
  };
}

/** Each carried segment is split enough times that the shortest strand has about 40 points. */
export function splitFor(c: MorphCluster): number {
  const least = Math.min(...prepare(c, 1).W.map((w) => w.length / 2));
  return Math.max(1, Math.min(6, Math.ceil(40 / least)));
}

export function build(c: MorphCluster): Motion {
  const p = prepare(c, splitFor(c));
  const st = curveShorteningStates(p);
  return drawStates(c, p, st.pics, 'geodesic, curve shortening');
}
