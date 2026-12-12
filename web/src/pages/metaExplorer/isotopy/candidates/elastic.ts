/**
 * A motion in which one triangulated sheet carries every line.
 *
 * The sheet is a constrained Delaunay triangulation (`cdt.ts`) of the
 * outline, every strand and circuit point, and Steiner points on a jittered
 * triangular grid, inside a fixed outer hexagon. All lines are edges of it.
 * At each keyframe time the outline is prescribed at (1 − t)·from + t·to
 * (g(t) = t) and the other vertices minimise a foldover-free elastic
 * energy (Garanzha, Kaporin, Kudryavtseva, Protais, Ray, Sokolov, 2021,
 * arXiv 2102.03069, written here from its formula):
 *
 *   E = Σ area0 · [ tr(JᵀJ) + λ (det J² + 1) ] / χ(det J)  +  μ Σ |x − target|²
 *
 * with J the Jacobian from a triangle's shape at t = 0, χ(D) = (D + √(ε² +
 * D²)) / 2, and the second sum over strand points, whose target is the
 * point's place on the metatile's line. Steps that would make a triangle's
 * area ≤ 0 are never taken, so no keyframe has a foldover and no line
 * touches another. Between keyframes vertices move in straight lines; a
 * piece that `certify` rejects gets a keyframe half way.
 */
import type { MorphCluster } from '../../cluster';
import { lineShape, linePoint, sidesApart } from '../../curves';
import { certify, type Motion } from '../motion';
import { triangulate } from './cdt';

export const about = 'One triangulated rubber sheet carries every line; at each keyframe it relaxes under a foldover-free elastic energy while the outline is prescribed and the strands are pulled onto their metatile lines.';

export const params = {
  /** Steiner grid spacing, in child hexagon sides. */
  h: 0.35,
  /** Keyframes after the first, evenly spaced; the last one has the strand points on their targets. */
  K: 16,
  lambda: 1,
  eps: 0.01,
  /** μ(t) = muMax · t^muPow, for t up to the last keyframe before the exact one. */
  muMax: 100,
  muPow: 2,
  /** ν(t) = nuMax · t: weight of the pull of each strand point towards the offset from the mean of its neighbours that the targets have. */
  nuMax: 30000,
  maxKnots: 64,
  maxIter: 300,
  /** L-BFGS iterations after each partial step of the prescribed vertices. */
  stepIter: 40,
  verbose: false,
  debug: null as null | ((d: Record<string, ArrayLike<number> | readonly ArrayLike<number>[]>) => void),
};

/** Weights of the two terms that pull the strands: towards their targets, and towards a straight run between neighbours. */
interface Weights { readonly mu: number; readonly nu: number }

interface Sheet {
  readonly n: number;
  readonly rest: Float64Array;
  readonly tris: Int32Array;
  /** Per triangle: area at t = 0, then the inverse of the rest edge matrix (4). */
  readonly area0: Float64Array;
  readonly B: Float64Array;
  readonly strands: readonly Int32Array[];
  readonly loops: readonly Int32Array[];
  readonly sides: readonly Int32Array[];
  /** Outline vertices (distinct), their positions at t = 0 and 1. */
  readonly outline: Int32Array;
  readonly outFrom: Float64Array;
  readonly outTo: Float64Array;
  /** Strand vertices off the outline, and the target of every vertex that has one (x, y per vertex). */
  readonly strandPts: Int32Array;
  /** Triples of consecutive vertices along a strand: before, at, after. */
  readonly bends: Int32Array;
  /** Per triple: the same offset of the middle vertex from its neighbours' mean, on the targets. */
  readonly bendRef: Float64Array;
  readonly target: Float64Array;
  /** Vertices that never move: the outer hexagon's. */
  readonly pinned: Uint8Array;
  readonly side: number;
}

