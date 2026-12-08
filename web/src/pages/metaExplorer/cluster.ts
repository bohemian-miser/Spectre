/**
 * One level-(L + 1) supertile as it morphs: every point it draws, at t = 0
 * (its level-L children as hexagons with their lines) and at t = 1 (its own
 * hexagon with its own lines), both in the level-L frame. A point at time t
 * is (1 − t)·from + t·to; nothing else depends on t.
 *
 * Border. Edge J of the supertile is a chain of child edges. Its points are
 * the child corners along it and the crossings on it. At t = 1 the
 * crossings sit evenly along side J of the hexagon, and each child corner
 * sits between the crossings either side of it (`inGap`). Every border
 * point is worked out from lattice points both neighbours share, in an
 * order both agree on, so two supertiles get the same floats for the border
 * between them.
 *
 * Inside. Child corners and child centres inside the supertile go, at
 * t = 1, where each is the mean of its neighbours (a Tutte embedding into
 * the hexagon). Each child is a fan of triangles from its centre to the
 * points round its rim; the supertile's interior at time t is that mesh.
 *
 * Strands. A strand through the supertile is a run of child lines; at t = 1
 * it is the supertile's own line. A point some share of the way along the
 * run, by length, goes to the point the same share of the way along that
 * line. A circuit that closes inside is carried by the mesh and fades.
 */
import { childType, edgeParts, gluedPairs, locateChildEdge, type HexType } from '../../core';
import type { State } from '../period/period';
import { offsets, edgeOfPos } from '../harmonicProof/simulation';
import type { Node } from './address';
import type { Borders } from './borders';
import { lineShape, linePoint, sidesApart, type LineShape } from './curves';
import { betweenOn, compose, crossingOn, edgeEnds, fineKey, fx, fy, inGap, inwardNormal, shareOn, type Fine, type Motion } from './lattice';
import { clusterShape, simApply, type Sim } from './shape';

/**
 * How many segments a child line is drawn with: one number for every line,
 * or a rule given the child line (in the level-L frame), the supertile's
 * line it is part of (in the supertile's own frame; null for a circuit
 * closed inside) and the share of that line's length this child line makes.
 */
export type Samples = number | ((from: LineShape, to: LineShape | null, share: number) => number);

const countOf = (s: Samples, from: LineShape, to: LineShape | null, share: number): number =>
  (typeof s === 'number' ? s : Math.max(1, Math.floor(s(from, to, share))));

/** A line's length, roughly: between its chord and its control polygon. */
const roughLength = (l: LineShape): number =>
  (Math.hypot(l.qx - l.px, l.qy - l.py) + Math.hypot(l.c[0] - l.px, l.c[1] - l.py) + Math.hypot(l.c[2] - l.c[0], l.c[3] - l.c[1]) + Math.hypot(l.qx - l.c[2], l.qy - l.c[3])) / 2;

export interface MorphLine {
  /** x, y per point; the same number of points in both. */
  readonly from: Float64Array;
  readonly to: Float64Array;
  /** The point each child line starts at, and last the final point: piece k is points starts[k] to starts[k + 1]. */
  readonly starts: Int32Array;
  /** For a strand: per point, the parameter of the supertile's line it goes to (0 at the first end, 1 at the second). */
  readonly along: Float64Array | null;
  /** The child lines in order: slot, type and the border positions entered and left by. */
  readonly pieces: readonly { readonly slot: number; readonly type: HexType; readonly p: number; readonly q: number }[];
  /** The supertile's border positions a strand joins; null for a circuit closed inside. */
  readonly ends: { readonly p: number; readonly q: number } | null;
  /** Segments that are not drawn: by segment index (points i to i + 1), 1 to leave out. Left out, every one is drawn. */
  readonly gaps?: Uint8Array;
}

