/**
 * Strings that shorten while a repulsion keeps them apart.
 *
 * The mesh carries the lines over t in [0, T1]. Inside the fixed hexagon the
 * strands then start at W (the mesh's picture) and are moved to the metatile's
 * cubics M by gradient steps on
 *
 *   E = tension * length  +  repulsion  +  attraction(r) * sum |x - target on M|^2
 *
 * Repulsion is the simple form: each interior point is pushed away from the
 * nearest point of every segment within a radius R, along the separation, with
 * force k((R/d)^p - 1). Segments of the point's own line count, weighted from 0 to 1 as the way
 * along the line grows from 1.2 d to 2 d. The outline's sides push too, weighted
 * down within R (along the line) of the strand's own ends. This is not the
 * exact gradient of an energy: a point feels the segments, the segments' ends
 * feel the points through their own turn.
 *
 * Tension and attraction are taken implicitly (a tridiagonal solve per
 * strand), repulsion explicitly, then the points are redistributed along the
 * line to even arc shares, which slide to the carried points' shares as the
 * flow ends. A step is kept only when `firstContact` finds no touch for it.
 * Circuits are closed strings in the same flow with no attraction; they are
 * drawn until r = FADE_END and then frozen.
 */
import type { MorphCluster } from '../../cluster';
import { linePoint } from '../../curves';
import { firstContact, type Moving } from '../certificate';
import type { Motion } from '../motion';
import { prepare, type Prob } from './flow';

export const about = 'Strings shorten under tension while a repulsive force keeps lines apart, so they glide round each other with even gaps; circuits are strings too and get pushed along.';

export interface Params {
  readonly T1: number;
  /** Repulsion radius as a multiple of (hexagon area / total length of M). */
  readonly radius: number;
  readonly power: number;
  /** Repulsion strength (distance per unit time, per unit of ((R/d)^p - 1)). */
  readonly rep: number;
  /** Tension: the rate at which a point moves to its neighbours' mean. */
  readonly tension: number;
  readonly pull0: number; readonly pull1: number;
  /** Circuits' tension multiplier. */
  readonly loopTension: number;
  readonly maxStep: number;
  /** A point moves at most this share of its distance to the nearest other line per step. */
  readonly clip: number;
  /** Rows of the target: knots at most. */
  readonly knots: number;
  /** Hold repulsion in the flow's first share, then fade it out between these progresses. */
  readonly repFade: readonly [number, number];
  /** A step is refused if it leaves a point nearer to another line than this share of the least gap at the start (unless it was already nearer). */
  readonly floor: number;
}

export const DEFAULTS: Params = {
  T1: 0.3, radius: 0.3, power: 2, rep: 0.05, tension: 20, pull0: 0.3, pull1: 60, loopTension: 1,
  maxStep: 0.01, clip: 0.35, knots: 48, repFade: [0.6, 0.95], floor: 0.3,
};

