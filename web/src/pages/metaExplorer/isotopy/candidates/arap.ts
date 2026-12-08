import type { MorphCluster } from '../../cluster';
import { build as flow } from './flow';
import { buildSheet, carry, childSide, densify, foldedCount, lineAt, strandAt, locate, retriangulate, setFixed, type Sheet } from './sheet';
import { lastReport, rideOn } from './ride';
import type { Motion } from '../motion';

export const about = 'As-rigid-as-possible interpolation of the whole sheet between the strands (Alexa, Cohen-Or and Levin, 2000): every triangle turns and stretches by its own share, so the tangle unwinds as one piece; circuits ride the sheet.';

export interface ArapReport {
  vertices: number;
  triangles: number;
  /** Triangles with area zero or less in each waypoint picture, on that segment's sheet. */
  foldedWaypoints: number[];
  /** Waypoint knots of the ride motion used (0 is the first). */
  waypoints: number[];
  /** Per sample: triangles with area zero or less. */
  folded: number[];
}
export const lastArap: { value: ArapReport | null } = { value: null };

const KNOTS = 24;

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

/** The sheet between two pictures of one triangulation, as the vertex positions at each given time. */
function interpolate(
  sheet: Sheet, p0: Float64Array, p1: Float64Array, pins: (s: number) => Float64Array, ss: readonly number[],
): Float64Array[] {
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

  const out: Float64Array[] = [];
  const pinned = new Uint8Array(nv);
  sheet.sideVerts.forEach((vs) => vs.forEach((v) => { pinned[v] = 1; }));
  let guess = Float64Array.from(p0);
  for (const s of ss) {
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
    const x = Float64Array.from(guess);
    for (let v = 0; v < nv; v++) if (pinned[v]) { x[2 * v] = pin[2 * v]; x[2 * v + 1] = pin[2 * v + 1]; }
    conjugate(K, pinned, b, x);
    guess = x;
    out.push(x);
  }
  return out;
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

/** ARAP interpolation between pictures of the sheet that the ride motion produced (chained: each step ends at the latest knot that has no folded triangle on the sheet triangulated at the step start). */
export function arapFrom(c: MorphCluster, driven: Motion): Motion {
  const spacing = 0.3 * childSide(c);
  const refStrands = driven.strands.map((f) => f[0]), refOutline = driven.outline.map((f) => f[0]);
  const sheet0 = buildSheet(refStrands, refOutline, spacing);
  const nv = sheet0.xy.length / 2;
  // carry every Steiner point of the reference sheet along the ride
  const track = sheet0.xy.slice(2 * sheet0.nFixed);
  const ride = rideOn(c, driven, { track });
  const rep = lastReport.value!;
  const K = ride.times.length;
  const picture = (k: number): Float64Array => {
    const xy = new Float64Array(2 * nv);
    setFixed(sheet0, ride.strands.map((f) => f[k]), ride.outline.map((f) => f[k]), xy);
    xy.set(rep.tracked[k], 2 * sheet0.nFixed);
    return xy;
  };
  // waypoints: from each one, the latest knot whose picture has no folded triangle on that waypoint's sheet (the next knot if there is none)
  const waypoints = [0];
  const sheets: Sheet[] = [sheet0];
  const pics: Float64Array[] = [picture(0)];
  const foldedWaypoints: number[] = [0];
  while (waypoints[waypoints.length - 1] < K - 1) {
    const from = waypoints[waypoints.length - 1], sh = sheets[sheets.length - 1];
    let k = K - 1;
    while (k > from + 1 && foldedCount(picture(k), sh.tris) > 0) k--;
    waypoints.push(k);
    const pic = picture(k);
    pics.push(pic);
    foldedWaypoints.push(foldedCount(pic, sh.tris));
    if (k < K - 1) sheets.push(retriangulate(sheet0, pic));
  }
  // 24 samples over the time of the waypoints; the outline is lerped between the waypoints' outlines
  const times = Array.from({ length: KNOTS }, (_, i) => i / (KNOTS - 1));
  const strands: Float64Array[][] = c.strands.map((_, j) => [driven.strands[j][0]]);
  const sides: Float64Array[][] = driven.outline.map((f) => [f[0]]);
  const loopsFrom = c.loops.map((l) => densify(l.from, 0.05 * childSide(c)));
  const loops: Float64Array[][] = loopsFrom.map((l) => [l]);
  const folded: number[] = [0];
  let carried: Float64Array[] = loopsFrom;
  for (let seg = 0; seg + 1 < waypoints.length; seg++) {
    const sh = sheets[seg];
    const ta = ride.times[waypoints[seg]], tb = ride.times[waypoints[seg + 1]];
    const here = times.filter((t) => t > ta && t <= tb);
    const pa = pics[seg], pb = pics[seg + 1];
    const mid = (s: number): Float64Array => {
      const out = new Float64Array(2 * nv);
      for (const vs of sh.sideVerts) for (const v of vs) { out[2 * v] = (1 - s) * pa[2 * v] + s * pb[2 * v]; out[2 * v + 1] = (1 - s) * pa[2 * v + 1] + s * pb[2 * v + 1]; }
      return out;
    };
    const xs = interpolate(sh, pa, pb, mid, here.map((t) => (t - ta) / (tb - ta)));
    // circuits sit in this segment's sheet at its first picture and are carried to each picture
    const spots = carried.map((l) => locate(pa, sh.tris, l));
    const close = (l: Float64Array): Float64Array => { l[l.length - 2] = l[0]; l[l.length - 1] = l[1]; return l; };
    here.forEach((t, i) => {
      const xy = t === tb && seg === waypoints.length - 2 ? pb : xs[i];
      strands.forEach((f, j) => f.push(t === 1 ? driven.strands[j][driven.times.length - 1] : strandAt(sh, j, xy)));
      sh.sideVerts.forEach((v, j) => sides[j].push(lineAt(v, xy)));
      spots.forEach((s, j) => loops[j].push(close(carry(s, sh.tris, xy))));
      folded.push(foldedCount(xy, sh.tris));
    });
    carried = spots.map((s) => close(carry(s, sh.tris, pb)));
  }
  lastArap.value = { vertices: nv, triangles: sheet0.tris.length / 3, foldedWaypoints, waypoints, folded };
  return {
    name: 'arap', times, strands, loops, outline: sides,
    fade: times.map((t, k) => (k === times.length - 1 ? 0 : 1 - t)),
  };
}
