/**
 * A supertile's lines moved from its children's picture to its own
 * metatile's with no two ever meeting (docs/research/isotopy/ISOTOPY.md).
 *
 * The motion is a list of pictures (knots); between one and the next every
 * point moves in a straight line.
 *
 *  - Knot 0 to knot 1. Every line is carried by the cluster's mesh
 *    (`carried.ts`) from the children to the supertile's hexagon. Circuits
 *    closed inside fade over this piece.
 *  - Knot 1 to the last. The hexagon and its crossings stay put. The
 *    strands go from where the mesh left them to the metatile's lines. The
 *    straight move is tried; if lines would touch, pictures are put in
 *    between: the strands as carried by a triangulation of the hexagon that
 *    has both sets of lines among its edges (`compatible.ts`), drawn for
 *    mixed weights (`convex.ts`).
 *
 * Every piece is passed by `firstContact` (`certificate.ts`) with the
 * supertile's outline among the lines, so no point of a line is ever on
 * another line, on its own line elsewhere, or on the outline.
 */
import { leastMeshArea } from '../check';
import type { MorphCluster } from '../cluster';
import { lineShape, linePoint, sidesApart } from '../curves';
import { carryLine, type Carried } from './carried';
import { firstContact, type Moving } from './certificate';
import { clipEars, facesOf, overlay } from './compatible';
import { hitsAmong } from './crossings';
import { leastOf, pathBetween, type Mesh } from './convex';

export interface Isotopy {
  /**
   * How far through the second part each knot is: `at[0]` and `at[1]` are 0
   * (the children's picture, and the mesh's picture in the hexagon), the
   * last is 1 (the metatile).
   */
  readonly at: readonly number[];
  /** Per strand of the cluster: x, y per point at each knot. */
  readonly strands: readonly (readonly Float64Array[])[];
  /** Circuits closed inside, at knot 0 and knot 1; each ends on its first point. */
  readonly loops: readonly { readonly from: Float64Array; readonly mesh: Float64Array }[];
  readonly stats: {
    readonly strands: number; readonly loops: number;
    /** Points on the strands. */
    readonly points: number;
    /** Straight pieces: knots less one. */
    readonly pieces: number;
    /** The least signed area of a triangle of the cluster's mesh over the first piece. */
    readonly meshLeast: number;
    /** When lines first touch if the second part is one straight move; null if they never do. */
    readonly straight: number | null;
    /** The triangulation's vertices and triangles; 0 when the straight move passed and none was built. */
    readonly vertices: number; readonly triangles: number;
  };
}

const signed = (xy: ArrayLike<number>): number => {
  let a = 0;
  const n = xy.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) a += xy[2 * j] * xy[2 * i + 1] - xy[2 * i] * xy[2 * j + 1];
  return a / 2;
};

