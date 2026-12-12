import type { MorphCluster } from '../../cluster';
import { firstContact, type Moving } from '../certificate';
import { certify, meshThenWeights, pictureAt, type Motion } from '../motion';
import { build as flow } from './flow';
import { buildSheet, carry, childSide, densify, enclosed, foldedCount, locate, setFixed, type Sheet, type Spots } from './sheet';

export const about = 'The strands tighten as flow does; the space between them is a sheet that follows each strand (every point sits at the weighted mean of its neighbours), and the circuits are drawn on the sheet, so they are carried along by the strands next to them and fade out.';

export type Driver = (c: MorphCluster) => Motion;

export interface RideOptions {
  /** Where the strands and outline come from; default flow, then meshThenWeights if flow does not certify. */
  readonly driver?: Driver;
  /** Take a new reference picture (triangulate again, new weights) every this many knots; 0 keeps the first. */
  readonly every?: number;
  /** `linear`: opacity 1 − t. `area`: the circuits' enclosed area over its first value, but never above 1 − t. */
  readonly fade?: 'linear' | 'area';
  /** Distance between Steiner points, in child hexagon sides. */
  readonly spacing?: number;
  /** Smaller steps taken between two knots (default 1). */
  readonly sub?: number;
  /** Points (x, y each) of the first picture to carry along with the circuits; their places at every knot come back in `lastReport`. */
  readonly track?: Float64Array;
}

export interface RideReport {
  driver: string;
  vertices: number;
  triangles: number;
  /** Per knot: triangles of the reference sheet with area zero or less. */
  folded: number[];
  /** Per knot: where the tracked points are. */
  tracked: Float64Array[];
  /** Per knot: the iterations the solve took. */
  iterations: number[];
  /** New sheets that could not be triangulated, so the previous one was kept for that step. */
  skipped: number;
}

export const lastReport: { value: RideReport | null } = { value: null };

/** Mean value weights of the free vertices of a sheet at its own picture, as rows: neighbours and weights. */
interface Rows { readonly start: Int32Array; readonly nb: Int32Array; readonly w: Float64Array }

function meanValueRows(sheet: Sheet): Rows {
  const n = sheet.xy.length / 2, p = sheet.xy;
  const after: Map<number, number>[] = Array.from({ length: n - sheet.nFixed }, () => new Map());
  for (let i = 0; i < sheet.tris.length; i += 3) for (let k = 0; k < 3; k++) {
    const a = sheet.tris[i + k];
    if (a >= sheet.nFixed) after[a - sheet.nFixed].set(sheet.tris[i + (k + 1) % 3], sheet.tris[i + (k + 2) % 3]);
  }
  const start: number[] = [0], nb: number[] = [], w: number[] = [];
  for (let f = 0; f < after.length; f++) {
    const v = sheet.nFixed + f, ring: number[] = [];
    let x = after[f].keys().next().value as number | undefined;
    const first = x;
    while (x !== undefined && ring.length <= after[f].size) {
      ring.push(x);
      x = after[f].get(x);
      if (x === first) break;
    }
    const closed = x === first && ring.length === after[f].size && ring.length >= 3;
    const ws: number[] = [];
    if (closed) {
      const m = ring.length;
      const r = ring.map((q) => Math.hypot(p[2 * q] - p[2 * v], p[2 * q + 1] - p[2 * v + 1]));
      // tan(half the angle at v between ring[i] and ring[i + 1])
      const tanHalf = ring.map((q, i) => {
        const q2 = ring[(i + 1) % m];
        const ax = p[2 * q] - p[2 * v], ay = p[2 * q + 1] - p[2 * v + 1], bx = p[2 * q2] - p[2 * v], by = p[2 * q2 + 1] - p[2 * v + 1];
        return (ax * by - ay * bx) / (r[i] * r[(i + 1) % m] + ax * bx + ay * by);
      });
      for (let i = 0; i < m; i++) ws.push((tanHalf[(i + m - 1) % m] + tanHalf[i]) / r[i]);
    } else ring.forEach(() => ws.push(1));
    const sum = ws.reduce((a, b) => a + b, 0);
    ring.forEach((q, i) => { nb.push(q); w.push(ws[i] / sum); });
    start.push(nb.length);
  }
  return { start: Int32Array.from(start), nb: Int32Array.from(nb), w: Float64Array.from(w) };
}