export interface MorphCell {
  readonly slot: number;
  readonly type: HexType;
  /** Placement in the level-L frame. */
  readonly at: Motion;
  readonly centre: number;
  /** Mesh vertex of the child's vertex 0 to 5 (vertex j starts edge j). */
  readonly corners: readonly number[];
  /** Mesh vertices round the rim from vertex 0, edge by edge, with the crossings on border edges. */
  readonly rim: readonly number[];
}

export interface MorphCluster {
  readonly key: string;
  readonly node: Node;
  readonly type: HexType;
  /** Placement of the supertile's hexagon in the level-(L + 1) frame, and its hand. */
  readonly at: Motion;
  readonly hand: number;
  /** Mesh vertices: x, y per vertex at t = 0 and at t = 1. */
  readonly from: Float64Array;
  readonly to: Float64Array;
  /** Triangles, three vertices each, anticlockwise at t = 0. */
  readonly tris: Uint32Array;
  /** The vertex at the supertile's corner J (start of edge J). */
  readonly corners: readonly number[];
  /** Per edge J: the vertices along it from corner J to corner J + 1. */
  readonly sides: readonly (readonly number[])[];
  /** Per edge J: the vertex of each crossing, in border order. */
  readonly crossings: readonly (readonly number[])[];
  readonly cells: readonly MorphCell[];
  /** Child edges inside the supertile, two vertices each; they fade. */
  readonly inner: Uint32Array;
  readonly strands: readonly MorphLine[];
  readonly loops: readonly MorphLine[];
}

/** Solve A·x = b for two right-hand sides at once, by elimination with row pivoting. */
function solve(A: number[][], bx: number[], by: number[]): void {
  const n = A.length;
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    if (piv !== c) {
      [A[c], A[piv]] = [A[piv], A[c]];
      [bx[c], bx[piv]] = [bx[piv], bx[c]];
      [by[c], by[piv]] = [by[piv], by[c]];
    }
    for (let r = c + 1; r < n; r++) {
      const f = A[r][c] / A[c][c];
      if (f === 0) continue;
      for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
      bx[r] -= f * bx[c]; by[r] -= f * by[c];
    }
  }
  for (let r = n - 1; r >= 0; r--) {
    let sx = bx[r], sy = by[r];
    for (let k = r + 1; k < n; k++) { sx -= A[r][k] * bx[k]; sy -= A[r][k] * by[k]; }
    bx[r] = sx / A[r][r]; by[r] = sy / A[r][r];
  }
}

/**
 * Where the crossings of one side of the supertile sit at t = 1, when not
 * spread evenly: crossing k (from the side's start) `num[k]`/`den` of the
 * way along. Child corners on the side sit evenly between the crossings
 * either side of them.
 */
export interface Spacing { readonly den: number; readonly num: readonly number[] }

/** What a cluster is built from: the borders of its children's level and the one above, and how the children make the supertile. */
export type ClusterSource = Pick<Borders, 'state' | 'composition'>;

export interface ClusterInput {
  readonly key: string;
  readonly node: Node;
  readonly type: HexType;
  /** The level of the children. */
  readonly level: number;
  /** The supertile's placement in the level-(L + 1) frame and its hand there. */
  readonly at: Motion;
  readonly hand: number;
  /** The cluster frame's placement in the level-L frame. */
  readonly cluster: Motion;
  /** From the level-(L + 1) frame to the level-L frame. */
  readonly sim: Sim;
  /** Segments per child line. */
  readonly samples: Samples;
  /** Every line a straight segment between its two ends, instead of a curve. */
  readonly straight?: boolean;
  /** Per side of the supertile, where its crossings sit at t = 1; left out, evenly. */
  readonly spacing?: (side: number) => Spacing;
}