/** `c` with `from` and `to` in one frame (`ownCluster`). */
export function buildIsotopy(c: MorphCluster): Isotopy {
  const first = leastMeshArea(c);
  if (!(first.area > 0)) throw new Error(`isotopy: the cluster's mesh folds at t = ${first.t}`);
  const F = c.from, T = c.to;

  // the hexagon's boundary: each corner, then the crossings of its side
  const boundary: number[] = [];
  const W: number[] = [], M: number[] = [];
  const idOf = new Map<number, number>();
  const add = (x: number, y: number, mx: number, my: number): number => { W.push(x, y); M.push(mx, my); return W.length / 2 - 1; };
  for (let J = 0; J < 6; J++) for (const v of [c.corners[J], ...c.crossings[J]]) {
    const id = add(T[2 * v], T[2 * v + 1], T[2 * v], T[2 * v + 1]);
    idOf.set(v, id);
    boundary.push(id);
  }
  const fixedCount = boundary.length;
  let cx = 0, cy = 0;
  for (const v of c.corners) { cx += T[2 * v] / 6; cy += T[2 * v + 1] / 6; }
  const sideOf: number[] = [], flat: number[] = [];
  c.crossings.forEach((list, J) => list.forEach((v) => { flat.push(v); sideOf.push(J); }));
  const normal = (J: number): [number, number] => {
    const a = c.corners[J], b = c.corners[(J + 1) % 6];
    const x = cx - (T[2 * a] + T[2 * b]) / 2, y = cy - (T[2 * a + 1] + T[2 * b + 1]) / 2, len = Math.hypot(x, y);
    return [x / len, y / len];
  };

  // strands: carried by the mesh, and each point's place on the metatile's line
  const carried: Carried[] = [];
  const chords: number[][] = [];
  const pt = [0, 0];
  for (const s of c.strands) {
    const k = carryLine(c, s);
    const va = flat[s.ends!.p], vb = flat[s.ends!.q], Ja = sideOf[s.ends!.p], Jb = sideOf[s.ends!.q];
    const na = normal(Ja), nb = normal(Jb);
    const big = lineShape(T[2 * va], T[2 * va + 1], T[2 * vb], T[2 * vb + 1], na[0], na[1], nb[0], nb[1], sidesApart(Ja, Jb));
    const n = k.from.length / 2;
    // the ends are the border's own points
    const from = Float64Array.from(k.from);
    from[0] = F[2 * va]; from[1] = F[2 * va + 1]; from[2 * n - 2] = F[2 * vb]; from[2 * n - 1] = F[2 * vb + 1];
    carried.push({ ...k, from });
    const chord: number[] = [idOf.get(va)!];
    for (let i = 1; i < n - 1; i++) {
      const j = k.source[i], u = k.share[i];
      linePoint(big, s.along![j] + (s.along![j + 1] - s.along![j]) * u, pt, 0);
      chord.push(add(k.mesh[2 * i], k.mesh[2 * i + 1], pt[0], pt[1]));
    }
    chord.push(idOf.get(vb)!);
    chords.push(chord);
  }
  const loops = c.loops.map((l) => {
    const k = carryLine(c, l), n = k.from.length;
    const from = Float64Array.from(k.from), mesh = Float64Array.from(k.mesh);
    from[n - 2] = from[0]; from[n - 1] = from[1]; mesh[n - 2] = mesh[0]; mesh[n - 1] = mesh[1];
    return { from, mesh };
  });
  const pick = (d: ArrayLike<number>, chord: readonly number[]): Float64Array => {
    const xy = new Float64Array(2 * chord.length);
    chord.forEach((v, k) => { xy[2 * k] = d[2 * v]; xy[2 * k + 1] = d[2 * v + 1]; });
    return xy;
  };

  // the children's picture has no two lines meeting
  const start = [...carried.map((k, id) => ({ xy: k.from, id })), ...loops.map((l, i) => ({ xy: l.from, id: carried.length + i }))];
  if (hitsAmong(start).length || hitsAmong(start, true).length) throw new Error('isotopy: lines of the children already meet');

  // knot 0 to knot 1: the mesh, with the outline
  const sides = (xy: Float64Array): Float64Array[] => c.sides.map((side) => pick(xy, side));
  const sidesFrom = sides(F), sidesTo = sides(T);
  const one: Moving[] = [
    ...chords.map((chord, i) => ({ from: carried[i].from, to: pick(W, chord) })),
    ...loops.map((l) => ({ from: l.from, to: l.mesh })),
    ...sidesFrom.map((from, J) => ({ from, to: sidesTo[J] })),
  ];
  const hit = firstContact(one);
  if (hit) throw new Error(`isotopy: carried by the mesh, lines touch at t = ${hit.t}`);

  // knot 1 on: straight if that passes
  const hexagon: Moving[] = sidesTo.map((xy) => ({ from: xy, to: xy }));
  const contact = (a: ArrayLike<number>, b: ArrayLike<number>): number | null =>
    firstContact([...chords.map((chord) => ({ from: pick(a, chord), to: pick(b, chord) })), ...hexagon])?.t ?? null;
  const straight = contact(W, M);
  let at: readonly number[] = [0, 1], drawings: readonly ArrayLike<number>[] = [W, M];
  let vertices = 0, triangles = 0;
  if (straight !== null) {
    // one triangulation for both pictures, face by face
    const faces = facesOf({ boundary, chords });
    const tris: number[] = [];
    const orient = Math.sign(signed(boundary.flatMap((v) => [W[2 * v], W[2 * v + 1]])));
    for (const f of faces) {
      const face = orient > 0 ? f : [...f].reverse();
      const n = face.length;
      const w = pick(W, face), m = pick(M, face);
      const o = overlay(n, clipEars(w), clipEars(m));
      const ids: number[] = [...face];
      for (const x of o.added) {
        const ua = (x.ra + 1) / (x.ma + 1), ub = (x.rb + 1) / (x.mb + 1);
        const [a0, a1] = x.a, [b0, b1] = x.b;
        ids.push(add(w[2 * a0] + (w[2 * a1] - w[2 * a0]) * ua, w[2 * a0 + 1] + (w[2 * a1 + 1] - w[2 * a0 + 1]) * ua,
          m[2 * b0] + (m[2 * b1] - m[2 * b0]) * ub, m[2 * b0 + 1] + (m[2 * b1 + 1] - m[2 * b0 + 1]) * ub));
      }
      for (const t of o.tris) tris.push(ids[t[0]], ids[t[1]], ids[t[2]]);
    }
    vertices = W.length / 2; triangles = tris.length / 3;
    const fixed = new Uint8Array(vertices);
    for (let i = 0; i < fixedCount; i++) fixed[i] = 1;
    const mesh: Mesh = { tris: Int32Array.from(tris), fixed };
    const p0 = Float64Array.from(W), p1 = Float64Array.from(M);
    if (!(leastOf(mesh, p0) > 0) || !(leastOf(mesh, p1) > 0)) throw new Error('isotopy: the triangulation is folded in one of the two pictures');
    const path = pathBetween(mesh, p0, p1, (a, b) => contact(a, b) === null);
    at = path.at; drawings = path.drawings;
  }

  return {
    at: [0, ...at],
    strands: chords.map((chord, i) => [carried[i].from, ...drawings.map((d) => pick(d, chord))]),
    loops,
    stats: {
      strands: chords.length, loops: loops.length, points: chords.reduce((n, ch) => n + ch.length, 0),
      pieces: at.length, meshLeast: first.area, straight, vertices, triangles,
    },
  };
}

