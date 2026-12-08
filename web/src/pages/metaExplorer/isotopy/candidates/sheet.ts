/**
 * A sheet stretched between the strands: a triangulation of the supertile at
 * one picture with every strand polyline and the outline as constrained
 * edges, plus Steiner points on a jittered triangular grid so that the
 * triangles are well shaped. Circuit points are not vertices: each sits in
 * one triangle with barycentric weights and moves with it.
 *
 * The constrained vertices come first (strand points, then outline points,
 * a point shared by two lines counted once); the Steiner points follow.
 */
import type { MorphCluster } from '../../cluster';
import { triangulate } from './cdt';

export interface Sheet {
  /** Vertex positions in the picture the sheet was made at. */
  readonly xy: Float64Array;
  /** Anticlockwise triangles of that picture. */
  readonly tris: Int32Array;
  /** Vertices below this number are on a strand or the outline. */
  readonly nFixed: number;
  /**
   * Per strand: the vertex of each point it keeps. Points less than a small
   * distance from the one kept before them are left out of the sheet (their
   * places are found along the chord between the kept points); `keep` says
   * which points are kept.
   */
  readonly strandVerts: readonly Int32Array[];
  readonly keep: readonly Int32Array[];
  /** Per strand, per point: the kept points either side of it and how far between them it is (0 for a kept point). */
  readonly fill: readonly { readonly a: Int32Array; readonly b: Int32Array; readonly u: Float64Array }[];
  /** Per side of the outline: the vertex of each of its points. */
  readonly sideVerts: readonly Int32Array[];
  /** The outline as one ring of vertices. */
  readonly ring: Int32Array;
  /** Constrained edges, two vertices each. */
  readonly segs: Int32Array;
}

/** Where points sit in a sheet: per point its triangle and three barycentric weights. */
export interface Spots {
  readonly tri: Int32Array;
  readonly w: Float64Array;
}

/** The side of a child hexagon, in the cluster's frame. */
export function childSide(c: MorphCluster): number {
  const cell = c.cells[0];
  const a = cell.corners[0], b = cell.corners[1];
  return Math.hypot(c.from[2 * a] - c.from[2 * b], c.from[2 * a + 1] - c.from[2 * b + 1]);
}

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const inside = (xy: Float64Array, ring: Int32Array, x: number, y: number): boolean => {
  let in_ = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = xy[2 * ring[i]], yi = xy[2 * ring[i] + 1], xj = xy[2 * ring[j]], yj = xy[2 * ring[j] + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) in_ = !in_;
  }
  return in_;
};

/** Triangulate the vertices at xy with the sheet's constraints; triangles outside the outline ring are dropped. */
function mesh(xy: Float64Array, segs: Int32Array, ring: Int32Array): Int32Array {
  let all: Int32Array | null = null;
  try { all = triangulate(xy, segs).tris; } catch {
    // points that are collinear up to rounding can defeat the constraint recovery: connect them from a slightly shaken copy
    let w = 0;
    for (let i = 0; i < xy.length; i += 2) w = Math.max(w, Math.abs(xy[i]));
    for (const amp of [2e-9, 1e-7, 1e-6, 1e-5]) {
      const rand = rng(7);
      const shaken = Float64Array.from(xy, (v) => v + (rand() - 0.5) * amp * (w || 1));
      try { all = triangulate(shaken, segs).tris; break; } catch { /* try a larger shake */ }
    }
    if (!all) throw new Error('sheet: the constraints could not be triangulated');
  }
  const keep: number[] = [];
  for (let i = 0; i < all.length; i += 3) {
    const a = all[i], b = all[i + 1], c = all[i + 2];
    const cx = (xy[2 * a] + xy[2 * b] + xy[2 * c]) / 3, cy = (xy[2 * a + 1] + xy[2 * b + 1] + xy[2 * c + 1]) / 3;
    if (inside(xy, ring, cx, cy)) keep.push(a, b, c);
  }
  return Int32Array.from(keep);
}

/**
 * The sheet of one picture.
 * @param spacing distance between Steiner points; ones closer than 0.4 of it to a constrained line are dropped
 */