function makeSheet(c: MorphCluster): Sheet {
  const F = c.from, T = c.to;
  const pts: number[] = [];
  const ids = new Map<string, number>();
  const srcOf: string[] = [];
  let tag = 'line';
  const put = (x: number, y: number): number => {
    const k = `${Math.round(x * 1e9)},${Math.round(y * 1e9)}`;
    let id = ids.get(k);
    if (id === undefined) { id = pts.length / 2; ids.set(k, id); pts.push(x, y); srcOf.push(tag); }
    return id;
  };
  const segs: number[] = [];
  const chains: { ids: number[]; closed: boolean }[] = [];
  const chain = (list: number[], closed: boolean, record = true): number[] => {
    const out = list.filter((v, i) => i === 0 || v !== list[i - 1]);
    if (record) chains.push({ ids: out, closed });
    for (let i = 0; i + 1 < out.length; i++) segs.push(out[i], out[i + 1]);
    if (closed && out[0] !== out[out.length - 1]) segs.push(out[out.length - 1], out[0]);
    return out;
  };

  const outlineIds = new Map<number, number>();
  const sideIds = c.sides.map((side) => {
    const list = side.map((v) => { const id = put(F[2 * v], F[2 * v + 1]); outlineIds.set(id, v); return id; });
    chain(list, false);
    return Int32Array.from(list);
  });

  // targets: by-length point on the metatile's line, as isotopy.ts
  let cx = 0, cy = 0;
  for (const v of c.corners) { cx += T[2 * v] / 6; cy += T[2 * v + 1] / 6; }
  const sideOf: number[] = [], flat: number[] = [];
  c.crossings.forEach((list, J) => list.forEach((v) => { flat.push(v); sideOf.push(J); }));
  const normal = (J: number): [number, number] => {
    const a = c.corners[J], b = c.corners[(J + 1) % 6];
    const x = cx - (T[2 * a] + T[2 * b]) / 2, y = cy - (T[2 * a + 1] + T[2 * b + 1]) / 2, len = Math.hypot(x, y);
    return [x / len, y / len];
  };
  const targets = new Map<number, [number, number]>();
  const strandIds: number[][] = [];
  const pt = [0, 0];
  for (const s of c.strands) {
    const va = flat[s.ends!.p], vb = flat[s.ends!.q], Ja = sideOf[s.ends!.p], Jb = sideOf[s.ends!.q];
    const na = normal(Ja), nb = normal(Jb);
    const big = lineShape(T[2 * va], T[2 * va + 1], T[2 * vb], T[2 * vb + 1], na[0], na[1], nb[0], nb[1], sidesApart(Ja, Jb));
    const n = s.from.length / 2;
    const list: number[] = [];
    for (let i = 0; i < n; i++) {
      let id: number;
      if (i === 0) id = put(F[2 * va], F[2 * va + 1]);
      else if (i === n - 1) id = put(F[2 * vb], F[2 * vb + 1]);
      else {
        id = put(s.from[2 * i], s.from[2 * i + 1]);
        linePoint(big, s.along![i], pt, 0);
        targets.set(id, [pt[0], pt[1]]);
      }
      list.push(id);
    }
    strandIds.push(chain(list, false));
  }
  const loopIds = c.loops.map((l) => {
    const n = l.from.length / 2;
    const list: number[] = [];
    for (let i = 0; i < n - 1; i++) list.push(put(l.from[2 * i], l.from[2 * i + 1]));
    list.push(list[0]);
    return chain(list, true);
  });

  // child hexagon side, the outer hexagon
  const cell = c.cells[0];
  const side = Math.hypot(F[2 * cell.centre] - F[2 * cell.corners[0]], F[2 * cell.centre + 1] - F[2 * cell.corners[0]+ 1]);
  let mx = 0, my = 0;
  const nLines = pts.length / 2;
  for (let i = 0; i < nLines; i++) { mx += pts[2 * i] / nLines; my += pts[2 * i + 1] / nLines; }
  let rin = 0;
  for (let i = 0; i < nLines; i++) rin = Math.max(rin, Math.hypot(pts[2 * i] - mx, pts[2 * i + 1] - my));
  for (const v of c.corners) rin = Math.max(rin, Math.hypot(T[2 * v] - mx, T[2 * v + 1] - my));
  const rc = (rin + side) / Math.cos(Math.PI / 6);
  const hex: number[] = [];
  const hspace = Math.max(1.5 * side, 4 * params.h * side);
  const perSide = Math.max(1, Math.round(rc / hspace));
  for (let J = 0; J < 6; J++) {
    const a0 = (J * Math.PI) / 3, a1 = ((J + 1) * Math.PI) / 3;
    for (let m = 0; m < perSide; m++) {
      const u = m / perSide;
      hex.push(put(mx + rc * ((1 - u) * Math.cos(a0) + u * Math.cos(a1)), my + rc * ((1 - u) * Math.sin(a0) + u * Math.sin(a1))));
    }
  }
  chain(hex, true, false);

  // Steiner points: jittered triangular grid, away from lines
  const h = params.h * side;
  const nSeg = segs.length / 2 - hex.length;
  const cell2 = 2 * h;
  const bucket = new Map<string, number[]>();
  const bk = (i: number, j: number): string => `${i},${j}`;
  const bucketAdd = (s: number): void => {
    const a = segs[2 * s], b = segs[2 * s + 1];
    const i0 = Math.floor((Math.min(pts[2 * a], pts[2 * b]) - 0.4 * h) / cell2), i1 = Math.floor((Math.max(pts[2 * a], pts[2 * b]) + 0.4 * h) / cell2);
    const j0 = Math.floor((Math.min(pts[2 * a + 1], pts[2 * b + 1]) - 0.4 * h) / cell2), j1 = Math.floor((Math.max(pts[2 * a + 1], pts[2 * b + 1]) + 0.4 * h) / cell2);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = bk(i, j); (bucket.get(k) ?? bucket.set(k, []).get(k)!).push(s); }
  };
  for (let s = 0; s < nSeg; s++) bucketAdd(s);
  const segDist = (s: number, x: number, y: number): number => {
    const a = segs[2 * s], b = segs[2 * s + 1];
    const ax = pts[2 * a], ay = pts[2 * a + 1], dx = pts[2 * b] - ax, dy = pts[2 * b + 1] - ay;
    const l2 = dx * dx + dy * dy;
    const u = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
    return Math.hypot(x - ax - u * dx, y - ay - u * dy);
  };
  // A spoke on each side of every line vertex, so that no triangle spans a bend of a line from one segment to the next
  // (such a triangle could never turn the bend the other way).
  const lineSegs = nSeg;
  for (const { ids: ch, closed } of chains) {
    const m = ch.length - (closed && ch[0] === ch[ch.length - 1] ? 1 : 0);
    for (let i = 0; i < m; i++) {
      const v = ch[i];
      const p = i > 0 ? ch[i - 1] : closed ? ch[m - 1] : -1, q = i + 1 < m ? ch[i + 1] : closed ? ch[0] : -1;
      const pp = p < 0 ? v : p, qq = q < 0 ? v : q;
      const tx = pts[2 * qq] - pts[2 * pp], ty = pts[2 * qq + 1] - pts[2 * pp + 1], tl = Math.hypot(tx, ty);
      const lp = p < 0 ? Infinity : Math.hypot(pts[2 * v] - pts[2 * p], pts[2 * v + 1] - pts[2 * p + 1]);
      const lq = q < 0 ? Infinity : Math.hypot(pts[2 * v] - pts[2 * q], pts[2 * v + 1] - pts[2 * q + 1]);
      for (const sgn of [1, -1]) {
        let len = Math.min(0.4 * Math.min(lp, lq), 0.3 * h);
        for (let tries = 0; tries < 3; tries++, len *= 0.5) {
          const x = pts[2 * v] - sgn * (ty / tl) * len, y = pts[2 * v + 1] + sgn * (tx / tl) * len;
          let ok = true;
          for (const k of [bucket.get(bk(Math.floor(x / cell2), Math.floor(y / cell2))) ?? [], bucket.get(bk(Math.floor(pts[2 * v] / cell2), Math.floor(pts[2 * v + 1] / cell2))) ?? []]) {
            for (const sg of k) {
              if (sg >= lineSegs && segs[2 * sg] !== v && segs[2 * sg + 1] !== v) { if (segDist(sg, x, y) < 0.5 * len) ok = false; continue; }
              if (segs[2 * sg] === v || segs[2 * sg + 1] === v) { if (segDist(sg, x, y) < 0.35 * len) ok = false; continue; }
              if (segDist(sg, x, y) < 0.5 * len || segDist(sg, (x + pts[2 * v]) / 2, (y + pts[2 * v + 1]) / 2) < 0.25 * len) ok = false;
            }
          }
          if (!ok) continue;
          tag = `spoke of ${v}`;
          const id = put(x, y);
          segs.push(v, id);
          bucketAdd(segs.length / 2 - 1);
          break;
        }
      }
    }
  }
  const near = (x: number, y: number): boolean => {
    for (const s of bucket.get(bk(Math.floor(x / cell2), Math.floor(y / cell2))) ?? []) {
      const a = segs[2 * s], b = segs[2 * s + 1];
      const ax = pts[2 * a], ay = pts[2 * a + 1], dx = pts[2 * b] - ax, dy = pts[2 * b + 1] - ay;
      const l2 = dx * dx + dy * dy;
      const u = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
      if (Math.hypot(x - ax - u * dx, y - ay - u * dy) < 0.4 * h) return true;
    }
    return false;
  };
  let seed = 12345;
  const rnd = (): number => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) - 0.5;
  const inRadius = rc * Math.cos(Math.PI / 6) - 0.4 * h;
  const rows = Math.ceil(rc / (h * 0.866)) + 1;
  for (let r = -rows; r <= rows; r++) for (let q = -rows; q <= rows; q++) {
    const x = mx + (q + 0.5 * r) * h + 0.2 * h * rnd(), y = my + r * h * 0.866 + 0.2 * h * rnd();
    // inside the hexagon (inradius is along the 30, 90, ... degree directions)
    const dx = x - mx, dy = y - my;
    let inside = true;
    for (let J = 0; J < 6; J++) {
      const a = (J + 0.5) * Math.PI / 3;
      if (dx * Math.cos(a) + dy * Math.sin(a) > inRadius) { inside = false; break; }
    }
    tag = 'grid';
    if (inside && !near(x, y)) put(x, y);
  }

  const n = pts.length / 2;
  if (params.verbose) console.log('sources', JSON.stringify([644, 25, 24].map((i) => srcOf[i])));
  const { tris } = triangulate(pts, segs);
  const T3 = tris.length / 3;
  if (params.verbose) {
    let thin = 0, minSin = 1;
    for (let t = 0; t < T3; t++) {
      const v = [tris[3 * t], tris[3 * t + 1], tris[3 * t + 2]];
      for (let i = 0; i < 3; i++) {
        const a = v[i], b = v[(i + 1) % 3], d = v[(i + 2) % 3];
        const ux = pts[2 * b] - pts[2 * a], uy = pts[2 * b + 1] - pts[2 * a + 1], wx = pts[2 * d] - pts[2 * a], wy = pts[2 * d + 1] - pts[2 * a + 1];
        const sn = (ux * wy - uy * wx) / (Math.hypot(ux, uy) * Math.hypot(wx, wy));
        minSin = Math.min(minSin, sn);
        if (sn < 1e-3) { thin++; break; }
      }
    }
    let minSeg = Infinity;
    for (let i = 0; i < segs.length; i += 2) minSeg = Math.min(minSeg, Math.hypot(pts[2 * segs[i]] - pts[2 * segs[i + 1]], pts[2 * segs[i] + 1] - pts[2 * segs[i + 1] + 1]));
    { const a0 = Array.from({ length: T3 }, (_, t) => { const a = tris[3 * t], b = tris[3 * t + 1], d = tris[3 * t + 2]; return ((pts[2 * b] - pts[2 * a]) * (pts[2 * d + 1] - pts[2 * a + 1]) - (pts[2 * b + 1] - pts[2 * a + 1]) * (pts[2 * d] - pts[2 * a])) / 2; }).sort((u, v) => u - v); for (let t = 0; t < T3; t++) { const a = tris[3 * t], b = tris[3 * t + 1], d = tris[3 * t + 2]; const ar = ((pts[2 * b] - pts[2 * a]) * (pts[2 * d + 1] - pts[2 * a + 1]) - (pts[2 * b + 1] - pts[2 * a + 1]) * (pts[2 * d] - pts[2 * a])) / 2; if (ar < 1e-9) console.log('flat', [a, b, d].map((v) => `${v}:${srcOf[v]}@${pts[2 * v].toFixed(3)},${pts[2 * v + 1].toFixed(3)}`).join(' ')); } console.log('smallest rest areas', a0.slice(0, 5).map((v) => v.toExponential(2)).join(' ')); }
    console.log(`shortest constraint segment ${minSeg.toExponential(2)}`);
    console.log(`mesh: ${n} points, ${T3} triangles, ${thin} with an angle under 0.06 degrees, least sine ${minSin.toExponential(2)}`);
  }
  const area0 = new Float64Array(T3), B = new Float64Array(4 * T3);
  for (let t = 0; t < T3; t++) {
    const a = tris[3 * t], b = tris[3 * t + 1], d = tris[3 * t + 2];
    const e1x = pts[2 * b] - pts[2 * a], e1y = pts[2 * b + 1] - pts[2 * a + 1], e2x = pts[2 * d] - pts[2 * a], e2y = pts[2 * d + 1] - pts[2 * a + 1];
    const det = e1x * e2y - e2x * e1y;
    area0[t] = det / 2;
    B[4 * t] = e2y / det; B[4 * t + 1] = -e2x / det; B[4 * t + 2] = -e1y / det; B[4 * t + 3] = e1x / det;
  }

  const target = new Float64Array(2 * n);
  const outline = [...outlineIds.keys()];
  const outFrom = new Float64Array(2 * outline.length), outTo = new Float64Array(2 * outline.length);
  outline.forEach((id, i) => {
    const v = outlineIds.get(id)!;
    outFrom[2 * i] = F[2 * v]; outFrom[2 * i + 1] = F[2 * v + 1];
    outTo[2 * i] = T[2 * v]; outTo[2 * i + 1] = T[2 * v + 1];
    target[2 * id] = T[2 * v]; target[2 * id + 1] = T[2 * v + 1];
  });
  const strandPts = [...targets.keys()].filter((id) => !outlineIds.has(id));
  for (const id of strandPts) { target[2 * id] = targets.get(id)![0]; target[2 * id + 1] = targets.get(id)![1]; }
  const bends: number[] = [];
  for (const ch of strandIds) for (let i = 1; i + 1 < ch.length; i++) if (!outlineIds.has(ch[i])) bends.push(ch[i - 1], ch[i], ch[i + 1]);
  const bendRef = new Float64Array(2 * (bends.length / 3));
  for (let i = 0; i < bends.length; i += 3) {
    const p = bends[i], v = bends[i + 1], q = bends[i + 2];
    bendRef[2 * (i / 3)] = target[2 * v] - 0.5 * (target[2 * p] + target[2 * q]);
    bendRef[2 * (i / 3) + 1] = target[2 * v + 1] - 0.5 * (target[2 * p + 1] + target[2 * q + 1]);
  }
  const pinned = new Uint8Array(n);
  for (const id of hex) pinned[id] = 1;
  return {
    n, rest: Float64Array.from(pts), tris, area0, B, strands: strandIds.map((l) => Int32Array.from(l)), loops: loopIds.map((l) => Int32Array.from(l)),
    sides: sideIds, outline: Int32Array.from(outline), outFrom, outTo, strandPts: Int32Array.from(strandPts), bends: Int32Array.from(bends), bendRef, target, pinned, side,
  };
}

