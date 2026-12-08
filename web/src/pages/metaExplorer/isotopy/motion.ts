/**
 * A supertile's morph as a list of pictures (knots) with every point moving
 * in a straight line from one to the next: the common form of every
 * candidate motion, so that one test and one renderer serve them all.
 *
 * All positions are in the frame of `ownCluster` (`own.ts`).
 */
import type { MorphCluster } from '../cluster';
import { firstContact, type Moving } from './certificate';
import { buildIsotopy } from './isotopy';

export interface Motion {
  readonly name: string;
  /** The time of each knot: increasing, the first 0 and the last 1. */
  readonly times: readonly number[];
  /** Per strand of the cluster, per knot: x, y per point. The first and last points are on the outline. */
  readonly strands: readonly (readonly Float64Array[])[];
  /** Per circuit closed inside, per knot: x, y per point, the last point equal to the first. */
  readonly loops: readonly (readonly Float64Array[])[];
  /** Per side of the supertile (0 to 5), per knot: x, y per point along it. */
  readonly outline: readonly (readonly Float64Array[])[];
  /** Per knot: how opaque the circuits (and the child edges inside) are. Between knots it is mixed like the positions. */
  readonly fade: readonly number[];
}

export interface Picture {
  readonly strands: Float64Array[];
  readonly loops: Float64Array[];
  readonly outline: Float64Array[];
  readonly fade: number;
}

const mix = (a: Float64Array, b: Float64Array, u: number): Float64Array => {
  if (u === 0) return a;
  if (u === 1) return b;
  const out = new Float64Array(a.length);
  for (let i = 0; i < out.length; i++) out[i] = a[i] + (b[i] - a[i]) * u;
  return out;
};

/** The picture at time t. */
export function pictureAt(m: Motion, t: number): Picture {
  let k = 0;
  while (k + 2 < m.times.length && m.times[k + 1] <= t) k++;
  const span = m.times[k + 1] - m.times[k];
  const u = span > 0 ? Math.max(0, Math.min(1, (t - m.times[k]) / span)) : 0;
  const of = (lines: readonly (readonly Float64Array[])[]): Float64Array[] => lines.map((f) => mix(f[k], f[k + 1], u));
  return { strands: of(m.strands), loops: of(m.loops), outline: of(m.outline), fade: m.fade[k] + (m.fade[k + 1] - m.fade[k]) * u };
}

const sidesOf = (c: MorphCluster, xy: Float64Array): Float64Array[] =>
  c.sides.map((side) => Float64Array.from(side.flatMap((v) => [xy[2 * v], xy[2 * v + 1]])));

const closed = (xy: Float64Array): Float64Array => {
  const out = Float64Array.from(xy), n = out.length;
  out[n - 2] = out[0]; out[n - 1] = out[1];
  return out;
};

/** The morph as the page draws it: one straight piece, circuits carried by the mesh and fading as 1 − t. */
export function pageMotion(c: MorphCluster): Motion {
  return {
    name: 'page',
    times: [0, 1],
    strands: c.strands.map((s) => [s.from, s.to]),
    loops: c.loops.map((l) => [closed(l.from), closed(l.to)]),
    outline: sidesOf(c, c.from).map((from, J) => [from, sidesOf(c, c.to)[J]]),
    fade: [1, 0],
  };
}

/** `buildIsotopy` as a motion: the mesh carries the lines over the first half, then the strands move inside the hexagon. */
export function meshThenWeights(c: MorphCluster): Motion {
  const iso = buildIsotopy(c);
  const knots = iso.at.length;
  const from = sidesOf(c, c.from), to = sidesOf(c, c.to);
  return {
    name: 'mesh, then mixed weights',
    times: iso.at.map((s, k) => (k === 0 ? 0 : 0.5 + s / 2)),
    strands: iso.strands,
    loops: iso.loops.map((l) => [l.from, ...Array.from({ length: knots - 1 }, () => l.mesh)]),
    outline: from.map((f, J) => [f, ...Array.from({ length: knots - 1 }, () => to[J])]),
    fade: [1, ...Array.from({ length: knots - 1 }, () => 0)],
  };
}

export interface Verdict {
  /** Straight pieces: knots less one. */
  readonly pieces: number;
  /**
   * The first touch: in which piece, and how far through it. Null when no
   * point of a line is ever on another line, on its own line elsewhere or
   * on the outline, at any t. Circuits count in a piece while they are
   * visible at its start.
   */
  readonly contact: { readonly piece: number; readonly u: number; readonly t: number } | null;
}

/** The exact test (`firstContact`) on every piece of a motion. */
export function certify(m: Motion): Verdict {
  const pieces = m.times.length - 1;
  for (let k = 0; k < pieces; k++) {
    const lines: Moving[] = [];
    for (const f of m.strands) lines.push({ from: f[k], to: f[k + 1] });
    if (m.fade[k] > 0) for (const f of m.loops) lines.push({ from: f[k], to: f[k + 1] });
    for (const f of m.outline) lines.push({ from: f[k], to: f[k + 1] });
    const hit = firstContact(lines);
    if (hit) return { pieces, contact: { piece: k, u: hit.t, t: m.times[k] + (m.times[k + 1] - m.times[k]) * hit.t } };
  }
  return { pieces, contact: null };
}