export function buildSheet(strands: readonly Float64Array[], outline: readonly Float64Array[], spacing: number, seed = 1): Sheet {
  const pts: number[] = [];
  const ids = new Map<string, number>();
  const vertex = (x: number, y: number): number => {
    const k = `${Math.round(x * 1e8)},${Math.round(y * 1e8)}`;
    let v = ids.get(k);
    if (v === undefined) { v = pts.length / 2; ids.set(k, v); pts.push(x, y); }
    return v;
  };
  const near0 = 0.02 * spacing;
  const keep = strands.map((s) => {
    const n = s.length / 2, list = [0];
    for (let j = 1; j < n; j++) {
      const last = list[list.length - 1];
      if (Math.hypot(s[2 * j] - s[2 * last], s[2 * j + 1] - s[2 * last + 1]) >= near0) list.push(j);
      else if (j === n - 1) { if (list.length > 1) list.pop(); list.push(j); }
    }
    return Int32Array.from(list);
  });
  const strandVerts = strands.map((s, i) => Int32Array.from(keep[i], (j) => vertex(s[2 * j], s[2 * j + 1])));
  const fill = strands.map((s, i) => {
    const n = s.length / 2, a = new Int32Array(n), b = new Int32Array(n), u = new Float64Array(n);
    let q = 0;
    for (let j = 0; j < n; j++) {
      if (q + 1 < keep[i].length && j >= keep[i][q + 1]) q++;
      const k0 = keep[i][q], k1 = keep[i][Math.min(q + 1, keep[i].length - 1)];
      a[j] = strandVerts[i][q]; b[j] = strandVerts[i][Math.min(q + 1, keep[i].length - 1)];
      if (j === k0 || k1 === k0) { u[j] = 0; continue; }
      const l = Math.hypot(s[2 * k1] - s[2 * k0], s[2 * k1 + 1] - s[2 * k0 + 1]);
      u[j] = l > 0 ? Math.hypot(s[2 * j] - s[2 * k0], s[2 * j + 1] - s[2 * k0 + 1]) / l : 0;
    }
    return { a, b, u };
  });
  const sideVerts = outline.map((s) => Int32Array.from({ length: s.length / 2 }, (_, j) => vertex(s[2 * j], s[2 * j + 1])));
  const nFixed = pts.length / 2;
  const segSet = new Set<number>();
  const segs: number[] = [];
  const addSeg = (a: number, b: number): void => {
    if (a === b) return;
    const k = a < b ? a * nFixed + b : b * nFixed + a;
    if (segSet.has(k)) return;
    segSet.add(k); segs.push(a, b);
  };
  for (const list of [...strandVerts, ...sideVerts]) for (let j = 0; j + 1 < list.length; j++) addSeg(list[j], list[j + 1]);
  const ringList: number[] = [];
  for (const side of sideVerts) for (let j = 0; j + 1 < side.length; j++) if (ringList[ringList.length - 1] !== side[j]) ringList.push(side[j]);
  const ring = Int32Array.from(ringList);

  // Steiner points
  const fixedXY = Float64Array.from(pts);
  const rand = rng(seed);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < nFixed; i++) { x0 = Math.min(x0, pts[2 * i]); x1 = Math.max(x1, pts[2 * i]); y0 = Math.min(y0, pts[2 * i + 1]); y1 = Math.max(y1, pts[2 * i + 1]); }
  const near = 0.4 * spacing;
  // bucket the constrained segments for the distance test
  const cell = spacing;
  const gx = Math.ceil((x1 - x0) / cell) + 1, gy = Math.ceil((y1 - y0) / cell) + 1;
  const bucket: number[][] = Array.from({ length: gx * gy }, () => []);
  for (let s = 0; s < segs.length; s += 2) {
    const ax = pts[2 * segs[s]], ay = pts[2 * segs[s] + 1], bx = pts[2 * segs[s + 1]], by = pts[2 * segs[s + 1] + 1];
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - near - x0) / cell)), i1 = Math.min(gx - 1, Math.floor((Math.max(ax, bx) + near - x0) / cell));
    const j0 = Math.max(0, Math.floor((Math.min(ay, by) - near - y0) / cell)), j1 = Math.min(gy - 1, Math.floor((Math.max(ay, by) + near - y0) / cell));
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) bucket[i * gy + j].push(s);
  }
  const tooClose = (x: number, y: number): boolean => {
    const i = Math.min(gx - 1, Math.max(0, Math.floor((x - x0) / cell))), j = Math.min(gy - 1, Math.max(0, Math.floor((y - y0) / cell)));
    for (const s of bucket[i * gy + j]) {
      const ax = pts[2 * segs[s]], ay = pts[2 * segs[s] + 1], dx = pts[2 * segs[s + 1]] - ax, dy = pts[2 * segs[s + 1] + 1] - ay;
      const l2 = dx * dx + dy * dy;
      const u = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
      if (Math.hypot(x - ax - u * dx, y - ay - u * dy) < near) return true;
    }
    return false;
  };
  const rowH = (spacing * Math.sqrt(3)) / 2;
  for (let r = 0, y = y0 - rowH; y <= y1 + rowH; r++, y += rowH) {
    for (let x = x0 - spacing + (r % 2 ? spacing / 2 : 0); x <= x1 + spacing; x += spacing) {
      const px = x + (rand() - 0.5) * 0.4 * spacing, py = y + (rand() - 0.5) * 0.4 * spacing;
      if (px < x0 || px > x1 || py < y0 || py > y1) continue;
      if (!inside(fixedXY, ring, px, py) || tooClose(px, py)) continue;
      pts.push(px, py);
    }
  }
  const xy = Float64Array.from(pts);
  const segArr = Int32Array.from(segs);
  return { xy, tris: mesh(xy, segArr, ring), nFixed, strandVerts, keep, fill, sideVerts, ring, segs: segArr };
}