/** Energy, and its gradient into g when given. */
function energy(S: Sheet, x: Float64Array, w: Weights, g: Float64Array | null): number {
  const { mu, nu } = w;
  const { tris, area0, B, strandPts, target } = S;
  const lam = params.lambda, eps2 = params.eps * params.eps;
  let E = 0;
  if (g) g.fill(0);
  for (let t = 0; t < area0.length; t++) {
    const a = tris[3 * t], b = tris[3 * t + 1], d = tris[3 * t + 2];
    const ux = x[2 * b] - x[2 * a], uy = x[2 * b + 1] - x[2 * a + 1], vx = x[2 * d] - x[2 * a], vy = x[2 * d + 1] - x[2 * a + 1];
    const b00 = B[4 * t], b01 = B[4 * t + 1], b10 = B[4 * t + 2], b11 = B[4 * t + 3];
    const J00 = ux * b00 + vx * b10, J01 = ux * b01 + vx * b11, J10 = uy * b00 + vy * b10, J11 = uy * b01 + vy * b11;
    const D = J00 * J11 - J01 * J10;
    const sq = Math.sqrt(eps2 + D * D), chi = (D + sq) / 2;
    const N = J00 * J00 + J01 * J01 + J10 * J10 + J11 * J11 + lam * (D * D + 1);
    E += (area0[t] * N) / chi;
    if (!g) continue;
    const chip = (1 + D / sq) / 2;
    const A = area0[t];
    const k1 = 2 / chi, kc = (2 * lam * D) / chi - (N * chip) / (chi * chi);
    const G00 = A * (k1 * J00 + kc * J11), G01 = A * (k1 * J01 - kc * J10), G10 = A * (k1 * J10 - kc * J01), G11 = A * (k1 * J11 + kc * J00);
    const gux = G00 * b00 + G01 * b01, guy = G10 * b00 + G11 * b01, gvx = G00 * b10 + G01 * b11, gvy = G10 * b10 + G11 * b11;
    g[2 * b] += gux; g[2 * b + 1] += guy; g[2 * d] += gvx; g[2 * d + 1] += gvy;
    g[2 * a] -= gux + gvx; g[2 * a + 1] -= guy + gvy;
  }
  if (mu > 0) {
    for (let i = 0; i < strandPts.length; i++) {
      const v = strandPts[i];
      const dx = x[2 * v] - target[2 * v], dy = x[2 * v + 1] - target[2 * v + 1];
      E += mu * (dx * dx + dy * dy);
      if (g) { g[2 * v] += 2 * mu * dx; g[2 * v + 1] += 2 * mu * dy; }
    }
  }
  if (nu > 0) {
    const bd = S.bends;
    for (let i = 0; i < bd.length; i += 3) {
      const p = bd[i], v = bd[i + 1], q = bd[i + 2];
      const rx = x[2 * v] - 0.5 * (x[2 * p] + x[2 * q]) - S.bendRef[2 * (i / 3)], ry = x[2 * v + 1] - 0.5 * (x[2 * p + 1] + x[2 * q + 1]) - S.bendRef[2 * (i / 3) + 1];
      E += nu * (rx * rx + ry * ry);
      if (g) {
        g[2 * v] += 2 * nu * rx; g[2 * v + 1] += 2 * nu * ry;
        g[2 * p] -= nu * rx; g[2 * p + 1] -= nu * ry; g[2 * q] -= nu * rx; g[2 * q + 1] -= nu * ry;
      }
    }
  }
  return E;
}

