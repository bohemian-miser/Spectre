import type { MorphCluster } from '../../cluster';
import { build as flow } from './flow';
import { firstContact, type Moving } from '../certificate';
import { buildSheet, carry, childSide, densify, foldedCount, lineAt, strandAt, locate, retriangulate, setFixed, meanValueRows, relax, type Sheet, type Spots } from './sheet';
import { pictureAt, type Motion } from '../motion';

export const about = 'As-rigid-as-possible interpolation of the whole sheet between the strands (Alexa, Cohen-Or and Levin, 2000): every triangle turns and stretches by its own share, so the tangle unwinds as one piece; circuits ride the sheet.';

export interface ArapReport {
  vertices: number;
  triangles: number;
  /** Triangles with area zero or less in each waypoint picture, on that segment's sheet. */
  foldedWaypoints: number[];
  /** Times of the legs' ends (0 first). */
  waypoints: number[];
  /** Steps accepted although a triangle folded. */
  forced: number;
  /** Per sample: triangles with area zero or less. */
  folded: number[];
  /** Straight pieces (by their start time) that still touch after the samples were added. */
  touching: number[];
}
export const lastArap: { value: ArapReport | null } = { value: null };

const KNOTS = 24;
const MAX_KNOTS = 64;
const MAX_ROUNDS = 6;
const MAX_STEP = 1 / 48;
const MIN_STEP = 1e-5;

/** Compressed rows of a symmetric matrix: the stiffness of the sheet's triangles against their own shapes. */
interface Stiff {
  readonly start: Int32Array; readonly col: Int32Array; readonly val: Float64Array;
  readonly diag: Float64Array;
}

/** Per triangle: the 2x2 matrix A taking the edges of its start shape to those of its end shape, and the start area. */
function triangleMaps(tris: Int32Array, p0: Float64Array, p1: Float64Array): { A: Float64Array; area: Float64Array } {
  const n = tris.length / 3;
  const A = new Float64Array(4 * n), area = new Float64Array(n);
  for (let t = 0; t < n; t++) {
    const a = tris[3 * t], b = tris[3 * t + 1], c = tris[3 * t + 2];
    const ux = p0[2 * b] - p0[2 * a], uy = p0[2 * b + 1] - p0[2 * a + 1], vx = p0[2 * c] - p0[2 * a], vy = p0[2 * c + 1] - p0[2 * a + 1];
    const d = ux * vy - uy * vx;
    area[t] = d / 2;
    const sx = p1[2 * b] - p1[2 * a], sy = p1[2 * b + 1] - p1[2 * a + 1], wx = p1[2 * c] - p1[2 * a], wy = p1[2 * c + 1] - p1[2 * a + 1];
    if (Math.abs(d) < 1e-14) { A.set([1, 0, 0, 1], 4 * t); continue; }
    // A = [s w] [u v]^-1
    A[4 * t] = (sx * vy - wx * uy) / d; A[4 * t + 1] = (wx * ux - sx * vx) / d;
    A[4 * t + 2] = (sy * vy - wy * uy) / d; A[4 * t + 3] = (wy * ux - sy * vx) / d;
  }
  return { A, area };
}

/** The rotation angle of each triangle's map, turned by whole turns so that neighbours differ by less than half a turn. */
function unwrapped(tris: Int32Array, A: Float64Array): Float64Array {
  const n = tris.length / 3;
  const theta = Float64Array.from({ length: n }, (_, t) => Math.atan2(A[4 * t + 2] - A[4 * t + 1], A[4 * t] + A[4 * t + 3]));
  const owner = new Map<number, number>();
  const nbr: number[][] = Array.from({ length: n }, () => []);
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) {
    const a = tris[3 * t + k], b = tris[3 * t + (k + 1) % 3];
    const o = owner.get(b * 1048576 + a);
    if (o !== undefined) { nbr[t].push(o); nbr[o].push(t); }
    owner.set(a * 1048576 + b, t);
  }
  const seen = new Uint8Array(n);
  for (let r = 0; r < n; r++) {
    if (seen[r]) continue;
    seen[r] = 1;
    const queue = [r];
    for (let q = 0; q < queue.length; q++) {
      const t = queue[q];
      for (const u of nbr[t]) {
        if (seen[u]) continue;
        seen[u] = 1;
        theta[u] += 2 * Math.PI * Math.round((theta[t] - theta[u]) / (2 * Math.PI));
        queue.push(u);
      }
    }
  }
  return theta;
}