/** The same vertices and constraints, triangulated again at the positions xy. */
export function retriangulate(sheet: Sheet, xy: Float64Array): Sheet {
  return { ...sheet, xy, tris: mesh(xy, sheet.segs, sheet.ring) };
}

/** Write the constrained vertices' positions (strand points, outline points) into xy. */
export function setFixed(sheet: Sheet, strands: readonly Float64Array[], outline: readonly Float64Array[], xy: Float64Array): void {
  strands.forEach((s, i) => sheet.strandVerts[i].forEach((v, q) => { const j = sheet.keep[i][q]; xy[2 * v] = s[2 * j]; xy[2 * v + 1] = s[2 * j + 1]; }));
  outline.forEach((s, i) => sheet.sideVerts[i].forEach((v, j) => { xy[2 * v] = s[2 * j]; xy[2 * v + 1] = s[2 * j + 1]; }));
}

/** All points of strand i at the sheet's vertex positions xy (points left out of the sheet lie on the chord between kept ones). */
export function strandAt(sheet: Sheet, i: number, xy: Float64Array): Float64Array {
  const { a, b, u } = sheet.fill[i];
  const out = new Float64Array(2 * a.length);
  for (let j = 0; j < a.length; j++) {
    out[2 * j] = (1 - u[j]) * xy[2 * a[j]] + u[j] * xy[2 * b[j]];
    out[2 * j + 1] = (1 - u[j]) * xy[2 * a[j] + 1] + u[j] * xy[2 * b[j] + 1];
  }
  return out;
}

/** The points of an outline side at the sheet's vertex positions xy. */
export function lineAt(verts: Int32Array, xy: Float64Array): Float64Array {
  const out = new Float64Array(2 * verts.length);
  verts.forEach((v, j) => { out[2 * j] = xy[2 * v]; out[2 * j + 1] = xy[2 * v + 1]; });
  return out;
}

/** Triangles of the picture xy whose signed area is zero or negative. */
export function foldedCount(xy: Float64Array, tris: Int32Array): number {
  let n = 0;
  for (let i = 0; i < tris.length; i += 3) {
    const a = tris[i], b = tris[i + 1], c = tris[i + 2];
    const area = (xy[2 * b] - xy[2 * a]) * (xy[2 * c + 1] - xy[2 * a + 1]) - (xy[2 * c] - xy[2 * a]) * (xy[2 * b + 1] - xy[2 * a + 1]);
    if (!(area > 0)) n++;
  }
  return n;
}

