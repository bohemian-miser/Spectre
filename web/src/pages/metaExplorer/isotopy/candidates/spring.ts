/**
 * A motion found by simulating every strand as a string of point masses
 * joined by springs, in the hexagon frame, while the rest length of the
 * springs is shortened from the strand's length in the mesh picture W to its
 * length on the metatile's cubic M. The two ends are pinned on the outline.
 *
 * Forces on a point: the two springs (stiffness EA / initial rest length),
 * a bending term on the second difference, a pull to its point on M that is
 * ramped up near the end, damping, and a log barrier
 * b(d) = -(d - dhat)^2 ln(d / dhat) for d < dhat against the segments of other
 * lines, of the outline and of its own strand more than a few segments away.
 * The barrier is the one of Incremental Potential Contact (Li et al. 2020),
 * written from the paper's formula, no code from the ipc-toolkit.
 *
 * Time stepping is semi-implicit Euler with small steps. A chunk of steps is
 * kept only if `firstContact` finds no touch for the straight move of the
 * chunk and no point is nearer to a segment than a floor; otherwise the chunk
 * is halved and the step size too. The kept pictures are pulled back to the
 * mesh at their own time exactly as in `flow.ts`, so the outline moves with
 * g(t) = t while the lines change.
 *
 * Circuits are closed strings in the same simulation whose rest length goes
 * to a twentieth; their fade is 0 at the last knot and they leave the contact
 * set once it is 0.
 */
import type { MorphCluster } from '../../cluster';
import { linePoint } from '../../curves';
import { firstContact, type Moving } from '../certificate';
import type { Motion } from '../motion';
import { prepare, type Prob } from './flow';

export const about = 'Each strand is a string of springs pinned at its two ends whose rest length is shortened all along, so slack is taken up and a pull runs along the string; circuits are loops of string that shrink and get shoved by the strands.';

export interface SpringParams {
  /** Seconds (simulation time units; the whole motion is 1) a pull takes to run along the longest strand. */
  readonly wave: number;
  /** Damping ratio of the slowest mode of the longest strand; above 1 the picture does not oscillate. */
  readonly zeta: number;
  /** Bending stiffness as a share of EA per mean segment length. */
  readonly bend: number;
  /** Barrier distance as a share of the least distance in W and in M. */
  readonly dhat: number;
  /** The least distance a kept picture may have, as a share of the same. */
  readonly floor: number;
  /** Barrier strength relative to EA. */
  readonly gain: number;
  /** Peak strength of the pull to M relative to EA per mean segment length. */
  readonly attract: number;
  /** 0: every spring is shortened at once. 1: shortening starts at the nearer end... see `from`. */
  readonly reel: number;
  /** With reel: 'ends' shortens from both ends inward, 'one' from the first end only. */
  readonly from: 'ends' | 'one';
  /** Each carried segment is split into this many parts. */
  readonly split: number;
  /** Largest chunk of simulation time between two pictures. */
  readonly chunk: number;
  /** When the rest lengths have reached their end value. */
  readonly restEnd: number;
  /** When the pull to M starts. */
  readonly pullStart: number;
  /** Circuits are drawn until this time. */
  readonly fadeEnd: number;
  readonly maxKnots: number;
}

export const DEFAULTS: SpringParams = {
  wave: 0.3, zeta: 1.5, bend: 0.002, dhat: 0.5, floor: 0.2, gain: 30, attract: 1, reel: 0, from: 'ends', split: 1, chunk: 0.01,
  restEnd: 0.75, pullStart: 0.5, fadeEnd: 0.7, maxKnots: 48,
};

const smooth = (x: number, a: number, b: number): number => { const u = Math.max(0, Math.min(1, (x - a) / (b - a))); return u * u * (3 - 2 * u); };

// ---- strings ----

interface Str {
  readonly closed: boolean;
  /** Distinct points (a closed string's repeated last point is not counted). */
  readonly n: number;
  x: Float64Array; v: Float64Array;
  readonly mass: number;
  readonly r0: Float64Array; readonly r1: Float64Array;
  readonly k: Float64Array;
  /** Where along the string, from 0 to 1, each spring is. */
  readonly pos: Float64Array;
  readonly target: Float64Array | null;
  readonly circuit: boolean;
}