/** The sheet between two pictures of one triangulation: a function from the share s of the way (0 to 1) to the vertex positions. */
function interpolator(
  sheet: Sheet, p0: Float64Array, p1: Float64Array, pins: (s: number) => Float64Array,
): (s: number) => Float64Array {
  const { tris } = sheet;
  const nv = p0.length / 2, nt = tris.length / 3;
  const { A, area } = triangleMaps(tris, p0, p1);
  const theta = unwrapped(tris, A);
  // polar part: A = R(theta) S, S symmetric
  const S = new Float64Array(4 * nt);
  for (let t = 0; t < nt; t++) {
    const c = Math.cos(theta[t]), s = Math.sin(theta[t]);
    // Rt A, with the angle taken modulo a turn
    S[4 * t] = c * A[4 * t] + s * A[4 * t + 2]; S[4 * t + 1] = c * A[4 * t + 1] + s * A[4 * t + 3];
    S[4 * t + 2] = -s * A[4 * t] + c * A[4 * t + 2]; S[4 * t + 3] = -s * A[4 * t + 1] + c * A[4 * t + 3];
  }
  // gradients of the hat functions on the start shape, and the stiffness matrix
  const grad = new Float64Array(6 * nt);
  const rows: Map<number, number>[] = Array.from({ length: nv }, () => new Map());
  const skip = new Uint8Array(nt);
  let scale = 0;
  for (let t = 0; t < nt; t++) scale += Math.abs(area[t]);
  scale /= nt;
  for (let t = 0; t < nt; t++) {
    const v = [tris[3 * t], tris[3 * t + 1], tris[3 * t + 2]];
    const a = area[t];
    if (Math.abs(a) < 1e-9 * scale) { skip[t] = 1; continue; }
    for (let k = 0; k < 3; k++) {
      const q = v[(k + 1) % 3], r = v[(k + 2) % 3];
      grad[6 * t + 2 * k] = (p0[2 * q + 1] - p0[2 * r + 1]) / (2 * a);
      grad[6 * t + 2 * k + 1] = (p0[2 * r] - p0[2 * q]) / (2 * a);
    }
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      const m = rows[v[i]];
      m.set(v[j], (m.get(v[j]) ?? 0) + Math.abs(a) * (grad[6 * t + 2 * i] * grad[6 * t + 2 * j] + grad[6 * t + 2 * i + 1] * grad[6 * t + 2 * j + 1]));
    }
  }
  // a weak pull to the straight-line mix keeps vertices that no triangle holds in place
  let mean = 0;
  rows.forEach((m, i) => { mean += m.get(i) ?? 0; });
  const weak = (1e-7 * mean) / nv;
  const start: number[] = [0], col: number[] = [], val: number[] = [], diag = new Float64Array(nv);
  for (let i = 0; i < nv; i++) {
    rows[i].set(i, (rows[i].get(i) ?? 0) + weak);
    for (const [j, x] of rows[i]) { col.push(j); val.push(x); }
    start.push(col.length);
    diag[i] = rows[i].get(i)!;
  }
  const K: Stiff = { start: Int32Array.from(start), col: Int32Array.from(col), val: Float64Array.from(val), diag };

  const pinned = new Uint8Array(nv);
  sheet.sideVerts.forEach((vs) => vs.forEach((v) => { pinned[v] = 1; }));
  return (s: number): Float64Array => {
    const pin = pins(s);
    const b = new Float64Array(2 * nv);
    for (let t = 0; t < nt; t++) {
      if (skip[t]) continue;
      const th = s * theta[t], c = Math.cos(th), sn = Math.sin(th);
      // M = R(s theta) ((1 - s) I + s S)
      const m00 = (1 - s) + s * S[4 * t], m01 = s * S[4 * t + 1], m10 = s * S[4 * t + 2], m11 = (1 - s) + s * S[4 * t + 3];
      const a00 = c * m00 - sn * m10, a01 = c * m01 - sn * m11, a10 = sn * m00 + c * m10, a11 = sn * m01 + c * m11;
      for (let k = 0; k < 3; k++) {
        const v = tris[3 * t + k], gx = grad[6 * t + 2 * k], gy = grad[6 * t + 2 * k + 1], w = Math.abs(area[t]);
        b[2 * v] += w * (a00 * gx + a01 * gy); b[2 * v + 1] += w * (a10 * gx + a11 * gy);
      }
    }
    // the weak pull
    for (let v = 0; v < nv; v++) {
      b[2 * v] += weak * ((1 - s) * p0[2 * v] + s * p1[2 * v]); b[2 * v + 1] += weak * ((1 - s) * p0[2 * v + 1] + s * p1[2 * v + 1]);
    }
    // start from the straight-line mix, so that the result does not depend on the order of the calls
    const x = new Float64Array(2 * nv);
    for (let v = 0; v < 2 * nv; v++) x[v] = (1 - s) * p0[v] + s * p1[v];
    for (let v = 0; v < nv; v++) if (pinned[v]) { x[2 * v] = pin[2 * v]; x[2 * v + 1] = pin[2 * v + 1]; }
    conjugate(K, pinned, b, x);
    return x;
  };
}

