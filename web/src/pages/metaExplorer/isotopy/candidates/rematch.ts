/**
 * A motion that keeps the straight-piece form and changes only which point
 * of a strand goes to which point of the metatile's line.
 *
 * The outline moves as (1 − t)·from + t·to, g(t) = t. Strands start as the
 * children's lines cut at fan-triangle edges (`carryLine`). The mesh carries
 * every point to `mesh` at t = 1. A point's target on the metatile's cubic is
 * not the one of equal share of length but one read from `mesh`, made
 * non-decreasing along the strand with the ends pinned to 0 and 1. Circuits
 * are carried by the mesh and fade as 1 − t.
 */
import type { MorphCluster } from '../../cluster';
import { lineShape, linePoint, sidesApart, type LineShape } from '../../curves';
import { carryLine, type Carried } from '../carried';
import type { Motion } from '../motion';

type Mode = 'length' | 'mesh' | 'chord';

export interface Options {
  mode: Mode;
  /** For mode 'mesh' or 'chord': the weight of that parameter against by-length (1 = all of it). */
  weight?: number;
  /** How the parameters are made non-decreasing. */
  monotone?: 'pava' | 'max';
  /** The share of by-length mixed in afterwards so that parameters strictly increase (default 1e-3). */
  strict?: number;
  /** Two pieces: the share of the way (in time) to the middle knot, and how far toward the target the middle picture is pushed (0 to 1). */
  middle?: { at: number; push: number };
  /** One more final piece of this length in time that slides the points along the cubic to by-length parameters; 0 or omitted: none. */
  slide?: number;
}

interface Prep {
  readonly carried: Carried;
  readonly big: LineShape;
  /** Parameter per point by share of length (what the page does). */
  readonly byLength: Float64Array;
  /** The strand's start and end vertex ids, to pin its ends. */
  readonly va: number; readonly vb: number;
}

const sidesOf = (c: MorphCluster, xy: Float64Array): Float64Array[] =>
  c.sides.map((side) => Float64Array.from(side.flatMap((v) => [xy[2 * v], xy[2 * v + 1]])));

const closed = (xy: Float64Array): Float64Array => {
  const out = Float64Array.from(xy), n = out.length;
  out[n - 2] = out[0]; out[n - 1] = out[1];
  return out;
};

export function prepare(c: MorphCluster): Prep[] {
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
  return c.strands.map((s) => {
    const k = carryLine(c, s);
    const va = flat[s.ends!.p], vb = flat[s.ends!.q], Ja = sideOf[s.ends!.p], Jb = sideOf[s.ends!.q];
    const na = normal(Ja), nb = normal(Jb);
    const big = lineShape(T[2 * va], T[2 * va + 1], T[2 * vb], T[2 * vb + 1], na[0], na[1], nb[0], nb[1], sidesApart(Ja, Jb));
    const n = k.from.length / 2;
    const from = Float64Array.from(k.from);
    from[0] = F[2 * va]; from[1] = F[2 * va + 1]; from[2 * n - 2] = F[2 * vb]; from[2 * n - 1] = F[2 * vb + 1];
    const byLength = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const j = k.source[i], u = k.share[i];
      byLength[i] = s.along![j] + (s.along![j + 1] - s.along![j]) * u;
    }
    byLength[0] = 0; byLength[n - 1] = 1;
    return { carried: { ...k, from }, big, byLength, va, vb };
  });
}

/** Nearest parameter on the cubic to each mesh image. */
function nearest(big: LineShape, xy: Float64Array, samples = 2000): Float64Array {
  const pts = new Float64Array(2 * (samples + 1));
  for (let k = 0; k <= samples; k++) linePoint(big, k / samples, pts, 2 * k);
  const n = xy.length / 2, out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let best = Infinity, bk = 0;
    for (let k = 0; k <= samples; k++) {
      const d = (pts[2 * k] - xy[2 * i]) ** 2 + (pts[2 * k + 1] - xy[2 * i + 1]) ** 2;
      if (d < best) { best = d; bk = k; }
    }
    // refine between the neighbours
    let lo = Math.max(0, bk - 1) / samples, hi = Math.min(samples, bk + 1) / samples;
    const q = [0, 0];
    const dist = (s: number): number => { linePoint(big, s, q, 0); return (q[0] - xy[2 * i]) ** 2 + (q[1] - xy[2 * i + 1]) ** 2; };
    for (let it = 0; it < 30; it++) {
      const a = lo + (hi - lo) / 3, b = hi - (hi - lo) / 3;
      if (dist(a) < dist(b)) hi = b; else lo = a;
    }
    out[i] = (lo + hi) / 2;
  }
  return out;
}

/** Parameter along the chord between the ends of each mesh image, clamped to [0, 1]. */
function alongChord(big: LineShape, xy: Float64Array): Float64Array {
  const dx = big.qx - big.px, dy = big.qy - big.py, len = dx * dx + dy * dy;
  const n = xy.length / 2, out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.max(0, Math.min(1, ((xy[2 * i] - big.px) * dx + (xy[2 * i + 1] - big.py) * dy) / len));
  return out;
}

/** The closest non-decreasing sequence in least squares (pool adjacent violators), ends pinned to 0 and 1. */
export function isotonic(v: Float64Array): Float64Array {
  const n = v.length;
  const val: number[] = [], cnt: number[] = [];
  for (let i = 0; i < n; i++) {
    val.push(v[i]); cnt.push(1);
    while (val.length > 1 && val[val.length - 2] > val[val.length - 1]) {
      const b = val.pop()!, w = cnt.pop()!;
      const a = val.pop()!, u = cnt.pop()!;
      val.push((a * u + b * w) / (u + w)); cnt.push(u + w);
    }
  }
  const out = new Float64Array(n);
  let k = 0;
  val.forEach((x, g) => { for (let r = 0; r < cnt[g]; r++) out[k++] = x; });
  out[0] = 0; out[n - 1] = 1;
  return out;
}