const springs = (s: Str): number => (s.closed ? s.n : s.n - 1);
const nextOf = (s: Str, i: number): number => (i + 1 === s.n ? (s.closed ? 0 : -1) : i + 1);

function makeStr(xy: Float64Array, closed: boolean, to: Float64Array | null, scale: number, ea: number, seg: number): Str {
  const n = closed ? xy.length / 2 - 1 : xy.length / 2;
  const x = Float64Array.from(xy.subarray(0, 2 * n));
  const ns = closed ? n : n - 1;
  const r0 = new Float64Array(ns), r1 = new Float64Array(ns), pos = new Float64Array(ns);
  let tot = 0;
  for (let j = 0; j < ns; j++) {
    const a = j, b = (j + 1) % n;
    r0[j] = Math.hypot(xy[2 * b] - xy[2 * a], xy[2 * b + 1] - xy[2 * a + 1]);
    tot += r0[j];
  }
  const mean = tot / ns;
  for (let j = 0; j < ns; j++) r0[j] = Math.max(r0[j], 0.1 * mean);
  let run = 0;
  for (let j = 0; j < ns; j++) {
    r1[j] = to ? Math.max(Math.hypot(to[2 * j + 2] - to[2 * j], to[2 * j + 3] - to[2 * j + 1]), 0.01 * mean) : scale * r0[j];
    pos[j] = (run + r0[j] / 2) / tot; run += r0[j];
  }
  const k = new Float64Array(ns);
  k.fill(ea / seg);
  return { closed, n, x, v: new Float64Array(2 * n), mass: seg, r0, r1, k, pos, target: to ? Float64Array.from(to) : null, circuit: closed };
}

const out = (s: Str): Float64Array => {
  if (!s.closed) return Float64Array.from(s.x);
  const o = new Float64Array(2 * s.n + 2);
  o.set(s.x); o[2 * s.n] = s.x[0]; o[2 * s.n + 1] = s.x[1];
  return o;
};

// ---- neighbours ----

interface Segment { readonly s: number; readonly a: number; readonly b: number }