/** Preconditioned conjugate gradients on the free vertices, one coordinate at a time; pinned vertices keep their values in x. */
function conjugate(K: Stiff, pinned: Uint8Array, b: Float64Array, x: Float64Array): void {
  const nv = pinned.length;
  const mul = (v: Float64Array, o: Float64Array): void => {
    for (let i = 0; i < nv; i++) {
      if (pinned[i]) { o[i] = 0; continue; }
      let sum = 0;
      for (let e = K.start[i]; e < K.start[i + 1]; e++) if (!pinned[K.col[e]]) sum += K.val[e] * v[K.col[e]];
      o[i] = sum;
    }
  };
  const xs = new Float64Array(nv), rhs = new Float64Array(nv), r = new Float64Array(nv), z = new Float64Array(nv), p = new Float64Array(nv), Ap = new Float64Array(nv);
  for (let c = 0; c < 2; c++) {
    for (let i = 0; i < nv; i++) {
      xs[i] = x[2 * i + c];
      if (pinned[i]) { rhs[i] = 0; continue; }
      let sum = b[2 * i + c];
      for (let e = K.start[i]; e < K.start[i + 1]; e++) if (pinned[K.col[e]]) sum -= K.val[e] * x[2 * K.col[e] + c];
      rhs[i] = sum;
    }
    const free = Float64Array.from(xs, (v, i) => (pinned[i] ? 0 : v));
    mul(free, Ap);
    let rz = 0, rr0 = 0;
    for (let i = 0; i < nv; i++) { r[i] = pinned[i] ? 0 : rhs[i] - Ap[i]; z[i] = r[i] / K.diag[i]; p[i] = z[i]; rz += r[i] * z[i]; rr0 += rhs[i] * rhs[i]; }
    const stop = 1e-24 * Math.max(rr0, 1e-300);
    for (let it = 0; it < 4000 && rz > stop; it++) {
      mul(p, Ap);
      let pAp = 0;
      for (let i = 0; i < nv; i++) pAp += p[i] * Ap[i];
      if (!(pAp > 0)) break;
      const alpha = rz / pAp;
      let rzNew = 0;
      for (let i = 0; i < nv; i++) {
        if (pinned[i]) continue;
        xs[i] += alpha * p[i]; r[i] -= alpha * Ap[i]; z[i] = r[i] / K.diag[i]; rzNew += r[i] * z[i];
      }
      const beta = rzNew / rz;
      rz = rzNew;
      for (let i = 0; i < nv; i++) p[i] = z[i] + beta * p[i];
    }
    for (let i = 0; i < nv; i++) if (!pinned[i]) x[2 * i + c] = xs[i];
  }
}

export function build(c: MorphCluster): Motion {
  return arapFrom(c, flow(c));
}