export function buildCluster(borders: ClusterSource, input: ClusterInput): MorphCluster {
  const { type, level, at, hand, sim, samples } = input;
  const h = -hand; // the children's hand
  const lo: State = borders.state(level);
  const hi: State = borders.state(level + 1);
  const comp = borders.composition(level, type);
  const shape = clusterShape(type, h);

  const from: number[] = [];
  const to: number[] = [];
  const vertexOf = new Map<string, number>();
  const fixed: boolean[] = [];
  const newVertex = (): number => { from.push(0, 0); to.push(0, 0); fixed.push(false); return fixed.length - 1; };
  const lattice = (p: Fine): number => {
    const k = fineKey(p);
    let i = vertexOf.get(k);
    if (i === undefined) {
      i = newVertex();
      vertexOf.set(k, i);
      from[2 * i] = fx(p); from[2 * i + 1] = fy(p);
    }
    return i;
  };

  // the children
  const place: (Motion | null)[] = shape.child.map((m) => (m ? compose(input.cluster, m) : null));
  const kids: { slot: number; type: HexType; at: Motion; centre: number; corners: number[] }[] = [];
  for (let s = 0; s < 8; s++) {
    const t = childType(type, s);
    if (!t) continue;
    const m = place[s]!;
    const corners = [0, 1, 2, 3, 4, 5].map((j) => lattice(edgeEnds(m, h, j).start));
    const centre = newVertex();
    from[2 * centre] = fx(m); from[2 * centre + 1] = fy(m);
    kids.push({ slot: s, type: t, at: m, centre, corners });
  }
  const kidAt = new Map(kids.map((k) => [k.slot, k]));

  // the border, edge by edge
  const corners: number[] = [];
  const sides: number[][] = [];
  const crossings: number[][] = [];
  /** by `${slot}.${edge}`: the crossings on that child edge from its start to its end */
  const onChildEdge = new Map<string, number[]>();
  for (let J = 0; J < 6; J++) {
    const parts = edgeParts(type, J);
    const side = edgeEnds(at, hand, J);
    const n = hi[type].perEdge[J];
    const sp = input.spacing?.(J);
    const cross: number[] = [];
    for (let k = 0; k < n; k++) {
      const v = newVertex();
      fixed[v] = true;
      if (sp) shareOn(side.start, side.end, sp.num[k], sp.den, to, 2 * v);
      else crossingOn(side.start, side.end, k, n, to, 2 * v);
      simApply(sim, to, 2 * v);
      cross.push(v);
    }
    const chain: number[] = [];
    // child corners strictly inside the edge, by the gap they fall in
    const gapOf: number[] = [];
    let before = 0;
    const counts = parts.map((p) => lo[childType(type, p.s)!].perEdge[p.e]);
    for (let i = 1; i < parts.length; i++) { before += counts[i - 1]; gapOf.push(before); }
    const inSameGap = (g: number): number => gapOf.filter((x) => x === g).length;
    let prevEnd: Fine | null = null;
    let done = 0;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      const kid = kidAt.get(p.s)!;
      const e = edgeEnds(kid.at, h, p.e);
      // a child edge runs against its parent's border
      if (prevEnd && fineKey(prevEnd) !== fineKey(e.end)) throw new Error(`${type}: edge ${J} is not a chain`);
      const v = lattice(e.end);
      fixed[v] = true;
      if (i === 0) {
        corners.push(v);
        to[2 * v] = fx(side.start); to[2 * v + 1] = fy(side.start);
      } else {
        const g = gapOf[i - 1];
        let q = 0;
        for (let x = 0; x < i - 1; x++) if (gapOf[x] === g) q++;
        if (sp) betweenOn(side.start, side.end, g === 0 ? 0 : sp.num[g - 1], g === n ? sp.den : sp.num[g], q, inSameGap(g), sp.den, to, 2 * v);
        else inGap(side.start, side.end, g, q, inSameGap(g), n, to, 2 * v);
      }
      simApply(sim, to, 2 * v);
      chain.push(v);
      const m = counts[i];
      const mine: number[] = new Array(m);
      for (let c = m - 1; c >= 0; c--) {
        // the child's crossing c is the parent's crossing done + (m − 1 − c)
        const v2 = cross[done + (m - 1 - c)];
        crossingOn(e.start, e.end, c, m, from, 2 * v2);
        mine[c] = v2;
        chain.push(v2);
      }
      onChildEdge.set(`${p.s}.${p.e}`, mine);
      done += m;
      prevEnd = e.start;
    }
    if (done !== n) throw new Error(`${type}: edge ${J} has ${done} crossings on its parts and ${n} on its border`);
    sides.push(chain);
    crossings.push(cross);
  }
  for (let J = 0; J < 6; J++) sides[J].push(corners[(J + 1) % 6]);

  // inside: every free vertex at the mean of its neighbours
  const nbrs: Set<number>[] = fixed.map(() => new Set<number>());
  const link = (a: number, b: number): void => { nbrs[a].add(b); nbrs[b].add(a); };
  for (const k of kids) for (let j = 0; j < 6; j++) {
    link(k.corners[j], k.corners[(j + 1) % 6]);
    link(k.centre, k.corners[j]);
  }
  const free: number[] = [];
  const row = new Map<number, number>();
  for (let v = 0; v < fixed.length; v++) if (!fixed[v]) { row.set(v, free.length); free.push(v); }
  const A = free.map(() => new Array<number>(free.length).fill(0));
  const bx = new Array<number>(free.length).fill(0), by = new Array<number>(free.length).fill(0);
  free.forEach((v, r) => {
    A[r][r] = nbrs[v].size;
    for (const w of [...nbrs[v]].sort((a, b) => a - b)) {
      const c = row.get(w);
      if (c !== undefined) A[r][c] -= 1;
      else { bx[r] += to[2 * w]; by[r] += to[2 * w + 1]; }
    }
  });
  solve(A, bx, by);
  free.forEach((v, r) => { to[2 * v] = bx[r]; to[2 * v + 1] = by[r]; });

  // the mesh: a fan per child
  const cells: MorphCell[] = [];
  const tris: number[] = [];
  for (const k of kids) {
    const rim: number[] = [];
    for (let j = 0; j < 6; j++) {
      rim.push(k.corners[j]);
      const on = onChildEdge.get(`${k.slot}.${j}`);
      if (on) rim.push(...on);
    }
    for (let i = 0; i < rim.length; i++) {
      const a = rim[i], b = rim[(i + 1) % rim.length];
      if (h > 0) tris.push(k.centre, a, b); else tris.push(k.centre, b, a);
    }
    cells.push({ slot: k.slot, type: k.type, at: k.at, centre: k.centre, corners: k.corners, rim });
  }
  const inner: number[] = [];
  for (const [a] of gluedPairs(type)) {
    const k = kidAt.get(a.s)!;
    inner.push(k.corners[a.e], k.corners[(a.e + 1) % 6]);
  }

  const F = Float64Array.from(from), T = Float64Array.from(to);

  // lines
  const scratch = [0, 0];
  /** A child's crossing at t = 0, and the inward normal of the edge it is on. */
  const childEnd = (slot: number, t: HexType, pos: number): { x: number; y: number; j: number; nx: number; ny: number } => {
    const e = edgeOfPos(offsets(lo[t]), pos);
    const m = kidAt.get(slot)!.at;
    const ends = edgeEnds(m, h, e.j);
    const n = inwardNormal(ends.start, ends.end, m);
    const loc = locateChildEdge(type, slot, e.j);
    if (loc.kind === 'outside') {
      const v = onChildEdge.get(`${slot}.${e.j}`)![e.i];
      return { x: F[2 * v], y: F[2 * v + 1], j: e.j, nx: n.x, ny: n.y };
    }
    crossingOn(ends.start, ends.end, e.i, lo[t].perEdge[e.j], scratch, 0);
    return { x: scratch[0], y: scratch[1], j: e.j, nx: n.x, ny: n.y };
  };
  const childLine = (slot: number, t: HexType, p: number, q: number) => {
    const a = childEnd(slot, t, p), b = childEnd(slot, t, q);
    return lineShape(a.x, a.y, b.x, b.y, a.nx, a.ny, b.nx, b.ny, sidesApart(a.j, b.j), input.straight);
  };
  const piecesOf = (enters: readonly { slot: number; pos: number }[]) => enters.map((c) => {
    const t = childType(type, c.slot)!;
    return { slot: c.slot, type: t, p: c.pos, q: lo[t].mate[c.pos] };
  });

  const strands: MorphLine[] = [];
  const oHi = offsets(hi[type]);
  for (const r of comp.routes) {
    const pieces = piecesOf(r.enters);
    const a = edgeOfPos(oHi, r.from), b = edgeOfPos(oHi, r.to);
    const va = crossings[a.j][a.i], vb = crossings[b.j][b.i];
    // the supertile's own line, in its own frame
    const sa = edgeEnds(at, hand, a.j), sb = edgeEnds(at, hand, b.j);
    const pa = [0, 0], pb = [0, 0];
    crossingOn(sa.start, sa.end, a.i, hi[type].perEdge[a.j], pa, 0);
    crossingOn(sb.start, sb.end, b.i, hi[type].perEdge[b.j], pb, 0);
    const na = inwardNormal(sa.start, sa.end, at), nb = inwardNormal(sb.start, sb.end, at);
    const big = lineShape(pa[0], pa[1], pb[0], pb[1], na.x, na.y, nb.x, nb.y, sidesApart(a.j, b.j), input.straight);
    const smalls = pieces.map((piece) => childLine(piece.slot, piece.type, piece.p, piece.q));
    const lengths = typeof samples === 'number' ? null : smalls.map(roughLength);
    const whole = lengths ? lengths.reduce((x, y) => x + y, 0) : 1;
    const starts = new Int32Array(pieces.length + 1);
    smalls.forEach((small, k) => { starts[k + 1] = starts[k] + countOf(samples, small, big, lengths && whole > 0 ? lengths[k] / whole : 1); });
    const n = starts[pieces.length] + 1;
    const lf = new Float64Array(2 * n), lt = new Float64Array(2 * n);
    smalls.forEach((small, k) => {
      const count = starts[k + 1] - starts[k];
      for (let i = k === 0 ? 0 : 1; i <= count; i++) linePoint(small, i / count, lf, 2 * (starts[k] + i));
    });
    // point i of the chain goes to the point of the supertile's line the same share of the way along, by length
    const ls = alongByLength(lf, n, big);
    for (let i = 0; i < n; i++) {
      linePoint(big, ls[i], lt, 2 * i);
      simApply(sim, lt, 2 * i);
    }
    // the ends are the border's own points, bit for bit
    lf[0] = F[2 * va]; lf[1] = F[2 * va + 1]; lt[0] = T[2 * va]; lt[1] = T[2 * va + 1];
    lf[2 * n - 2] = F[2 * vb]; lf[2 * n - 1] = F[2 * vb + 1]; lt[2 * n - 2] = T[2 * vb]; lt[2 * n - 1] = T[2 * vb + 1];
    strands.push({ from: lf, to: lt, starts, along: ls, pieces, ends: { p: r.from, q: r.to } });
  }

  const cellOfSlot = new Map(cells.map((c) => [c.slot, c]));
  const loops: MorphLine[] = [];
  for (const walk of comp.circuits) {
    const pieces = piecesOf(walk);
    const smalls = pieces.map((piece) => childLine(piece.slot, piece.type, piece.p, piece.q));
    const starts = new Int32Array(pieces.length + 1);
    smalls.forEach((small, k) => { starts[k + 1] = starts[k] + countOf(samples, small, null, 1); });
    const n = starts[pieces.length] + 1;
    const lf = new Float64Array(2 * n), lt = new Float64Array(2 * n);
    pieces.forEach((piece, k) => {
      const small = smalls[k];
      const cell = cellOfSlot.get(piece.slot)!;
      const count = starts[k + 1] - starts[k];
      for (let i = k === 0 ? 0 : 1; i <= count; i++) {
        const at2 = 2 * (starts[k] + i);
        linePoint(small, i / count, lf, at2);
        carry(F, T, cell, lf[at2], lf[at2 + 1], lt, at2);
      }
    });
    lt[2 * n - 2] = lt[0]; lt[2 * n - 1] = lt[1];
    loops.push({ from: lf, to: lt, starts, along: null, pieces, ends: null });
  }

  return { key: input.key, node: input.node, type, at, hand, from: F, to: T, tris: Uint32Array.from(tris), corners, sides, crossings, cells, inner: Uint32Array.from(inner), strands, loops };
}