class Scan {
  private readonly segs: Segment[] = [];
  private readonly grid = new Map<number, number[]>();
  private readonly hexSegs: Segment[];
  private readonly hexGrid: Map<number, number[]>;
  private readonly W = 1 << 15;
  private static put(grid: Map<number, number[]>, W: number, cell: number, minX: number, minY: number, id: number, x0: number, y0: number, x1: number, y1: number): void {
    const gx0 = Math.floor((Math.min(x0, x1) - minX) / cell), gx1 = Math.floor((Math.max(x0, x1) - minX) / cell);
    const gy0 = Math.floor((Math.min(y0, y1) - minY) / cell), gy1 = Math.floor((Math.max(y0, y1) - minY) / cell);
    for (let gx = gx0; gx <= gx1; gx++) for (let gy = gy0; gy <= gy1; gy++) {
      const key = gx * W + gy, l = grid.get(key);
      if (l) l.push(id); else grid.set(key, [id]);
    }
  }
  /** `base` shares its outline segments (the outline does not move), so only the strings are put in a grid. */
  constructor(private readonly strs: readonly Str[], private readonly hex: readonly Float64Array[], private readonly cell: number, private readonly minX: number, private readonly minY: number, base?: Scan) {
    strs.forEach((s, si) => {
      for (let j = 0; j < springs(s); j++) {
        const b = nextOf(s, j);
        const id = this.segs.length;
        this.segs.push({ s: si, a: j, b });
        Scan.put(this.grid, this.W, cell, minX, minY, id, s.x[2 * j], s.x[2 * j + 1], s.x[2 * b], s.x[2 * b + 1]);
      }
    });
    if (base) { this.hexSegs = base.hexSegs; this.hexGrid = base.hexGrid; return; }
    this.hexSegs = []; this.hexGrid = new Map();
    hex.forEach((h, hi) => {
      for (let j = 0; j + 1 < h.length / 2; j++) {
        const id = this.hexSegs.length;
        this.hexSegs.push({ s: hi, a: j, b: j + 1 });
        Scan.put(this.hexGrid, this.W, cell, minX, minY, id, h[2 * j], h[2 * j + 1], h[2 * j + 2], h[2 * j + 3]);
      }
    });
  }
  /**
   * Calls `fn(si, p, seg, d, u)` for every moving point p of string si and every segment of another part of
   * the picture within `cap` (the outline's segments have `s` of the string count plus the side); stops when fn returns true.
   */
  run(cap: number, fn: (si: number, p: number, seg: Segment, d: number, u: number, cx: number, cy: number) => boolean): boolean {
    const seenA = new Set<number>(), seenB = new Set<number>();
    const n = this.strs.length;
    for (let si = 0; si < n; si++) {
      const s = this.strs[si];
      const lo = s.closed ? 0 : 1, hi = s.closed ? s.n : s.n - 1;
      for (let p = lo; p < hi; p++) {
        const x = s.x[2 * p], y = s.x[2 * p + 1];
        const gx0 = Math.floor((x - cap - this.minX) / this.cell), gx1 = Math.floor((x + cap - this.minX) / this.cell);
        const gy0 = Math.floor((y - cap - this.minY) / this.cell), gy1 = Math.floor((y + cap - this.minY) / this.cell);
        seenA.clear(); seenB.clear();
        for (let gx = gx0; gx <= gx1; gx++) for (let gy = gy0; gy <= gy1; gy++) {
          for (const pass of [0, 1]) {
            const l = (pass === 0 ? this.grid : this.hexGrid).get(gx * this.W + gy);
            if (!l) continue;
            const seen = pass === 0 ? seenA : seenB;
            for (const id of l) {
              if (seen.has(id)) continue;
              seen.add(id);
              const g = pass === 0 ? this.segs[id] : { s: n + this.hexSegs[id].s, a: this.hexSegs[id].a, b: this.hexSegs[id].b };
              if (g.s === si) {
                // the string's own segments near the point do not count
                let d = Math.abs(p - g.a);
                if (s.closed) d = Math.min(d, s.n - d, Math.abs(p - g.b), s.n - Math.abs(p - g.b));
                else d = Math.min(d, Math.abs(p - g.b));
                if (d <= 2) continue;
              }
              const xy = g.s < n ? this.strs[g.s].x : this.hex[g.s - n];
              const ax = xy[2 * g.a], ay = xy[2 * g.a + 1], bx = xy[2 * g.b], by = xy[2 * g.b + 1];
              const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
              const u = len > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len)) : 0;
              const cx = ax + dx * u, cy = ay + dy * u, d = Math.hypot(x - cx, y - cy);
              if (d < cap && fn(si, p, g, d, u, cx, cy)) return true;
            }
          }
        }
      }
    }
    return false;
  }
}

const scanOf = (strs: readonly Str[], hex: readonly Float64Array[], cell: number, base?: Scan): Scan => {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const h of hex) for (let i = 0; i < h.length; i += 2) { minX = Math.min(minX, h[i]); maxX = Math.max(maxX, h[i]); minY = Math.min(minY, h[i + 1]); maxY = Math.max(maxY, h[i + 1]); }
  const pad = 0.1 * Math.max(maxX - minX, maxY - minY);
  return new Scan(strs, hex, Math.max(cell, (Math.max(maxX - minX, maxY - minY) + 2 * pad) / 400), minX - pad, minY - pad, base);
};

/** The least distance from a moving point to another part of the picture, at most `cap`; Infinity if none. */
function nearest(strs: readonly Str[], hex: readonly Float64Array[], cap: number, stopBelow = 0): number {
  const sc = scanOf(strs, hex, cap);
  let best = Infinity;
  sc.run(cap, (_si, _p, _g, d) => { if (d < best) best = d; return best < stopBelow; });
  return best;
}

function leastGap(strs: readonly Str[], hex: readonly Float64Array[]): number {
  let tot = 0, cnt = 0;
  for (const s of strs) for (let j = 0; j < springs(s); j++) { tot += s.r0[j]; cnt++; }
  let cap = (2 * tot) / Math.max(1, cnt);
  for (let k = 0; k < 30; k++, cap *= 2) { const g = nearest(strs, hex, cap); if (g < cap) return g; }
  return nearest(strs, hex, cap);
}