interface Pic { readonly t: number; readonly xy: Float64Array; readonly sheet: number }

/**
 * The sheet followed along the strands' motion in steps: each step puts the constrained vertices where the driving motion has them and
 * relaxes the others, and is taken only if no triangle folds (smaller steps otherwise). When even a very small step folds, the same
 * vertices are triangulated again at the current picture. Returns the sheets and the pictures (all fold-free on their own sheet).
 */
function walk(driven: Motion, sheet0: Sheet, spacing: number): { sheets: Sheet[]; pics: Pic[]; forced: number } {
  const tol = 1e-9 * spacing;
  const sheets = [sheet0];
  let cur = sheet0, xy = Float64Array.from(sheet0.xy), rows = meanValueRows({ tris: cur.tris, nFixed: cur.nFixed, xy });
  const pics: Pic[] = [{ t: 0, xy: Float64Array.from(xy), sheet: 0 }];
  let t = 0, dt = MAX_STEP, stuck = 0, forced = 0;
  while (t < 1) {
    const t2 = Math.min(1, t + dt);
    const trial = Float64Array.from(xy);
    const now = pictureAt(driven, t2);
    setFixed(cur, now.strands, now.outline, trial);
    relax(rows, cur.nFixed, trial, tol);
    const folds = foldedCount(trial, cur.tris);
    if (folds === 0 || (dt < MIN_STEP && stuck >= 2)) {
      if (folds > 0) forced++;
      xy = trial; t = t2; dt = Math.min(dt * 2, MAX_STEP); stuck = 0;
      pics.push({ t, xy: Float64Array.from(xy), sheet: sheets.length - 1 });
      rows = meanValueRows({ tris: cur.tris, nFixed: cur.nFixed, xy });
    } else {
      dt /= 2;
      if (dt < MIN_STEP) {
        cur = retriangulate(cur, Float64Array.from(xy));
        sheets.push(cur);
        pics.push({ t, xy: Float64Array.from(xy), sheet: sheets.length - 1 });
        rows = meanValueRows({ tris: cur.tris, nFixed: cur.nFixed, xy });
        stuck++; dt = MAX_STEP;
      }
    }
  }
  return { sheets, pics, forced };
}

/**
 * ARAP interpolation (Alexa, Cohen-Or and Levin, 2000) of one sheet along the strands' motion, in legs. Each leg runs between two
 * fold-free pictures of one triangulation, as long as the interpolated pictures inside it stay fold-free; otherwise the leg is cut.
 */