/** Steps the length of a line is measured in. */
const LENGTH_STEPS = 64;

/**
 * For each of the n points of a polyline, the parameter of `line` that is
 * the same share of the way along it, by length, as the point is along the
 * polyline.
 */
function alongByLength(xy: Float64Array, n: number, line: LineShape): Float64Array {
  const share = new Float64Array(n);
  for (let i = 1; i < n; i++) share[i] = share[i - 1] + Math.hypot(xy[2 * i] - xy[2 * i - 2], xy[2 * i + 1] - xy[2 * i - 1]);
  const total = share[n - 1];
  const len = new Float64Array(LENGTH_STEPS + 1);
  const a = [0, 0], b = [0, 0];
  linePoint(line, 0, a, 0);
  for (let k = 1; k <= LENGTH_STEPS; k++) {
    linePoint(line, k / LENGTH_STEPS, b, 0);
    len[k] = len[k - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]);
    a[0] = b[0]; a[1] = b[1];
  }
  const out = new Float64Array(n);
  let k = 1;
  for (let i = 1; i < n - 1; i++) {
    const want = total > 0 ? (share[i] / total) * len[LENGTH_STEPS] : (i / (n - 1)) * len[LENGTH_STEPS];
    while (k < LENGTH_STEPS && len[k] < want) k++;
    const span = len[k] - len[k - 1];
    out[i] = (k - 1 + (span > 0 ? (want - len[k - 1]) / span : 0)) / LENGTH_STEPS;
  }
  out[n - 1] = 1;
  return out;
}