/** The largest step along d before some triangle's area reaches 0. */
let who = -1;
function maxStep(S: Sheet, x: Float64Array, d: Float64Array): number {
  const { tris } = S;
  let best = Infinity;
  for (let t = 0; t < tris.length / 3; t++) {
    const a = tris[3 * t], b = tris[3 * t + 1], c = tris[3 * t + 2];
    const ux = x[2 * b] - x[2 * a], uy = x[2 * b + 1] - x[2 * a + 1], vx = x[2 * c] - x[2 * a], vy = x[2 * c + 1] - x[2 * a + 1];
    const px = d[2 * b] - d[2 * a], py = d[2 * b + 1] - d[2 * a + 1], qx = d[2 * c] - d[2 * a], qy = d[2 * c + 1] - d[2 * a + 1];
    const c0 = ux * vy - uy * vx, c1 = ux * qy - uy * qx + px * vy - py * vx, c2 = px * qy - py * qx;
    let r = Infinity;
    if (Math.abs(c2) < 1e-300) { if (c1 < 0) r = -c0 / c1; } else {
      const disc = c1 * c1 - 4 * c2 * c0;
      if (disc >= 0) {
        const q = -0.5 * (c1 + (c1 >= 0 ? 1 : -1) * Math.sqrt(disc));
        for (const root of [q / c2, q !== 0 ? c0 / q : Infinity]) if (root > 0 && root < r) r = root;
      }
    }
    if (r < best) { best = r; who = t; }
  }
  return best;
}

