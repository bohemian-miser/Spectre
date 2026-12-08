/**
 * What the vertex shader works out, on the CPU, from the same packed floats:
 * each end of a segment is its t = 0 point under the instance's first map
 * and its t = 1 point under the second, mixed by t.
 */
import { VERTEX_FLOATS, type Instance, type PackedMesh, type Range } from './engine';

export type Kind = 'inner' | 'loop' | 'outline' | 'strand' | 'turn';
export const KINDS: readonly Kind[] = ['inner', 'loop', 'outline', 'strand', 'turn'];

export const rangeOf = (m: PackedMesh, kind: Kind): Range =>
  kind === 'inner' ? m.inner : kind === 'loop' ? m.loops : kind === 'outline' ? m.outline : kind === 'turn' ? m.turns : m.strands;

export interface SegmentSample {
  readonly cluster: string;
  readonly kind: Kind;
  /** Segment within the mesh, and which line of the mesh it is on (−1 for edges). */
  readonly segment: number;
  readonly line: number;
  /** Which child line of its strand or circuit the segment is on. */
  readonly piece: number;
  /** Both ends at t = 0, at t = 1 and at the camera's t: ax, ay, bx, by. */
  readonly from: [number, number, number, number];
  readonly to: [number, number, number, number];
  readonly at: [number, number, number, number];
  readonly opacity: number;
  /** For a strand or circuit: whether it is drawn as open. */
  readonly open: boolean;
  /** For a strand or circuit that is not open: its colour, r, g, b. */
  readonly colour: [number, number, number] | null;
  /** For a strand: whether it is not worked out yet (drawn dotted). */
  readonly unknown: boolean;
}

const f = Math.fround;
const same = (x: number): number => x;

/**
 * One segment as the vertex shader places it. `exact` leaves the instance's
 * two maps as the doubles they were worked out as, instead of the 32-bit
 * floats the GPU is given: for comparing geometry, not what is drawn.
 */
export function sampleSegment(mesh: PackedMesh, inst: Instance, kind: Kind, segment: number, t: number, exact = false): SegmentSample {
  const o = segment * 4 * VERTEX_FLOATS, v = mesh.verts;
  const from: [number, number, number, number] = [0, 0, 0, 0], to: [number, number, number, number] = [0, 0, 0, 0], at: [number, number, number, number] = [0, 0, 0, 0];
  const [fr, fi, fx, fy] = inst.from.map(exact ? same : f), [tr, ti, tx, ty] = inst.to.map(exact ? same : f);
  for (let e = 0; e < 2; e++) {
    const x0 = v[o + 2 * e], y0 = v[o + 2 * e + 1], x1 = v[o + 4 + 2 * e], y1 = v[o + 5 + 2 * e];
    from[2 * e] = fr * x0 - fi * y0 + fx; from[2 * e + 1] = fi * x0 + fr * y0 + fy;
    to[2 * e] = tr * x1 - ti * y1 + tx; to[2 * e + 1] = ti * x1 + tr * y1 + ty;
    at[2 * e] = from[2 * e] * (1 - t) + to[2 * e] * t;
    at[2 * e + 1] = from[2 * e + 1] * (1 - t) + to[2 * e + 1] * t;
  }
  const line = v[o + 10];
  const fades = kind === 'inner' || kind === 'loop';
  const open = line >= 0 && inst.colours[4 * line + 3] === 0;
  const unknown = line >= 0 && inst.colours[4 * line + 3] !== 0 && inst.colours[4 * line + 3] !== 255;
  const colour: [number, number, number] | null = line >= 0 && !open && !unknown ? [inst.colours[4 * line], inst.colours[4 * line + 1], inst.colours[4 * line + 2]] : null;
  return { cluster: inst.key, kind, segment, line, piece: mesh.piece[segment], from, to, at, opacity: fades ? 1 - t : 1, open, colour, unknown };
}