/** The share of the morph the first piece takes. The rest is spread over the other knots in proportion to `at`. */
export const FIRST_PART = 0.5;

/** Which two knots time t lies between, and how far from the first to the second. */
export function knotAt(iso: Isotopy, t: number): { k: number; u: number } {
  if (t <= 0) return { k: 0, u: 0 };
  if (t < FIRST_PART) return { k: 0, u: t / FIRST_PART };
  const s = Math.min(1, (t - FIRST_PART) / (1 - FIRST_PART));
  let k = 1;
  while (k + 2 < iso.at.length && iso.at[k + 1] <= s) k++;
  const span = iso.at[k + 1] - iso.at[k];
  return { k, u: span > 0 ? Math.min(1, (s - iso.at[k]) / span) : 0 };
}

/** The strands at time t: x, y per point, per strand. */
export function strandsAt(iso: Isotopy, t: number): Float64Array[] {
  const { k, u } = knotAt(iso, t);
  return iso.strands.map((frames) => {
    const a = frames[k], b = frames[k + 1], out = new Float64Array(a.length);
    // at a knot, the knot's own numbers
    for (let i = 0; i < out.length; i++) out[i] = u === 1 ? b[i] : a[i] + (b[i] - a[i]) * u;
    return out;
  });
}

/** The circuits closed inside at time t, and how opaque: they fade over the first piece. */
export function loopsAt(iso: Isotopy, t: number): { lines: Float64Array[]; opacity: number } {
  const u = Math.min(1, t / FIRST_PART);
  return {
    opacity: 1 - u,
    lines: iso.loops.map((l) => { const out = new Float64Array(l.from.length); for (let i = 0; i < out.length; i++) out[i] = l.from[i] + (l.mesh[i] - l.from[i]) * u; return out; }),
  };
}