const dot = (a: Float64Array, b: Float64Array): number => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

/** L-BFGS over the vertices with fixed[v] = 0, never leaving the foldover-free set. Returns the energy. */
function minimise(S: Sheet, x: Float64Array, fixed: Uint8Array, w: Weights, maxIter = params.maxIter): number {
  const N = x.length, M = 10;
  const mask = new Float64Array(N);
  for (let v = 0; v < N / 2; v++) if (!fixed[v]) { mask[2 * v] = 1; mask[2 * v + 1] = 1; }
  const g = new Float64Array(N);
  const apply = (a: Float64Array): void => { for (let i = 0; i < N; i++) a[i] *= mask[i]; };
  let f = energy(S, x, w, g);
  apply(g);
  const ss: Float64Array[] = [], ys: Float64Array[] = [], rho: number[] = [];
  const gn = new Float64Array(N), xn = new Float64Array(N), d = new Float64Array(N);
  let small = 0;
  for (let it = 0; it < maxIter; it++) {
    let gmax = 0;
    for (let i = 0; i < N; i++) gmax = Math.max(gmax, Math.abs(g[i]));
    if (gmax < 1e-9) break;
    // two-loop recursion
    d.set(g);
    const al: number[] = [];
    for (let k = ss.length - 1; k >= 0; k--) { const a = rho[k] * dot(ss[k], d); al[k] = a; for (let i = 0; i < N; i++) d[i] -= a * ys[k][i]; }
    const gamma = ss.length ? dot(ss[ss.length - 1], ys[ys.length - 1]) / dot(ys[ys.length - 1], ys[ys.length - 1]) : (0.02 * S.side) / gmax;
    for (let i = 0; i < N; i++) d[i] *= gamma;
    for (let k = 0; k < ss.length; k++) { const b = rho[k] * dot(ys[k], d); for (let i = 0; i < N; i++) d[i] += ss[k][i] * (al[k] - b); }
    for (let i = 0; i < N; i++) d[i] = -d[i];
    let gd = dot(g, d);
    if (!(gd < 0)) { ss.length = 0; ys.length = 0; rho.length = 0; for (let i = 0; i < N; i++) d[i] = -g[i] * (0.02 * S.side) / gmax; gd = dot(g, d); }
    let alpha = Math.min(1, 0.9 * maxStep(S, x, d));
    let ok = false, fn = f;
    for (let ls = 0; ls < 40; ls++) {
      for (let i = 0; i < N; i++) xn[i] = x[i] + alpha * d[i];
      fn = energy(S, xn, w, null);
      if (fn <= f + 1e-4 * alpha * gd) { ok = true; break; }
      alpha *= 0.5;
    }
    if (!ok) { if (ss.length === 0) break; ss.length = 0; ys.length = 0; rho.length = 0; continue; }
    fn = energy(S, xn, w, gn);
    apply(gn);
    const s = new Float64Array(N), y = new Float64Array(N);
    for (let i = 0; i < N; i++) { s[i] = xn[i] - x[i]; y[i] = gn[i] - g[i]; }
    const sy = dot(s, y);
    if (sy > 1e-14) { ss.push(s); ys.push(y); rho.push(1 / sy); if (ss.length > M) { ss.shift(); ys.shift(); rho.shift(); } }
    const drop = f - fn;
    x.set(xn); g.set(gn); f = fn;
    if (drop < 1e-10 * Math.abs(f)) { if (++small >= 3) break; } else small = 0;
  }
  return f;
}