/** Running maximum from the start averaged with the running minimum from the end: non-decreasing, ends pinned. */
export function runningBounds(v: Float64Array): Float64Array {
  const n = v.length, hi = new Float64Array(n), lo = new Float64Array(n);
  let m = -Infinity;
  for (let i = 0; i < n; i++) { m = Math.max(m, v[i]); hi[i] = m; }
  m = Infinity;
  for (let i = n - 1; i >= 0; i--) { m = Math.min(m, v[i]); lo[i] = m; }
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = (hi[i] + lo[i]) / 2;
  out[0] = 0; out[n - 1] = 1;
  return out;
}

const onCubic = (big: LineShape, params: ArrayLike<number>): Float64Array => {
  const out = new Float64Array(2 * params.length);
  for (let i = 0; i < params.length; i++) linePoint(big, params[i], out, 2 * i);
  return out;
};

const mixTo = (a: Float64Array, b: Float64Array, u: number): Float64Array => {
  if (u === 0) return a;
  if (u === 1) return b;
  const out = new Float64Array(a.length);
  for (let i = 0; i < out.length; i++) out[i] = a[i] + (b[i] - a[i]) * u;
  return out;
};

/** The parameters each point of each strand is sent to under the options. */
export function parameters(preps: readonly Prep[], opt: Options): Float64Array[] {
  return preps.map((p) => {
    if (opt.mode === 'length') return p.byLength;
    const raw = opt.mode === 'mesh' ? nearest(p.big, p.carried.mesh) : alongChord(p.big, p.carried.mesh);
    const w = opt.weight ?? 1;
    const mixed = new Float64Array(raw.length);
    for (let i = 0; i < raw.length; i++) mixed[i] = w * raw[i] + (1 - w) * p.byLength[i];
    const mono = opt.monotone === 'max' ? runningBounds(mixed) : isotonic(mixed);
    // a plateau would put points on top of each other at t = 1: pull a little toward the by-length parameters
    const e = opt.strict ?? 1e-3;
    return mono.map((x, i) => (1 - e) * x + e * p.byLength[i]);
  });
}

export function buildWith(c: MorphCluster, opt: Options, name = 'rematch'): Motion {
  const preps = prepare(c);
  const params = parameters(preps, opt);
  const target = preps.map((p, i) => onCubic(p.big, params[i]));
  const page = preps.map((p) => onCubic(p.big, p.byLength));
  const from = preps.map((p) => p.carried.from);
  // the mesh picture at t = 1, with the ends as in the cubic
  const mesh = preps.map((p, i) => { const m = Float64Array.from(p.carried.mesh); m.set(target[i].subarray(0, 2), 0); m.set(target[i].subarray(target[i].length - 2), m.length - 2); return m; });

  const times: number[] = [0];
  const strands: Float64Array[][] = from.map((f) => [f]);
  const addKnot = (t: number, pic: (i: number) => Float64Array): void => { times.push(t); strands.forEach((s, i) => s.push(pic(i))); };
  const slide = opt.slide ?? 0;
  const lastT = 1 - slide;
  if (opt.middle) {
    const { at, push } = opt.middle;
    addKnot(at, (i) => {
      const wTime = mixTo(from[i], mesh[i], at), out = new Float64Array(wTime.length);
      for (let k = 0; k < out.length; k++) out[k] = wTime[k] + push * (target[i][k] - mesh[i][k]);
      return out;
    });
  }
  if (slide > 0) {
    addKnot(lastT, (i) => mixTo(from[i], target[i], lastT));
    addKnot(1, (i) => page[i]);
  } else addKnot(1, (i) => target[i]);

  const F = sidesOf(c, c.from), T = sidesOf(c, c.to);
  const outline = F.map((f, J) => times.map((t) => mixTo(f, T[J], t)));
  const loops = c.loops.map((l) => {
    const k = carryLine(c, l);
    const a = closed(k.from), b = closed(k.mesh);
    return times.map((t) => mixTo(a, b, t));
  });
  return { name, times, strands, loops, outline, fade: times.map((t) => 1 - t) };
}

/** The distance from the last knot's polyline to the page's t = 1 polyline, both ways, as the largest of the points' distances. */
export function lastKnotGap(c: MorphCluster, m: Motion): number {
  const seg = (px: number, py: number, ax: number, ay: number, bx: number, by: number): number => {
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    const s = len === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len));
    return Math.hypot(px - ax - s * dx, py - ay - s * dy);
  };
  const toLine = (xy: ArrayLike<number>, line: ArrayLike<number>): number => {
    let best = Infinity;
    for (let i = 0; i + 3 < line.length; i += 2) best = Math.min(best, seg(xy[0], xy[1], line[i], line[i + 1], line[i + 2], line[i + 3]));
    return best;
  };
  let worst = 0;
  c.strands.forEach((s, i) => {
    const a = m.strands[i][m.times.length - 1];
    for (let k = 0; k < a.length; k += 2) worst = Math.max(worst, toLine([a[k], a[k + 1]], s.to));
    for (let k = 0; k < s.to.length; k += 2) worst = Math.max(worst, toLine([s.to[k], s.to[k + 1]], a));
  });
  return worst;
}

export function build(c: MorphCluster): Motion {
  return buildWith(c, { mode: 'mesh', monotone: 'pava' });
}