// ---- the simulation ----

export interface State { readonly s: number; readonly pics: Float64Array[]; readonly fade: number }
export interface Sim { readonly states: State[]; readonly dhat: number; readonly floor: number; readonly stuck: number | null; readonly chunks: number; readonly rejected: number; readonly substeps: number }

export function simulate(p: Prob, prm: SpringParams): Sim {
  const ns = p.W.length;
  let lmax = 0;
  for (const w of p.W) { let l = 0; for (let j = 0; j + 1 < w.length / 2; j++) l += Math.hypot(w[2 * j + 2] - w[2 * j], w[2 * j + 3] - w[2 * j + 1]); lmax = Math.max(lmax, l); }
  const c = lmax / prm.wave, ea = c * c;
  const gamma = prm.zeta * 2 * Math.PI * c / lmax;
  let seg = 0, cnt = 0;
  for (const w of p.W) for (let j = 0; j + 1 < w.length / 2; j++) { seg += Math.hypot(w[2 * j + 2] - w[2 * j], w[2 * j + 3] - w[2 * j + 1]); cnt++; }
  seg /= Math.max(1, cnt);
  const strs: Str[] = [...p.W.map((w, i) => makeStr(w, false, p.M[i], 1, ea, seg)), ...p.loops.map((l) => makeStr(l.mesh, true, null, 0.05, ea, seg))];
  const meanSeg = seg;
  const kb = prm.bend * ea / meanSeg;
  const gmin = Math.min(leastGap(strs, p.hex), leastGap(p.M.map((m) => makeStr(m, false, null, 1, ea, seg)), p.hex));
  const dhat = prm.dhat * gmin, floor = prm.floor * gmin;
  // stable step for springs of stiffness EA / seg between masses seg
  const w2 = (4 * ea) / (meanSeg * meanSeg);
  const dtMax = 0.5 / Math.sqrt(w2);
  if (process.env.SPRING_LOG) console.error(`lmax=${lmax} c=${c} meanSeg=${meanSeg} gmin=${gmin} dhat=${dhat} dtMax=${dtMax} strs=${strs.length} pts=${strs.reduce((a, s) => a + s.n, 0)} springW2=${w2}`);

  const fadeAt = (s: number): number => 1 - smooth(s, 0, prm.fadeEnd);
  const live = (s: number): Str[] => (fadeAt(s) > 0 ? strs : strs.slice(0, ns));
  const restAt = (st: Str, j: number, s: number): number => {
    let a: number;
    if (st.circuit) a = smooth(s, 0, prm.fadeEnd);
    else if (prm.reel > 0) {
      const u = prm.from === 'one' ? st.pos[j] : 2 * Math.min(st.pos[j], 1 - st.pos[j]);
      const lag = prm.reel * 0.7 * prm.restEnd * u, width = prm.restEnd - 0.7 * prm.reel * prm.restEnd * 1;
      a = smooth(s, lag, lag + Math.max(0.1, width));
    } else a = smooth(s, 0, prm.restEnd);
    return (1 - a) * st.r0[j] + a * st.r1[j];
  };
  const pull = (s: number): number => prm.attract * ea / meanSeg * smooth(s, prm.pullStart, 1);

  const baseScan = scanOf([], p.hex, dhat);
  const prof = { build: 0, run: 0, chunk: 0 };
  const F = strs.map((s) => new Float64Array(2 * s.n));
  const force = (s: number, act: readonly Str[]): void => {
    for (const st of act) {
      const f = F[strs.indexOf(st)];
      f.fill(0);
      for (let j = 0; j < springs(st); j++) {
        const b = nextOf(st, j);
        const dx = st.x[2 * b] - st.x[2 * j], dy = st.x[2 * b + 1] - st.x[2 * j + 1], len = Math.hypot(dx, dy) || 1e-12;
        const t = st.k[j] * (len - restAt(st, j, s));
        f[2 * j] += (t * dx) / len; f[2 * j + 1] += (t * dy) / len;
        f[2 * b] -= (t * dx) / len; f[2 * b + 1] -= (t * dy) / len;
      }
      const lo = st.closed ? 0 : 1, hi = st.closed ? st.n : st.n - 1;
      for (let j = lo; j < hi; j++) {
        const a = (j + st.n - 1) % st.n, b = (j + 1) % st.n;
        if (!st.closed && (j < 1 || j > st.n - 2)) continue;
        const cx = st.x[2 * a] - 2 * st.x[2 * j] + st.x[2 * b], cy = st.x[2 * a + 1] - 2 * st.x[2 * j + 1] + st.x[2 * b + 1];
        f[2 * a] -= kb * cx; f[2 * a + 1] -= kb * cy; f[2 * j] += 2 * kb * cx; f[2 * j + 1] += 2 * kb * cy; f[2 * b] -= kb * cx; f[2 * b + 1] -= kb * cy;
      }
      if (st.target) {
        const A = pull(s);
        if (A > 0) for (let j = 1; j < st.n - 1; j++) { f[2 * j] += A * (st.target[2 * j] - st.x[2 * j]); f[2 * j + 1] += A * (st.target[2 * j + 1] - st.x[2 * j + 1]); }
      }
    }
    const T0 = performance.now();
    const sc = scanOf(act, p.hex, dhat, baseScan);
    const T1 = performance.now();
    sc.run(dhat, (si, q, g, d, u, cx, cy) => {
      const a = act[si], ia = strs.indexOf(a), fa = F[ia];
      const r = d / dhat, bp = -2 * (d - dhat) * Math.log(r) - ((d - dhat) ** 2) / d;
      const mag = (-bp / dhat) * prm.gain * ea;
      const nx = d > 1e-12 ? (a.x[2 * q] - cx) / d : 1, ny = d > 1e-12 ? (a.x[2 * q + 1] - cy) / d : 0;
      fa[2 * q] += mag * nx; fa[2 * q + 1] += mag * ny;
      if (g.s < strs.length) {
        const fb = F[g.s];
        fb[2 * g.a] -= mag * nx * (1 - u); fb[2 * g.a + 1] -= mag * ny * (1 - u);
        fb[2 * g.b] -= mag * nx * u; fb[2 * g.b + 1] -= mag * ny * u;
      }
      return false;
    });
    prof.build += T1 - T0; prof.run += performance.now() - T1;
  };

  const stepFor = (h: number, s0: number, act: readonly Str[]): void => {
    const nsub = Math.max(1, Math.ceil(h / dtMax)), dt = h / nsub;
    const cap = 0.25 * dhat;
    for (let k = 0; k < nsub; k++) {
      const s = s0 + k * dt;
      force(s, act);
      for (const st of act) {
        const f = F[strs.indexOf(st)];
        const lo = st.closed ? 0 : 1, hi = st.closed ? st.n : st.n - 1;
        for (let j = lo; j < hi; j++) {
          let vx = st.v[2 * j] + dt * (f[2 * j] / st.mass - gamma * st.v[2 * j]);
          let vy = st.v[2 * j + 1] + dt * (f[2 * j + 1] / st.mass - gamma * st.v[2 * j + 1]);
          const sp = Math.hypot(vx, vy) * dt;
          if (sp > cap) { vx *= cap / sp; vy *= cap / sp; }
          st.v[2 * j] = vx; st.v[2 * j + 1] = vy;
          st.x[2 * j] += dt * vx; st.x[2 * j + 1] += dt * vy;
        }
      }
    }
  };

  const snap = (): { x: Float64Array; v: Float64Array }[] => strs.map((s) => ({ x: Float64Array.from(s.x), v: Float64Array.from(s.v) }));
  const restore = (b: { x: Float64Array; v: Float64Array }[]): void => strs.forEach((s, i) => { s.x = Float64Array.from(b[i].x); s.v = Float64Array.from(b[i].v); });
  const pics = (): Float64Array[] => strs.map(out);
  const hexFixed: Moving[] = p.hex.map((h) => ({ from: h, to: h }));

  const states: State[] = [{ s: 0, pics: pics(), fade: 1 }];
  let s = 0, h = prm.chunk, chunks = 0, rejected = 0, stuck: number | null = null, substeps = 0;
  let scale = 1;
  let why: unknown = null;
  while (s < 1 - 1e-12) {
    const step = Math.min(h, 1 - s);
    if (process.env.SPRING_LOG && (chunks + rejected) % Number(process.env.SPRING_LOG) === 0) console.error(`s=${s.toFixed(4)} h=${h.toExponential(2)} chunks=${chunks} rej=${rejected} nsub=${Math.ceil(step / dtMax)}`);
    const act = live(s);
    const before = snap(), P = pics();
    stepFor(step * 1, s, act);
    substeps++;
    const Q = pics();
    const hit = firstContact([
      ...strs.map((_, i) => ({ from: P[i], to: Q[i] })).filter((_, i) => i < ns || fadeAt(s) > 0),
      ...hexFixed,
    ]);
    prof.chunk += 1;
    let near = Infinity;
    if (!hit) { const sc = scanOf(live(s + step), p.hex, floor); sc.run(floor, (si, q, g, d) => { if (d < near) { near = d; why = { si, q, g, d }; } return d < floor; }); }
    if (hit) why = { hit };
    if (hit || near < floor) {
      restore(before); rejected++; scale /= 2; h = step / 2;
      if (h < 1e-9) { stuck = s; if (process.env.SPRING_LOG) console.error('stuck', JSON.stringify(why)); break; }
      continue;
    }
    s += step; chunks++;
    states.push({ s, pics: Q, fade: fadeAt(s) });
    scale = Math.min(1, scale * 1.5);
    h = Math.min(prm.chunk, h * 1.5);
  }
  void scale;
  return { states, dhat, floor, stuck, chunks, rejected, substeps };
}

