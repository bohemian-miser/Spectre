/**
 * Whether two cached clusters are the same thing: the same lines joining
 * the same crossings in the same order, and every point in the same place
 * once each is scaled to a hexagon of side 1. Nothing here knows the rule,
 * the level or the type; it reads the cached data only.
 */
import type { MorphCluster, MorphLine } from '../cluster';

export interface Fingerprint {
  /** Pairings and order: which crossings each line joins, the child lines it runs through, the border's make-up. */
  readonly structure: string;
  /** Every position, t = 0 then t = 1, sizes normalised. */
  readonly points: Float64Array;
}

const side = (xy: Float64Array, a: number, b: number): number => Math.hypot(xy[2 * a] - xy[2 * b], xy[2 * a + 1] - xy[2 * b + 1]);

export function fingerprint(c: MorphCluster): Fingerprint {
  const lines = (ls: readonly MorphLine[]): unknown => ls.map((l) => [l.ends, l.pieces.map((p) => [p.slot, p.type, p.p, p.q]), l.from.length]);
  const structure = JSON.stringify([c.hand, lines(c.strands), lines(c.loops), c.sides, c.crossings, [...c.inner], c.cells.map((x) => [x.slot, x.type])]);
  // a child's side at t = 0, the supertile's own side at t = 1
  const s0 = side(c.from, c.cells[0].corners[0], c.cells[0].corners[1]);
  const s1 = side(c.to, c.corners[0], c.corners[1]);
  const parts: [Float64Array, number][] = [[c.from, s0], [c.to, s1]];
  for (const l of [...c.strands, ...c.loops]) parts.push([l.from, s0], [l.to, s1]);
  const points = new Float64Array(parts.reduce((n, [a]) => n + a.length, 0));
  let at = 0;
  for (const [a, s] of parts) { for (let i = 0; i < a.length; i++) points[at + i] = a[i] / s; at += a.length; }
  return { structure, points };
}

export function same(a: Fingerprint, b: Fingerprint, tolerance = 1e-9): boolean {
  if (a.structure !== b.structure || a.points.length !== b.points.length) return false;
  for (let i = 0; i < a.points.length; i++) if (Math.abs(a.points[i] - b.points[i]) > tolerance) return false;
  return true;
}

/** For each item, the index of the first item it is the same as (its own index if none before it is). */
export function groupSame(items: readonly Fingerprint[], tolerance = 1e-9): number[] {
  const first: number[] = [];
  items.forEach((x, i) => {
    let g = i;
    for (let j = 0; j < i; j++) if (first[j] === j && same(items[j], x, tolerance)) { g = j; break; }
    first.push(g);
  });
  return first;
}