/** Spread the displacement d of the fixed vertices over the free ones: each free vertex takes the mean of its neighbours' (Jacobi sweeps). */
function spread(S: Sheet, d: Float64Array, fixed: Uint8Array): void {
  const nb: number[][] = Array.from({ length: S.n }, () => []);
  for (let t = 0; t < S.tris.length / 3; t++) {
    for (let i = 0; i < 3; i++) nb[S.tris[3 * t + i]].push(S.tris[3 * t + (i + 1) % 3], S.tris[3 * t + (i + 2) % 3]);
  }
  const e = new Float64Array(d.length);
  for (let sweep = 0; sweep < 300; sweep++) {
    for (let v = 0; v < S.n; v++) {
      if (fixed[v]) { e[2 * v] = d[2 * v]; e[2 * v + 1] = d[2 * v + 1]; continue; }
      let sx = 0, sy = 0;
      for (const w of nb[v]) { sx += d[2 * w]; sy += d[2 * w + 1]; }
      e[2 * v] = sx / nb[v].length; e[2 * v + 1] = sy / nb[v].length;
    }
    d.set(e);
  }
}

/**
 * Move the listed vertices to `goal` (x, y each), in as many steps as the
 * foldover-free set needs. Each step moves the other vertices along with a
 * smooth spread of the displacement, then relaxes them.
 */
