/**
 * A candidate morph (`isotopy/motion.ts`) packed for the vertex shader.
 *
 * A candidate is built on the supertile of its type on its own
 * (`isotopy/own.ts`): K pictures (knots) in one frame, every point moving in
 * a straight line from one knot to the next. A placed supertile is that
 * picture under a motion of the whole, `fromXf`, and a shift of the
 * hexagon's end, so that at time t it is
 *
 *     place(fromXf, P(t)) + t · (toXf.t − place(fromXf, s))
 *
 * where P(t) is the candidate's picture and s the shift of `ownSim`. The
 * shift is the same for every point, and the candidate's outline is the
 * page's border, (1 − t)·from + t·to, so a strand ends on the border the
 * neighbours share. A candidate whose outline moves otherwise is not packed.
 *
 * The strands and circuits are segments as in `packMesh`; each segment's two
 * ends at every knot are a row of RGBA32F texels (`texels`), read by the
 * shader with the segment's index. The vertices carry the first and last
 * knot in the page's `aFrom` and `aTo`.
 */
import type { MorphCluster } from '../cluster';
import { certify, type Motion } from '../isotopy/motion';
import type { Sim } from '../shape';
import { VERTEX_FLOATS, type Range } from './engine';

/** Texels in a row of the knot texture. */
export const KNOT_ROW = 2048;
/** Rows allowed: 4096 × 2048 texels, 128 MB. */
const MAX_ROWS = 4096;
const TOLERANCE = 1e-7;

export interface KnotMesh {
  readonly key: string;
  readonly name: string;
  /** Four vertices per segment, `VERTEX_FLOATS` floats each: knot 0 as the t = 0 ends, the last knot as the t = 1 ends. */
  readonly verts: Float32Array;
  readonly index: Uint32Array;
  /** In segments: circuits closed inside, then strands. */
  readonly loops: Range;
  readonly strands: Range;
  readonly times: readonly number[];
  /** Opacity of the circuits per knot. */
  readonly fade: readonly number[];
  /** Segment s at knot k is texel s·K + k, at x = i mod KNOT_ROW, y = i div KNOT_ROW: ax, ay, bx, by. */
  readonly texels: Float32Array;
  readonly rows: number;
  /** The shift of `ownSim`: the hexagon's frame to the candidate's. */
  readonly s: readonly [number, number];
}

export type KnotResult = { readonly ok: true; readonly knots: KnotMesh } | { readonly ok: false; readonly why: string };

/** The knot a time is in, and how far through the piece: as `pictureAt` finds them. */
export function knotAt(times: readonly number[], t: number): { k: number; u: number } {
  let k = 0;
  while (k + 2 < times.length && times[k + 1] <= t) k++;
  const span = times[k + 1] - times[k];
  return { k, u: span > 0 ? Math.max(0, Math.min(1, (t - times[k]) / span)) : 0 };
}

/** The circuits' opacity at time t. */
export function fadeAt(times: readonly number[], fade: readonly number[], t: number): number {
  const { k, u } = knotAt(times, t);
  return fade[k] + (fade[k + 1] - fade[k]) * u;
}

/** Why a motion cannot be drawn in place of the page's morph for this cluster; null if it can. */
export function refusal(c: MorphCluster, m: Motion): string | null {
  const K = m.times.length;
  if (K < 2 || m.times[0] !== 0 || m.times[K - 1] !== 1) return 'its times do not run from 0 to 1';
  for (let k = 1; k < K; k++) if (!(m.times[k] > m.times[k - 1])) return 'its times do not increase';
  if (m.strands.length !== c.strands.length || m.loops.length !== c.loops.length) return 'its lines are not the cluster\'s';
  if (m.fade.length !== K) return 'its fade has the wrong length';
  for (const f of [...m.strands, ...m.loops]) {
    if (f.length !== K) return 'a line lacks a knot';
    for (let k = 1; k < K; k++) if (f[k].length !== f[0].length) return 'a line changes its number of points';
  }
  // the outline must be the page's border: (1 − t)·from + t·to at every knot
  const offBorder = (J: number, k: number): boolean => {
    const o = m.outline[J][k], t = m.times[k];
    return c.sides[J].some((v, i) => !(Math.hypot(o[2 * i] - ((1 - t) * c.from[2 * v] + t * c.to[2 * v]), o[2 * i + 1] - ((1 - t) * c.from[2 * v + 1] + t * c.to[2 * v + 1])) <= TOLERANCE));
  };
  for (let J = 0; J < 6; J++) {
    if (m.outline[J]?.length !== K) return 'the outline lacks a knot';
    for (let k = 0; k < K; k++) {
      if (m.outline[J][k].length !== 2 * c.sides[J].length) return 'the outline changes its number of points';
      if (offBorder(J, k)) return 'its outline does not move as the page\'s border does';
    }
  }
  const hit = certify(m).contact;
  if (hit) return `lines touch at t = ${hit.t.toFixed(3)}`;
  return null;
}