/** Place points in the triangles of a picture (the triangle where the least barycentric weight is largest). */
export function locate(xy: Float64Array, tris: Int32Array, points: Float64Array): Spots {
  const nt = tris.length / 3;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < xy.length; i += 2) { x0 = Math.min(x0, xy[i]); x1 = Math.max(x1, xy[i]); y0 = Math.min(y0, xy[i + 1]); y1 = Math.max(y1, xy[i + 1]); }
  const g = Math.max(1, Math.round(Math.sqrt(nt / 2)));
  const cw = (x1 - x0) / g || 1, ch = (y1 - y0) / g || 1;
  const bucket: number[][] = Array.from({ length: g * g }, () => []);
  for (let t = 0; t < nt; t++) {
    let ax = Infinity, ay = Infinity, bx = -Infinity, by = -Infinity;
    for (let k = 0; k < 3; k++) { const v = tris[3 * t + k]; ax = Math.min(ax, xy[2 * v]); bx = Math.max(bx, xy[2 * v]); ay = Math.min(ay, xy[2 * v + 1]); by = Math.max(by, xy[2 * v + 1]); }
    const i0 = Math.max(0, Math.floor((ax - x0) / cw)), i1 = Math.min(g - 1, Math.floor((bx - x0) / cw));
    const j0 = Math.max(0, Math.floor((ay - y0) / ch)), j1 = Math.min(g - 1, Math.floor((by - y0) / ch));
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) bucket[i * g + j].push(t);
  }
  const n = points.length / 2;
  const tri = new Int32Array(n), w = new Float64Array(3 * n);
  const bary = (t: number, px: number, py: number, out: number[]): number => {
    const a = tris[3 * t], b = tris[3 * t + 1], c = tris[3 * t + 2];
    const ax = xy[2 * a], ay = xy[2 * a + 1];
    const d = (xy[2 * b] - ax) * (xy[2 * c + 1] - ay) - (xy[2 * c] - ax) * (xy[2 * b + 1] - ay);
    if (d === 0) { out[0] = out[1] = out[2] = -Infinity; return -Infinity; }
    const wb = ((px - ax) * (xy[2 * c + 1] - ay) - (xy[2 * c] - ax) * (py - ay)) / d;
    const wc = ((xy[2 * b] - ax) * (py - ay) - (px - ax) * (xy[2 * b + 1] - ay)) / d;
    out[0] = 1 - wb - wc; out[1] = wb; out[2] = wc;
    return Math.min(out[0], out[1], out[2]);
  };
  const tmp = [0, 0, 0];
  for (let p = 0; p < n; p++) {
    const px = points[2 * p], py = points[2 * p + 1];
    const i = Math.min(g - 1, Math.max(0, Math.floor((px - x0) / cw))), j = Math.min(g - 1, Math.max(0, Math.floor((py - y0) / ch)));
    let best = -Infinity, bt = -1;
    const look = (list: number[]): void => { for (const t of list) { const m = bary(t, px, py, tmp); if (m > best) { best = m; bt = t; if (m >= 0) w.set(tmp, 3 * p); } } };
    look(bucket[i * g + j]);
    if (best < 0) for (let t = 0; t < nt; t++) { const m = bary(t, px, py, tmp); if (m > best) { best = m; bt = t; } }
    bary(bt, px, py, tmp);
    tri[p] = bt;
    w.set(tmp, 3 * p);
  }
  return { tri, w };
}

/** Where the points placed by `locate` are when the vertices are at xy. */
export function carry(spots: Spots, tris: Int32Array, xy: Float64Array): Float64Array {
  const n = spots.tri.length;
  const out = new Float64Array(2 * n);
  for (let p = 0; p < n; p++) {
    for (let k = 0; k < 3; k++) {
      const v = tris[3 * spots.tri[p] + k], w = spots.w[3 * p + k];
      out[2 * p] += w * xy[2 * v]; out[2 * p + 1] += w * xy[2 * v + 1];
    }
  }
  return out;
}

/** The area enclosed by a closed line. */
export function enclosed(xy: Float64Array): number {
  let s = 0;
  for (let i = 0; i + 3 < xy.length; i += 2) s += xy[i] * xy[i + 3] - xy[i + 2] * xy[i + 1];
  return Math.abs(s) / 2;
}

/** A closed line with points added so that no segment is longer than `step`. */
export function densify(xy: Float64Array, step: number): Float64Array {
  const out: number[] = [xy[0], xy[1]];
  for (let i = 0; i + 3 < xy.length; i += 2) {
    const dx = xy[i + 2] - xy[i], dy = xy[i + 3] - xy[i + 1];
    const parts = Math.max(1, Math.ceil(Math.hypot(dx, dy) / step));
    for (let k = 1; k < parts; k++) out.push(xy[i] + (dx * k) / parts, xy[i + 1] + (dy * k) / parts);
    out.push(xy[i + 2], xy[i + 3]);
  }
  return Float64Array.from(out);
}

/** Mean value weights of the free vertices of a sheet at its own picture, as rows: neighbours and weights. */
export interface Rows { readonly start: Int32Array; readonly nb: Int32Array; readonly w: Float64Array }

export function meanValueRows(sheet: Pick<Sheet, 'xy' | 'tris' | 'nFixed'>): Rows {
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
export function relax(rows: Rows, nFixed: number, xy: Float64Array, tol: number): number {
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