function moveTo(S: Sheet, x: Float64Array, ids: Int32Array, goal: Float64Array, w: Weights, guess: Float64Array | null): boolean {
  const fixed = new Uint8Array(S.n);
  for (let v = 0; v < S.n; v++) fixed[v] = S.pinned[v];
  for (const v of ids) fixed[v] = 1;
  const d = new Float64Array(x.length);
  let left0 = 0;
  for (let guard = 0; guard < 100; guard++) {
    let left = 0;
    d.fill(0);
    ids.forEach((v, i) => {
      d[2 * v] = goal[2 * i] - x[2 * v]; d[2 * v + 1] = goal[2 * i + 1] - x[2 * v + 1];
      left = Math.max(left, Math.abs(d[2 * v]), Math.abs(d[2 * v + 1]));
    });
    if (left < 1e-13) { minimise(S, x, fixed, w); return true; }
    if (guess) {
      if (guard === 0) left0 = left;
      for (let v = 0; v < S.n; v++) if (!fixed[v]) { d[2 * v] = guess[2 * v] * (left / left0); d[2 * v + 1] = guess[2 * v + 1] * (left / left0); }
    } else spread(S, d, fixed);
    const a = Math.min(1, 0.5 * maxStep(S, x, d));
    if (params.verbose && guard % 5 === 0) console.log(`  moveTo step ${guard}: left ${left.toExponential(2)} a ${a.toExponential(2)}`);
    if (a < 1e-7) {
      if (params.verbose) {
        const t = who;
        const vs = [S.tris[3 * t], S.tris[3 * t + 1], S.tris[3 * t + 2]];
        console.log('  limiting triangle', t, 'area0', S.area0[t], vs.map((v) => ({ v, strand: S.strandPts.includes(v), out: S.outline.includes(v), pinned: S.pinned[v], x: [x[2 * v], x[2 * v + 1]], d: [d[2 * v], d[2 * v + 1]] })));
      }
      return false;
    }
    for (let v = 0; v < S.n; v++) {
      if (S.pinned[v]) continue;
      if (a === 1 && fixed[v] && !S.pinned[v]) {
        const i = ids.indexOf(v);
        if (i >= 0) { x[2 * v] = goal[2 * i]; x[2 * v + 1] = goal[2 * i + 1]; continue; }
      }
      x[2 * v] += a * d[2 * v]; x[2 * v + 1] += a * d[2 * v + 1];
    }
    minimise(S, x, fixed, w, a < 0.05 ? 2 * params.maxIter : params.stepIter);
  }
  return false;
}

interface Knot { t: number; x: Float64Array }