export function arapFrom(c: MorphCluster, driven: Motion): Motion {
  const spacing = 0.3 * childSide(c);
  const refStrands = driven.strands.map((f) => f[0]), refOutline = driven.outline.map((f) => f[0]);
  const sheet0 = buildSheet(refStrands, refOutline, spacing);
  const nv = sheet0.xy.length / 2;
  const { sheets, pics, forced } = walk(driven, sheet0, spacing);
  const pinsOf = (sh: Sheet, pa: Float64Array, pb: Float64Array) => (s: number): Float64Array => {
    const out = new Float64Array(2 * nv);
    for (const vs of sh.sideVerts) for (const v of vs) { out[2 * v] = (1 - s) * pa[2 * v] + s * pb[2 * v]; out[2 * v + 1] = (1 - s) * pa[2 * v + 1] + s * pb[2 * v + 1]; }
    return out;
  };
  // legs: from each picture the farthest later picture of the same sheet to which the interpolation does not fold
  const legs: { sheet: number; a: Pic; b: Pic }[] = [];
  const foldedWaypoints: number[] = [];
  for (let r = 0; r < sheets.length; r++) {
    const own = pics.filter((p) => p.sheet === r);
    let i = 0;
    while (i + 1 < own.length) {
      let j = own.length - 1;
      for (; j > i + 1; j = i + Math.max(1, Math.floor((j - i) / 2))) {
        const at = interpolator(sheets[r], own[i].xy, own[j].xy, pinsOf(sheets[r], own[i].xy, own[j].xy));
        if ([0.25, 0.5, 0.75].every((s) => foldedCount(at(s), sheets[r].tris) === 0)) break;
      }
      legs.push({ sheet: r, a: own[i], b: own[j] });
      foldedWaypoints.push(foldedCount(own[j].xy, sheets[r].tris));
      i = j;
    }
  }
  const waypoints = [0, ...legs.map((l) => l.b.t)];
  // Samples over the time of the waypoints; the outline is lerped between the waypoints' outlines.
  // Each sample is the sheet's own ARAP picture at that time. Where a straight piece between two samples touches, a sample is added in it.
  const loopsFrom = c.loops.map((l) => densify(l.from, 0.05 * childSide(c)));
  interface Segment { ta: number; tb: number; sh: Sheet; pb: Float64Array; at: (s: number) => Float64Array; spots: Spots[] }
  const segments: Segment[] = [];
  let carried: Float64Array[] = loopsFrom;
  const close = (l: Float64Array): Float64Array => { l[l.length - 2] = l[0]; l[l.length - 1] = l[1]; return l; };
  for (const leg of legs) {
    const sh = sheets[leg.sheet], pa = leg.a.xy, pb = leg.b.xy;
    const spots = carried.map((l) => locate(pa, sh.tris, l));
    segments.push({ ta: leg.a.t, tb: leg.b.t, sh, pb, at: interpolator(sh, pa, pb, pinsOf(sh, pa, pb)), spots });
    carried = spots.map((s) => close(carry(s, sh.tris, pb)));
  }
  const nSeg = segments.length;
  interface Sample { strands: Float64Array[]; sides: Float64Array[]; loops: Float64Array[]; folded: number }
  const samples = new Map<number, Sample>();
  const sampleAt = (t: number): Sample => {
    let got = samples.get(t);
    if (got) return got;
    const g = t === 0 ? segments[0] : (segments.find((s) => t > s.ta && t <= s.tb) ?? segments[nSeg - 1]);
    const xy = t === g.tb && g === segments[nSeg - 1] ? g.pb : g.at((t - g.ta) / (g.tb - g.ta));
    got = {
      strands: c.strands.map((_, j) => (t === 1 ? driven.strands[j][driven.times.length - 1] : strandAt(g.sh, j, xy))),
      sides: g.sh.sideVerts.map((v) => lineAt(v, xy)),
      loops: g.spots.map((s) => close(carry(s, g.sh.tris, xy))),
      folded: foldedCount(xy, g.sh.tris),
    };
    samples.set(t, got);
    return got;
  };
  const faded = (t: number): number => (t === 1 ? 0 : 1 - t);
  const bad = (a: number, b: number): boolean => {
    const A = sampleAt(a), B = sampleAt(b);
    const lines: Moving[] = [];
    A.strands.forEach((f, j) => lines.push({ from: f, to: B.strands[j] }));
    if (faded(a) > 0) A.loops.forEach((f, j) => lines.push({ from: f, to: B.loops[j] }));
    A.sides.forEach((f, j) => lines.push({ from: f, to: B.sides[j] }));
    return firstContact(lines) !== null;
  };
  let times = Array.from({ length: KNOTS }, (_, i) => i / (KNOTS - 1));
  for (let round = 0; round < MAX_ROUNDS && times.length < MAX_KNOTS; round++) {
    const split: number[] = [];
    for (let k = 0; k + 1 < times.length; k++) if (bad(times[k], times[k + 1])) split.push((times[k] + times[k + 1]) / 2);
    if (!split.length) break;
    times = [...times, ...split.slice(0, MAX_KNOTS - times.length)].sort((a, b) => a - b);
  }
  const at = times.map(sampleAt);
  lastArap.value = { vertices: nv, triangles: sheet0.tris.length / 3, foldedWaypoints, waypoints, forced, folded: at.map((a) => a.folded), touching: times.filter((t, k) => k + 1 < times.length && bad(t, times[k + 1])) };
  return {
    name: 'arap', times,
    strands: c.strands.map((_, j) => at.map((a) => a.strands[j])),
    loops: c.loops.map((_, j) => at.map((a) => a.loops[j])),
    outline: driven.outline.map((_, j) => at.map((a) => a.sides[j])),
    fade: times.map(faded),
  };
}