/** Barycentric weights of (x, y) in the triangle a, b, c of `pos`; the smallest weight is how far inside the point is. */
function weights(pos: Float64Array, a: number, b: number, c: number, x: number, y: number, w: number[]): number {
  const ax = pos[2 * a], ay = pos[2 * a + 1], bx = pos[2 * b], by = pos[2 * b + 1], cx = pos[2 * c], cy = pos[2 * c + 1];
  const d = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
  w[1] = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / d;
  w[2] = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / d;
  w[0] = 1 - w[1] - w[2];
  return Math.min(w[0], w[1], w[2]);
}

/**
 * Where the mesh takes a point of a child: the point's weights in the fan
 * triangle of `src` that holds it, applied to the same triangle of `dst`.
 * Returns how far inside that triangle the point was (negative: outside
 * the child, by that much).
 */
export function carry(src: Float64Array, dst: Float64Array, cell: MorphCell, x: number, y: number, out: Float64Array | number[], at: number): number {
  const w = [0, 0, 0], bw = [0, 0, 0];
  let best = -Infinity, ba = 0, bb = 0;
  const rim = cell.rim;
  for (let i = 0; i < rim.length; i++) {
    const a = rim[i], b = rim[(i + 1) % rim.length];
    const m = weights(src, cell.centre, a, b, x, y, w);
    if (m > best) { best = m; ba = a; bb = b; bw[0] = w[0]; bw[1] = w[1]; bw[2] = w[2]; }
  }
  const c = cell.centre;
  out[at] = bw[0] * dst[2 * c] + bw[1] * dst[2 * ba] + bw[2] * dst[2 * bb];
  out[at + 1] = bw[0] * dst[2 * c + 1] + bw[1] * dst[2 * ba + 1] + bw[2] * dst[2 * bb + 1];
  return best;
}