const FADE_END = 0.5;
const smooth = (x: number, a: number, b: number): number => { const u = Math.max(0, Math.min(1, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
const isClosed = (xy: Float64Array): boolean => { const n = xy.length / 2; return n > 2 && xy[0] === xy[2 * n - 2] && xy[1] === xy[2 * n - 1]; };

/** The line's points at arc shares f (0 = first point, 1 = last); ends kept exactly. */
function resample(xy: Float64Array, f: ArrayLike<number>): Float64Array {
  const n = xy.length / 2, cum = new Float64Array(n);
  for (let j = 1; j < n; j++) cum[j] = cum[j - 1] + Math.hypot(xy[2 * j] - xy[2 * j - 2], xy[2 * j + 1] - xy[2 * j - 1]);
  const tot = cum[n - 1], out = new Float64Array(xy.length);
  if (!(tot > 0)) return Float64Array.from(xy);
  let s = 0;
  for (let j = 0; j < n; j++) {
    const want = f[j] * tot;
    while (s < n - 2 && cum[s + 1] < want) s++;
    const l = cum[s + 1] - cum[s], u = l > 0 ? Math.max(0, Math.min(1, (want - cum[s]) / l)) : 0;
    out[2 * j] = xy[2 * s] + (xy[2 * s + 2] - xy[2 * s]) * u; out[2 * j + 1] = xy[2 * s + 1] + (xy[2 * s + 3] - xy[2 * s + 1]) * u;
  }
  out[0] = xy[0]; out[1] = xy[1]; out[2 * n - 2] = xy[2 * n - 2]; out[2 * n - 1] = xy[2 * n - 1];
  return out;
}

/** Shares moved from the line's present arc shares toward f by the fraction 1 - exp(-SPACE h). */
const SPACE = 30;
function slide(xy: Float64Array, f: ArrayLike<number>, h: number): Float64Array {
  const n = xy.length / 2, cum = new Float64Array(n), out = new Float64Array(n), w = 1 - Math.exp(-SPACE * h);
  for (let j = 1; j < n; j++) cum[j] = cum[j - 1] + Math.hypot(xy[2 * j] - xy[2 * j - 2], xy[2 * j + 1] - xy[2 * j - 1]);
  for (let j = 0; j < n; j++) out[j] = (1 - w) * (cum[n - 1] > 0 ? cum[j] / cum[n - 1] : f[j]) + w * f[j];
  return out;
}

interface Seg { li: number; s: number }

/** Repulsive displacement rates per interior point, and each point's distance to the nearest other part (capped at R). */
function repulsion(lines: readonly Float64Array[], hex: readonly Float64Array[], R: number, pw: number, k: number): { v: Float64Array[]; near: Float64Array[] } {
  const all = [...lines, ...hex];
  const segs: Seg[] = [];
  const grid = new Map<number, number[]>();
  const W = 1 << 15;
  let minX = Infinity, minY = Infinity;
  for (const xy of all) for (let i = 0; i < xy.length; i += 2) { minX = Math.min(minX, xy[i]); minY = Math.min(minY, xy[i + 1]); }
  all.forEach((xy, li) => {
    for (let s = 0; s + 1 < xy.length / 2; s++) {
      const id = segs.length;
      segs.push({ li, s });
      const ax = Math.floor((Math.min(xy[2 * s], xy[2 * s + 2]) - minX) / R), bx = Math.floor((Math.max(xy[2 * s], xy[2 * s + 2]) - minX) / R);
      const ay = Math.floor((Math.min(xy[2 * s + 1], xy[2 * s + 3]) - minY) / R), by = Math.floor((Math.max(xy[2 * s + 1], xy[2 * s + 3]) - minY) / R);
      for (let gx = ax; gx <= bx; gx++) for (let gy = ay; gy <= by; gy++) {
        const key = gx * W + gy, l = grid.get(key);
        if (l) l.push(id); else grid.set(key, [id]);
      }
    }
  });
  const cums = all.map((xy) => {
    const c = new Float64Array(xy.length / 2);
    for (let j = 1; j < c.length; j++) c[j] = c[j - 1] + Math.hypot(xy[2 * j] - xy[2 * j - 2], xy[2 * j + 1] - xy[2 * j - 1]);
    return c;
  });
  const v = lines.map((xy) => new Float64Array(xy.length)), near = lines.map((xy) => new Float64Array(xy.length / 2).fill(R));
  const seen = new Set<number>();
  for (let li = 0; li < lines.length; li++) {
    const xy = lines[li], n = xy.length / 2, closed = isClosed(xy), cum = cums[li], tot = cum[n - 1];
    for (let p = closed ? 0 : 1; p < (closed ? n - 1 : n - 1); p++) {
      const x = xy[2 * p], y = xy[2 * p + 1];
      const endArc = closed ? R : Math.min(cum[p], tot - cum[p]);
      const gx0 = Math.floor((x - R - minX) / R), gx1 = Math.floor((x + R - minX) / R);
      const gy0 = Math.floor((y - R - minY) / R), gy1 = Math.floor((y + R - minY) / R);
      seen.clear();
      let fx = 0, fy = 0, nearest = R;
      for (let gx = gx0; gx <= gx1; gx++) for (let gy = gy0; gy <= gy1; gy++) {
        const list = grid.get(gx * W + gy);
        if (!list) continue;
        for (const id of list) {
          if (seen.has(id)) continue;
          seen.add(id);
          const g = segs[id], z = all[g.li], s = g.s;
          const own = g.li === li;
          if (own && (s === p - 1 || s === p)) continue;
          if (own && closed && ((p === 0 && s === n - 2) || (p === n - 1 && s === 0))) continue;
          const ax = z[2 * s], ay = z[2 * s + 1], dx = z[2 * s + 2] - ax, dy = z[2 * s + 3] - ay, len = dx * dx + dy * dy;
          const u = len > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len)) : 0;
          const qx = ax + dx * u, qy = ay + dy * u, ex = x - qx, ey = y - qy, d = Math.hypot(ex, ey);
          if (d >= R || d === 0) continue;
          let weight = 1;
          if (own) {
            const c = cums[li], a = Math.abs(c[s] + (c[s + 1] - c[s]) * u - cum[p]), arc = closed ? Math.min(a, tot - a) : a;
            weight = smooth(arc / d, 1.2, 2);
          } else weight = smooth(endArc, 0, R);
          if (weight === 0) continue;
          nearest = Math.min(nearest, d / weight);
          const f = (k * weight * ((R / d) ** pw - 1)) / d;
          fx += f * ex; fy += f * ey;
        }
      }
      v[li][2 * p] = fx; v[li][2 * p + 1] = fy; near[li][p] = nearest;
    }
  }
  return { v, near };
}

/** One implicit solve along an open line with ends fixed: (1 + h(b + 2a)) q_j - h a (q_{j-1} + q_{j+1}) = p_j + h (b m_j + f_j). */
function solveOpen(xy: Float64Array, m: Float64Array | null, f: Float64Array, h: number, a: number, b: number): Float64Array {
  const n = xy.length / 2, out = Float64Array.from(xy);
  if (n < 3) return out;
  const M = n - 2, d = 1 + h * (b + 2 * a), o = -h * a;
  const cp = new Float64Array(M), xs = new Float64Array(M), ys = new Float64Array(M);
  for (let k = 0; k < M; k++) {
    const j = k + 1;
    let rx = xy[2 * j] + h * f[2 * j] + (m ? h * b * m[2 * j] : 0), ry = xy[2 * j + 1] + h * f[2 * j + 1] + (m ? h * b * m[2 * j + 1] : 0);
    if (k === 0) { rx -= o * xy[0]; ry -= o * xy[1]; }
    if (k === M - 1) { rx -= o * xy[2 * n - 2]; ry -= o * xy[2 * n - 1]; }
    const den = k === 0 ? d : d - o * cp[k - 1];
    cp[k] = o / den;
    xs[k] = (rx - (k === 0 ? 0 : o * xs[k - 1])) / den;
    ys[k] = (ry - (k === 0 ? 0 : o * ys[k - 1])) / den;
  }
  for (let k = M - 2; k >= 0; k--) { xs[k] -= cp[k] * xs[k + 1]; ys[k] -= cp[k] * ys[k + 1]; }
  for (let k = 0; k < M; k++) { out[2 * (k + 1)] = xs[k]; out[2 * (k + 1) + 1] = ys[k]; }
  return out;
}

/** The same on a closed line (last point = first), by Jacobi sweeps. */
function solveClosed(xy: Float64Array, f: Float64Array, h: number, a: number): Float64Array {
  const n = xy.length / 2 - 1, out = Float64Array.from(xy);
  let cur = new Float64Array(2 * n), nxt = new Float64Array(2 * n);
  for (let i = 0; i < 2 * n; i++) cur[i] = xy[i];
  const d = 1 + 2 * h * a;
  for (let sweep = 0; sweep < 60; sweep++) {
    for (let j = 0; j < n; j++) {
      const l = (j + n - 1) % n, r = (j + 1) % n;
      for (let c = 0; c < 2; c++) nxt[2 * j + c] = (xy[2 * j + c] + h * f[2 * j + c] + h * a * (cur[2 * l + c] + cur[2 * r + c])) / d;
    }
    [cur, nxt] = [nxt, cur];
  }
  for (let i = 0; i < 2 * n; i++) out[i] = cur[i];
  out[2 * n] = out[0]; out[2 * n + 1] = out[1];
  return out;
}

export interface Flow {
  readonly rho: number[];
  readonly pics: Float64Array[][];
  readonly loopPics: Float64Array[][];
  readonly stuck: number | null;
  readonly steps: number; readonly rejected: number;
  readonly radius: number;
  readonly endOk: boolean;
  readonly why: unknown;
}

export function runRepulsive(p: Prob, prm: Params): Flow {
  const ns = p.W.length;
  let total = 0;
  for (const m of p.M) for (let i = 0; i + 3 < m.length; i += 2) total += Math.hypot(m[i + 2] - m[i], m[i + 3] - m[i + 1]);
  let area = 0;
  {
    const ring: number[] = [];
    for (const s of p.hex) for (let i = 0; i + 1 < s.length; i += 2) ring.push(s[i], s[i + 1]);
    // the sides together bound a hexagon; its area from the extreme radius
    let r = 0;
    for (let i = 0; i < ring.length; i += 2) r = Math.max(r, Math.hypot(ring[i], ring[i + 1]));
    area = 2.598 * r * r;
  }
  const R = prm.radius * (area / total);
  let P = p.W.map((w) => Float64Array.from(w));
  let L = p.loops.map((l) => Float64Array.from(l.mesh));
  const loopsVisible = (r: number): boolean => r < FADE_END;
  const rho: number[] = [0], pics: Float64Array[][] = [P.map((x) => Float64Array.from(x))], loopPics: Float64Array[][] = [L.map((x) => Float64Array.from(x))];
  const pt = [0, 0];
  let r = 0, h = prm.maxStep / 4, steps = 0, rejected = 0, stuck: number | null = null;
  const fracs = (i: number, n: number, kap: number): Float64Array => {
    const f = new Float64Array(n);
    for (let j = 0; j < n; j++) f[j] = (1 - kap) * (j / (n - 1)) + kap * p.tau0[i][j];
    return f;
  };
  let endSteps = 0, floor = 0, nearMin = Infinity;
  let why: unknown = null;
  for (;;) {
    if (process.env.STOP_R && r > Number(process.env.STOP_R)) break;
    const rc = Math.min(r, 1);
    const kap = smooth(rc, 0.55, 0.95);
    const att = prm.pull0 + prm.pull1 * rc * rc;
    const repK = prm.rep * (1 - smooth(rc, prm.repFade[0], prm.repFade[1]));
    const visible = loopsVisible(rc);
    const lines = visible ? [...P, ...L] : [...P];
    const { v: rv, near } = repulsion(lines, p.hex, R, prm.power, repK);
    nearMin = Infinity;
    for (const a of near) for (let j = 0; j < a.length; j++) nearMin = Math.min(nearMin, a[j]);
    for (;;) {
      const Q: Float64Array[] = [];
      for (let i = 0; i < ns; i++) {
        const xy = P[i], n = xy.length / 2, f = fracs(i, n, kap);
        const m = new Float64Array(xy.length);
        for (let j = 0; j < n; j++) { linePoint(p.shapes[i], f[j], pt, 0); m[2 * j] = pt[0]; m[2 * j + 1] = pt[1]; }
        m[0] = xy[0]; m[1] = xy[1]; m[2 * n - 2] = xy[2 * n - 2]; m[2 * n - 1] = xy[2 * n - 1];
        // clip the repulsive rate so that no point moves more than a share of its gap
        const fv = new Float64Array(xy.length);
        for (let j = 1; j < n - 1; j++) {
          let vx = rv[i][2 * j], vy = rv[i][2 * j + 1];
          const mag = Math.hypot(vx, vy), cap = (prm.clip * near[i][j]) / h;
          if (mag > cap) { vx *= cap / mag; vy *= cap / mag; }
          fv[2 * j] = vx; fv[2 * j + 1] = vy;
        }
        // with a late `kap` the target is the exact cubic; before, it is the cubic at the same share of this line
        let q = solveOpen(xy, m, fv, h, prm.tension * (1 - 0.7 * smooth(rc, 0.7, 1)), att);
        q = resample(q, slide(q, f, h));
        Q.push(q);
      }
      const QL: Float64Array[] = [];
      if (visible) for (let i = 0; i < L.length; i++) {
        const xy = L[i], n = xy.length / 2, fv = new Float64Array(xy.length);
        for (let j = 0; j < n - 1; j++) {
          let vx = rv[ns + i][2 * j], vy = rv[ns + i][2 * j + 1];
          const mag = Math.hypot(vx, vy), cap = (prm.clip * near[ns + i][j]) / h;
          if (mag > cap) { vx *= cap / mag; vy *= cap / mag; }
          fv[2 * j] = vx; fv[2 * j + 1] = vy;
        }
        let q = solveClosed(xy, fv, h, prm.tension * prm.loopTension);
        const f = new Float64Array(n);
        for (let j = 0; j < n; j++) f[j] = j / (n - 1);
        q = resample(q, slide(q, f, h));
        q[2 * n - 2] = q[0]; q[2 * n - 1] = q[1];
        QL.push(q);
      }
      const moving: Moving[] = [...P.map((x, i) => ({ from: x, to: Q[i] })), ...p.hex.map((x) => ({ from: x, to: x }))];
      if (visible) L.forEach((x, i) => moving.push({ from: x, to: QL[i] }));
      let hit = firstContact(moving);
      if (!hit) {
        const rn = repulsion(visible ? [...Q, ...QL] : Q, p.hex, R, prm.power, 0).near;
        let lo = Infinity;
        for (const a of rn) for (let j = 0; j < a.length; j++) lo = Math.min(lo, a[j]);
        if (floor === 0) floor = prm.floor * lo;
        if (process.env.DBG && h < 1e-8) { let m2 = Infinity, md = 0, wi = -1, wj = -1; Q.forEach((q, i) => { for (let j = 2; j < q.length - 2; j++) { const dd = Math.abs(q[j] - P[i][j]); if (dd > md) md = dd; } }); const nr = repulsion(visible ? [...Q, ...QL] : Q, p.hex, R, prm.power, 0).near; nr.forEach((a, i) => a.forEach((v, j) => { if (v < m2) { m2 = v; wi = i; wj = j; } })); console.log("lo", lo, "maxmove", md, "worst", wi, wj, m2, "P near", nearMin, visible); }
        if (lo < floor && lo < nearMin) hit = { t: 0, line: -1, point: -1, onLine: -1, segment: -1 };
      }
      if (!hit) {
        P = Q; if (visible) L = QL;
        r += h; steps++;
        if (process.env.DBG && steps % 10 === 0) console.log("step", steps, "r", r.toFixed(4), "h", h, "rss", Math.round(process.memoryUsage().rss / 1e6), "rej", rejected);
        rho.push(Math.min(r, 1)); pics.push(P.map((x) => Float64Array.from(x))); loopPics.push(L.map((x) => Float64Array.from(x)));
        h = Math.min(prm.maxStep, h * 1.4);
        break;
      }
      rejected++;
      h /= 2;
      if (h < 1e-9) { stuck = r; why = null; break; }
    }
    if (stuck !== null) break;
    if (r >= 1) {
      endSteps++;
      let worst = 0;
      P.forEach((x, i) => { for (let j = 0; j < x.length; j++) worst = Math.max(worst, Math.abs(x[j] - p.M[i][j])); });
      if (worst < 1e-3 * R || endSteps > 40) break;
    }
  }
  const last = P;
  const endOk = firstContact([...last.map((f, i) => ({ from: f, to: p.M[i] })), ...p.hex.map((x) => ({ from: x, to: x }))]) === null;
  return { rho, pics, loopPics, stuck, steps, rejected, radius: R, endOk, why };
}

export const lastNote: { value: { flow: Flow | null } } = { value: { flow: null } };

const sidesAt = (c: MorphCluster, g: number): Float64Array[] =>
  c.sides.map((side) => Float64Array.from(side.flatMap((v) => [(1 - g) * c.from[2 * v] + g * c.to[2 * v], (1 - g) * c.from[2 * v + 1] + g * c.to[2 * v + 1]])));

function disp(a: readonly Float64Array[], b: readonly Float64Array[]): number {
  let d = 0;
  for (let i = 0; i < a.length; i++) for (let k = 0; k < a[i].length; k += 2) d += Math.hypot(a[i][k] - b[i][k], a[i][k + 1] - b[i][k + 1]);
  return d;
}

export function buildWith(c: MorphCluster, prm: Params): Motion {
  const p = prepare(c, 1);
  const fl = runRepulsive(p, prm);
  lastNote.value = { flow: fl };
  const hex = p.hex.map((x) => ({ from: x, to: x }));
  // pictures: the flow's, then the exact M; circuits as the flow left them
  const S = [...fl.pics.slice(0, -1), p.M], LS = fl.loopPics;
  while (LS.length < S.length) LS.push(LS[LS.length - 1]);
  const rhoOf = [...fl.rho.slice(0, -1), 1];
  const fadeOf = (r: number): number => Math.max(0, 1 - r / FADE_END);
  const ok = (a: number, b: number): boolean => {
    const lines: Moving[] = [...S[a].map((f, i) => ({ from: f, to: S[b][i] })), ...hex];
    if (fadeOf(rhoOf[a]) > 0) LS[a].forEach((l, i) => lines.push({ from: l, to: LS[b][i] }));
    return firstContact(lines) === null;
  };
  const cum = [0];
  for (let k = 1; k < S.length; k++) cum.push(cum[k - 1] + disp(S[k - 1], S[k]));
  const cap = cum[cum.length - 1] / Math.max(4, prm.knots - 2);
  const keep = [0];
  while (keep[keep.length - 1] < S.length - 1) {
    const a = keep[keep.length - 1];
    let best = a + 1;
    for (let b = a + 1; b < S.length; b++) {
      if (cum[b] - cum[a] > cap && b > a + 1) break;
      if (ok(a, b)) best = b;
    }
    keep.push(best);
  }
  const T1 = prm.T1;
  const times = [0, T1], strands: Float64Array[][] = p.from.map((f) => [f]), loops: Float64Array[][] = p.loops.map((l) => [l.from]);
  const fade = [1, 1];
  p.W.forEach((w, i) => strands[i].push(w));
  p.loops.forEach((l, i) => loops[i].push(l.mesh));
  const total = cum[cum.length - 1];
  for (let q = 1; q < keep.length; q++) {
    const k = keep[q];
    times.push(T1 + (1 - T1) * (total > 0 ? cum[k] / total : q / (keep.length - 1)));
    S[k].forEach((x, i) => strands[i].push(x));
    LS[k].forEach((x, i) => loops[i].push(x));
    fade.push(q === keep.length - 1 ? 0 : fadeOf(rhoOf[k]));
  }
  times[times.length - 1] = 1;
  const from = sidesAt(c, 0), to = sidesAt(c, 1);
  const knots = times.length;
  const outline = from.map((f, J) => [f, ...Array.from({ length: knots - 1 }, () => to[J])]);
  return { name: 'repulsive', times, strands, loops, outline, fade };
}

export function build(c: MorphCluster): Motion { return buildWith(c, { ...DEFAULTS, ...JSON.parse(process.env.REP_PARAMS ?? "{}") }); }