export function build(c: MorphCluster): Motion {
  const S = makeSheet(c);
  const { K } = params;
  const tLast = (K - 1) / K;
  const wOf = (t: number): Weights => ({ mu: params.muMax * Math.pow(Math.min(t, tLast), params.muPow), nu: params.nuMax * Math.min(t, tLast) });
  const knots: Knot[] = [{ t: 0, x: Float64Array.from(S.rest) }];
  const anchor = { x: null as Float64Array | null };
  const stats = { folded: 0 };

  /** Solve the sheet at time t, starting from `from`. */
  const solve = (t: number, from: Float64Array, guess: Float64Array | null = null): Float64Array => {
    const x = Float64Array.from(from);
    const goal = new Float64Array(2 * S.outline.length);
    for (let i = 0; i < goal.length; i++) goal[i] = (1 - t) * S.outFrom[i] + t * S.outTo[i];
    let ids = S.outline, g = goal;
    if (t > tLast) {
      // strand points prescribed, between the last free keyframe and the targets
      const u = (t - tLast) / (1 - tLast), a = anchor.x!;
      ids = Int32Array.from([...S.outline, ...S.strandPts]);
      g = new Float64Array(2 * ids.length);
      g.set(goal);
      S.strandPts.forEach((v, i) => {
        const o = 2 * (S.outline.length + i);
        g[o] = (1 - u) * a[2 * v] + u * S.target[2 * v]; g[o + 1] = (1 - u) * a[2 * v + 1] + u * S.target[2 * v + 1];
      });
    }
    // last keyframe's own strand points are free; before it too
    if (!moveTo(S, x, ids, g, wOf(t), guess)) {
      if (t <= tLast) throw new Error(`elastic: stalled at t = ${t}`);
      // the sheet cannot follow the prescribed vertices without a foldover: put the lines where they should be and leave the rest, for `certify` to judge
      const y = Float64Array.from(from);
      ids.forEach((v, i) => { y[2 * v] = g[2 * i]; y[2 * v + 1] = g[2 * i + 1]; });
      stats.folded++;
      return y;
    }
    return x;
  };

  /** The next keyframe at time t; where the sheet stalls, the step is split in two. */
  const advance = (t: number, guess: Float64Array | null, depth: number): void => {
    const last = knots[knots.length - 1];
    let x: Float64Array;
    try { x = solve(t, last.x, guess); } catch (e) {
      if (depth >= 3) throw e;
      advance((last.t + t) / 2, null, depth + 1);
      advance(t, null, depth + 1);
      return;
    }
    knots.push({ t, x });
    if (t === tLast) {
      anchor.x = x;
      params.debug?.({ x, target: S.target, strandPts: S.strandPts, tris: S.tris, strands: S.strands, outline: S.outline, rest: S.rest });
    }
    if (params.verbose) {
      let far = 0, sum = 0;
      for (const v of S.strandPts) { const e = Math.hypot(x[2 * v] - S.target[2 * v], x[2 * v + 1] - S.target[2 * v + 1]); far = Math.max(far, e); sum += e; }
      console.log(`cpu ${(process.cpuUsage().user / 1e6).toFixed(1)}s t=${t.toFixed(4)} strand-target dist max ${far.toFixed(3)} mean ${(sum / S.strandPts.length).toFixed(3)} (side ${S.side.toFixed(3)})`);
    }
  };
  for (let k = 1; k <= K; k++) {
    let guess: Float64Array | null = null;
    const n = knots.length;
    if (n >= 2) {
      const f = (k / K - knots[n - 1].t) / (knots[n - 1].t - knots[n - 2].t);
      guess = knots[n - 1].x.map((v, i) => (v - knots[n - 2].x[i]) * f);
    }
    advance(k / K, guess, 0);
  }

  const polylines = (x: Float64Array, ids: Int32Array): Float64Array => {
    const out = new Float64Array(2 * ids.length);
    ids.forEach((v, i) => { out[2 * i] = x[2 * v]; out[2 * i + 1] = x[2 * v + 1]; });
    return out;
  };
  const motionOf = (ks: readonly Knot[]): Motion => ({
    name: 'elastic',
    times: ks.map((k) => k.t),
    strands: S.strands.map((ids) => ks.map((k) => polylines(k.x, ids))),
    loops: S.loops.map((ids) => ks.map((k) => polylines(k.x, ids))),
    outline: S.sides.map((ids) => ks.map((k) => polylines(k.x, ids))),
    fade: ks.map((k) => 1 - k.t),
  });
  const pieceOk = (a: Knot, b: Knot): boolean => {
    const m = motionOf([{ ...a, t: 0 }, { ...b, t: 1 }]);
    return certify({ ...m, fade: [1 - a.t, 1 - b.t] }).contact === null;
  };

  // keyframes half way where a straight piece touches
  for (let k = 0; k + 1 < knots.length;) {
    if (pieceOk(knots[k], knots[k + 1]) || knots.length >= params.maxKnots) { k++; continue; }
    const t = (knots[k].t + knots[k + 1].t) / 2;
    knots.splice(k + 1, 0, { t, x: solve(t, knots[k].x) });
  }
  // drop knots whose neighbours' straight piece passes
  for (let k = 1; k + 1 < knots.length;) {
    if (pieceOk(knots[k - 1], knots[k + 1])) knots.splice(k, 1); else k++;
  }
  if (params.verbose) console.log(`elastic: ${S.n} vertices, ${S.tris.length / 3} triangles, ${knots.length} knots`);
  lastStats = { vertices: S.n, triangles: S.tris.length / 3, folded: stats.folded };
  return motionOf(knots);
}

export let lastStats = { vertices: 0, triangles: 0, folded: 0 };