/** Gauss-Seidel on the free vertices, the constrained ones held where xy has them; returns the sweeps used. */
function relax(rows: Rows, nFixed: number, xy: Float64Array, tol: number): number {
  const nf = rows.start.length - 1;
  for (let it = 1; it <= 20000; it++) {
    let moved = 0;
    for (let f = 0; f < nf; f++) {
      let sx = 0, sy = 0;
      for (let e = rows.start[f]; e < rows.start[f + 1]; e++) { const q = rows.nb[e], w = rows.w[e]; sx += w * xy[2 * q]; sy += w * xy[2 * q + 1]; }
      const v = nFixed + f;
      moved = Math.max(moved, Math.abs(sx - xy[2 * v]), Math.abs(sy - xy[2 * v + 1]));
      xy[2 * v] = sx; xy[2 * v + 1] = sy;
    }
    if (moved < tol) return it;
  }
  return 20000;
}

function pieceOk(m: Motion, k: number): boolean {
  const lines: Moving[] = [];
  for (const f of m.strands) lines.push({ from: f[k], to: f[k + 1] });
  if (m.fade[k] > 0) for (const f of m.loops) lines.push({ from: f[k], to: f[k + 1] });
  for (const f of m.outline) lines.push({ from: f[k], to: f[k + 1] });
  return firstContact(lines) === null;
}