// ---- pull-back to the mesh ----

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
  locate(x: number, y: number, o: number[]): void {
    const T = this.T;
    const cand = this.grid.get(Math.floor((x - this.minX) / this.cell) * this.W + Math.floor((y - this.minY) / this.cell));
    let best = -Infinity;
    const test = (t: number): void => {
      const a = this.tris[3 * t], b = this.tris[3 * t + 1], c = this.tris[3 * t + 2];
      const ax = T[2 * a], ay = T[2 * a + 1], bx = T[2 * b], by = T[2 * b + 1], cx = T[2 * c], cy = T[2 * c + 1];
      const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      const w0 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / den, w1 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / den, w2 = 1 - w0 - w1;
      const m = Math.min(w0, w1, w2);
      if (m > best) { best = m; o[0] = t; o[1] = w0; o[2] = w1; o[3] = w2; }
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
  at(loc: readonly number[], t: number, o: Float64Array, i: number): void {
    const F = this.F, T = this.T;
    let x = 0, y = 0;
    for (let k = 0; k < 3; k++) {
      const v = this.tris[3 * loc[0] + k], w = loc[1 + k];
      x += w * ((1 - t) * F[2 * v] + t * T[2 * v]); y += w * ((1 - t) * F[2 * v + 1] + t * T[2 * v + 1]);
    }
    o[i] = x; o[i + 1] = y;
  }
}

function sidesAt(c: MorphCluster, g: number): Float64Array[] {
  return c.sides.map((side) => Float64Array.from(side.flatMap((v) => [(1 - g) * c.from[2 * v] + g * c.to[2 * v], (1 - g) * c.from[2 * v + 1] + g * c.to[2 * v + 1]])));
}

function endVertex(c: MorphCluster, i: number, which: 0 | 1): number {
  const flat: number[] = [];
  c.crossings.forEach((list) => list.forEach((v) => flat.push(v)));
  const e = c.strands[i].ends!;
  return flat[which === 0 ? e.p : e.q];
}

/** What the last build left behind, for the debugging scripts. */
export const lastNote: { value: { sim: Sim; knots: number; uncertified: number[]; lengths: number[] } | null } = { value: null };

/** The simulation's pictures pulled back to the mesh and thinned to at most `maxKnots` certified knots. */
export function build(c: MorphCluster, prm: SpringParams = DEFAULTS): Motion {
  const p = prepare(c, prm.split);
  const sim = simulate(p, prm);
  const ns = p.W.length, nl = p.loops.length;
  const last = sim.states[sim.states.length - 1];
  // the exact M as the last picture, circuits as they were
  const states: State[] = sim.states.slice(0, -1);
  states.push({ s: Math.min(last.s, 1 - 1e-6), pics: last.pics, fade: 0 });
  states.push({ s: 1, pics: [...p.M, ...last.pics.slice(ns)], fade: 0 });
  const ss = states.map((st) => st.s);
  const stateAt = (t: number): State => {
    if (t <= 0) return states[0];
    if (t >= 1) return states[states.length - 1];
    let lo = 0, hi = ss.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (ss[m] <= t) lo = m; else hi = m; }
    return t - ss[lo] <= ss[hi] - t ? states[lo] : states[hi];
  };
  const fadeAt = (t: number): number => (t >= 1 ? 0 : 1 - smooth(t, 0, prm.fadeEnd));
  const zAt = (t: number): Float64Array[] => stateAt(t).pics;

  const loc = new Locator(c);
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
  const pt = [0, 0];
  const atKnot = (t: number): Float64Array[] => {
    const hit = cache.get(t);
    if (hit) return hit;
    const Z = zAt(t);
    const res = Z.map((z, i) => {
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
        for (let j = 0; j < n; j++) { xy[2 * q] = f[2 * j]; xy[2 * q + 1] = f[2 * j + 1]; q++; q += shares[i][j]?.length ?? 0; }
        for (const [pos, v] of [[0, endVertex(c, i, 0)], [2 * count - 2, endVertex(c, i, 1)]] as const) { xy[pos] = c.from[2 * v]; xy[pos + 1] = c.from[2 * v + 1]; }
      }
      return xy;
    });
    cache.set(t, res);
    return res;
  };
  const sideCache = new Map<number, Float64Array[]>();
  const sidesFor = (t: number): Float64Array[] => { let s = sideCache.get(t); if (!s) sideCache.set(t, (s = sidesAt(c, t))); return s; };
  const pieceOk = (ta: number, tb: number): boolean => {
    const A = atKnot(ta), B = atKnot(tb);
    const lines: Moving[] = A.slice(0, ns).map((f, i) => ({ from: f, to: B[i] }));
    if (fadeAt(ta) > 0) for (let i = ns; i < ns + nl; i++) lines.push({ from: A[i], to: B[i] });
    const sa = sidesFor(ta), sb = sidesFor(tb);
    sa.forEach((o, J) => lines.push({ from: o, to: sb[J] }));
    return firstContact(lines) === null;
  };
  const K0 = 12;
  let ts: number[] = [];
  for (let k = 0; k <= K0; k++) ts.push(k / K0);
  for (let guard = 0; guard < 200; guard++) {
    const next: number[] = [];
    for (let k = 0; k + 1 < ts.length; k++) if (!pieceOk(ts[k], ts[k + 1]) && ts[k + 1] - ts[k] > 1e-4) next.push((ts[k] + ts[k + 1]) / 2);
    if (!next.length) break;
    ts = [...ts, ...next].sort((x, y) => x - y);
    if (ts.length >= prm.maxKnots) break;
  }
  const knots = ts.map(atKnot);
  const bad: number[] = [];
  for (let k = 0; k + 1 < ts.length; k++) if (!pieceOk(ts[k], ts[k + 1])) bad.push(k);
  const lengths = knots.map((K) => K.slice(0, ns).reduce((a, xy) => { let l = 0; for (let j = 0; j + 3 < xy.length; j += 2) l += Math.hypot(xy[j + 2] - xy[j], xy[j + 3] - xy[j + 1]); return a + l; }, 0));
  lastNote.value = { sim, knots: ts.length, uncertified: bad, lengths };
  return {
    name: 'spring',
    times: ts,
    strands: Array.from({ length: ns }, (_, i) => knots.map((s) => s[i])),
    loops: p.loops.map((_, i) => knots.map((s) => s[ns + i])),
    outline: c.sides.map((_, J) => ts.map((t) => sidesFor(t)[J])),
    fade: ts.map(fadeAt),
  };
}