/** The segments of a motion's circuits and strands, with their knots. `sim` is `ownSim` of the cluster. */
export function packKnots(key: string, m: Motion, sim: Sim): KnotMesh | string {
  const K = m.times.length;
  let loopSegs = 0, strandSegs = 0;
  for (const f of m.loops) loopSegs += f[0].length / 2 - 1;
  for (const f of m.strands) strandSegs += f[0].length / 2 - 1;
  const segs = loopSegs + strandSegs;
  const rows = Math.ceil((segs * K) / KNOT_ROW);
  if (rows > MAX_ROWS) return `${segs} segments at ${K} knots do not fit a texture`;
  const verts = new Float32Array(segs * 4 * VERTEX_FLOATS);
  const index = new Uint32Array(segs * 6);
  const texels = new Float32Array(Math.max(1, rows) * KNOT_ROW * 4);
  let n = 0;
  const line = (f: readonly Float64Array[], id: number): void => {
    const count = f[0].length / 2 - 1;
    for (let i = 0; i < count; i++, n++) {
      for (let k = 0; k < K; k++) {
        const o = 4 * (n * K + k), p = f[k];
        texels[o] = p[2 * i]; texels[o + 1] = p[2 * i + 1]; texels[o + 2] = p[2 * i + 2]; texels[o + 3] = p[2 * i + 3];
      }
      const a = f[0], b = f[K - 1];
      for (let v = 0; v < 4; v++) {
        const o = (n * 4 + v) * VERTEX_FLOATS;
        verts[o] = a[2 * i]; verts[o + 1] = a[2 * i + 1]; verts[o + 2] = a[2 * i + 2]; verts[o + 3] = a[2 * i + 3];
        verts[o + 4] = b[2 * i]; verts[o + 5] = b[2 * i + 1]; verts[o + 6] = b[2 * i + 2]; verts[o + 7] = b[2 * i + 3];
        verts[o + 8] = v >> 1; verts[o + 9] = v & 1 ? 1 : -1; verts[o + 10] = id;
      }
      const w = n * 4;
      index.set([w, w + 1, w + 2, w + 2, w + 1, w + 3], n * 6);
    }
  };
  m.loops.forEach((f, j) => line(f, m.strands.length + j));
  m.strands.forEach((f, j) => line(f, j));
  return {
    key, name: m.name, verts, index,
    loops: { start: 0, count: loopSegs }, strands: { start: loopSegs, count: strandSegs },
    times: m.times, fade: m.fade, texels, rows: Math.max(1, rows), s: [sim.cx, sim.cy],
  };
}

const f32 = Math.fround;

/**
 * One segment's two ends at time t as the vertex shader places them, for an
 * instance with the maps `from` and `to` (re, im, tx, ty each).
 */
export function sampleKnots(mesh: KnotMesh, from: readonly number[], to: readonly number[], segment: number, t: number): [number, number, number, number] {
  const K = mesh.times.length, { k, u } = knotAt(mesh.times, t);
  const at = (j: number): number[] => {
    const i = segment * K + j, x = i % KNOT_ROW, y = Math.floor(i / KNOT_ROW), o = 4 * (y * KNOT_ROW + x);
    return [mesh.texels[o], mesh.texels[o + 1], mesh.texels[o + 2], mesh.texels[o + 3]];
  };
  const p = at(k), q = at(k + 1);
  const [fr, fi, fx, fy] = from.map(f32), [tr, ti, tx, ty] = to.map(f32);
  const place = (x: number, y: number): [number, number] => [fr * x - fi * y + fx, fi * x + fr * y + fy];
  const home = place(f32(mesh.s[0]), f32(mesh.s[1]));
  const shift = [t * (tx - home[0]), t * (ty - home[1])];
  const out: [number, number, number, number] = [0, 0, 0, 0];
  for (let e = 0; e < 2; e++) {
    const a = p[2 * e] + (q[2 * e] - p[2 * e]) * u, b = p[2 * e + 1] + (q[2 * e + 1] - p[2 * e + 1]) * u;
    const [x, y] = place(a, b);
    out[2 * e] = x + shift[0]; out[2 * e + 1] = y + shift[1];
  }
  return out;
}