/** The ride motion on the strands and outline of `driven`. */
export function rideOn(c: MorphCluster, driven: Motion, opt: RideOptions = {}): Motion {
  const every = opt.every ?? 0;
  const sub = Math.max(1, opt.sub ?? 1);
  const spacing = (opt.spacing ?? 0.3) * childSide(c);
  const nl = c.loops.length;
  const refStrands = driven.strands.map((f) => f[0]), refOutline = driven.outline.map((f) => f[0]);
  const base = buildSheet(refStrands, refOutline, spacing);
  // circuits get points along their segments so that each segment stays inside a few triangles
  const loopsFrom = c.loops.map((l) => densify(l.from, 0.05 * childSide(c)));
  // tracked points go through the same steps as a last, closed circuit
  if (opt.track) loopsFrom.push(Float64Array.from([...opt.track, opt.track[0], opt.track[1]]));
  const tol = 1e-9 * spacing;
  const foldLimit = Math.max(3, 0.002 * (base.tris.length / 3));

  interface State { sheet: Sheet; rows: Rows; spots: Spots[]; xy: Float64Array; step: number; skipped: number }
  const closeLoop = (l: Float64Array): Float64Array => { l[l.length - 2] = l[0]; l[l.length - 1] = l[1]; return l; };

  /** Follow the sheet from the picture at time ta to the one at tb in n steps. */
  const advance = (s0: State, ta: number, tb: number, n: number, final: boolean): { s: State; worst: number; sweeps: number; here: Float64Array[] } => {
    const s: State = { ...s0, xy: Float64Array.from(s0.xy) };
    let worst = 0, sweeps = 0, here: Float64Array[] = [];
    for (let j = 1; j <= n; j++) {
      const now = pictureAt(driven, j === n ? tb : ta + ((tb - ta) * j) / n);
      setFixed(s.sheet, now.strands, now.outline, s.xy);
      sweeps += relax(s.rows, s.sheet.nFixed, s.xy, tol);
      worst = Math.max(worst, foldedCount(s.xy, s.sheet.tris));
      here = s.spots.map((p) => closeLoop(carry(p, s.sheet.tris, s.xy)));
      s.step++;
      if (every > 0 && s.step % every === 0 && !(final && j === n)) {
        // a new sheet at this picture, with new Steiner points; if it cannot be made the sheet goes on as it was
        try {
          const made = buildSheet(now.strands, now.outline, spacing, 1 + s.step);
          const madeRows = meanValueRows(made);
          const madeSpots = here.map((l) => locate(made.xy, made.tris, l));
          s.sheet = made; s.rows = madeRows; s.spots = madeSpots; s.xy = Float64Array.from(made.xy);
        } catch { s.skipped++; }
      }
    }
    return { s, worst, sweeps, here };
  };

  /** Everything at the given increasing times; knots after the first start from the previous one. */
  const run = (times: readonly number[]): Motion & { folded: number[]; iterations: number[]; skipped: number; tracked: Float64Array[] } => {
    const sheet0 = base;
    let state: State = { sheet: sheet0, rows: meanValueRows(sheet0), spots: loopsFrom.map((l) => locate(sheet0.xy, sheet0.tris, l)), xy: Float64Array.from(sheet0.xy), step: 0, skipped: 0 };
    const strands: Float64Array[][] = driven.strands.map((f) => [f[0]]);
    const sides: Float64Array[][] = driven.outline.map((f) => [f[0]]);
    const loops: Float64Array[][] = loopsFrom.map((l) => [l]);
    const folded: number[] = [0], iterations: number[] = [0];
    for (let k = 1; k < times.length; k++) {
      // between two knots the sheet is followed in `sub` smaller steps, more if triangles fold
      let n = sub, r = advance(state, times[k - 1], times[k], n, k === times.length - 1);
      while (r.worst > foldLimit && n < 16 * sub) { n *= 2; r = advance(state, times[k - 1], times[k], n, k === times.length - 1); }
      state = r.s;
      folded.push(r.worst); iterations.push(r.sweeps);
      const pic = pictureAt(driven, times[k]);
      strands.forEach((f, i) => f.push(pic.strands[i]));
      sides.forEach((f, i) => f.push(pic.outline[i]));
      r.here.forEach((l, i) => loops[i].push(l));
    }
    const skipped = state.skipped;
    const area0 = loopsFrom.slice(0, nl).reduce((s, l) => s + enclosed(l), 0);
    const fade = times.map((t, k) => {
      if (k === times.length - 1) return 0;
      if (opt.fade !== 'area' || !(area0 > 0)) return 1 - t;
      const a = loops.slice(0, nl).reduce((s, f) => s + enclosed(f[k]), 0);
      return Math.max(0, Math.min(1 - t, a / area0));
    });
    return { name: 'ride', times, strands, loops: loops.slice(0, nl), outline: sides, fade, folded, iterations, skipped, tracked: opt.track ? loops[nl].map((l) => l.slice(0, opt.track!.length)) : [] };
  };

  let times = [...driven.times];
  let out = run(times);
  // circuits are not part of the driver's test: split the pieces they touch in or are touched in
  for (let guard = 0; guard < 8 && nl > 0 && times.length < 64; guard++) {
    const bad: number[] = [];
    for (let k = 0; k + 1 < times.length; k++) if (!pieceOk(out, k)) bad.push(k);
    if (!bad.length) break;
    const next = [...times];
    for (const k of bad) if (next.length < 64) next.push((times[k] + times[k + 1]) / 2);
    times = next.sort((a, b) => a - b);
    out = run(times);
  }
  lastReport.value = {
    driver: driven.name, vertices: base.xy.length / 2, triangles: base.tris.length / 3,
    folded: out.folded, iterations: out.iterations, skipped: out.skipped, tracked: out.tracked,
  };
  return out;
}

export function build(c: MorphCluster): Motion {
  let driven = flow(c);
  if (certify(driven).contact !== null) driven = meshThenWeights(c);
  return rideOn(c, driven, { fade: 'linear' });
}
