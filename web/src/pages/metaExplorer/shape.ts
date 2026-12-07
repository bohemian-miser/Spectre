/**
 * The shape of a supertile as a cluster of hexagons, from the substitution
 * tables alone: where each child sits when the children are drawn as
 * hexagons of one size, and how the hexagon that stands for the whole
 * supertile is laid over that cluster.
 *
 * The cluster's own frame has the child in slot 1 (a Delta in every type)
 * at the origin, unturned. `hand` is the children's hand; the supertile's
 * own hexagon has the opposite one, because a child edge meets its parent's
 * border reversed.
 */
import { childType, edgeParts, gluedPairs, type HexType } from '../../core';
import { IDENTITY, acrossEdge, edgeEnds, fx, fy, sameMotion, type Motion } from './lattice';

/** Hexagon side at level L + 1 over hexagon side at level L, as drawn in the level-L frame: √(4 + √15), so that areas agree on average. */
export const SCALE = Math.sqrt(4 + Math.sqrt(15));
/**
 * The inflation as a complex number: where the level-(L + 1) lattice sits
 * over the level-L one when the children have hand +1. With hand −1 it is
 * the conjugate. Its modulus is `SCALE` and its angle about −5.905°.
 */
export const INFLATION = { re: 3 / 2 + Math.sqrt(15) / 3, im: -Math.sqrt(3) / 6 };

/** z ↦ (re + i·im)·z + (cx + i·cy). */
export interface Sim { readonly re: number; readonly im: number; readonly cx: number; readonly cy: number }
export function simApply(s: Sim, xy: Float64Array | number[], at: number): void {
  const x = xy[at], y = xy[at + 1];
  xy[at] = s.re * x - s.im * y + s.cx;
  xy[at + 1] = s.im * x + s.re * y + s.cy;
}
export function simInverse(s: Sim): Sim {
  const d = s.re * s.re + s.im * s.im;
  const re = s.re / d, im = -s.im / d;
  return { re, im, cx: -(re * s.cx - im * s.cy), cy: -(im * s.cx + re * s.cy) };
}

export interface Shape {
  readonly type: HexType;
  readonly hand: number;
  /** By slot: the child's placement in the cluster's frame; null for an empty slot. */
  readonly child: readonly (Motion | null)[];
  /** The mean of the children's centres. */
  readonly mx: number;
  readonly my: number;
  /** The supertile's hexagon, unturned at the origin of its own frame, lands on the cluster under z ↦ inflation·e^(i·60°·turn)·z + (mx, my). */
  readonly turn: number;
}

const cache = new Map<string, Shape>();

export function clusterShape(type: HexType, hand: number): Shape {
  const key = `${type}${hand}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const child: (Motion | null)[] = new Array(8).fill(null);
  child[1] = IDENTITY;
  const pairs = gluedPairs(type);
  for (let changed = true; changed;) {
    changed = false;
    for (const [x, y] of pairs) for (const [a, b] of [[x, y], [y, x]]) {
      const m = child[a.s];
      if (!m) continue;
      const n = acrossEdge(m, hand, a.e, b.e);
      const had = child[b.s];
      if (!had) { child[b.s] = n; changed = true; } else if (!sameMotion(had, n)) throw new Error(`${type}: the glued edges do not close up on the hexagon lattice`);
    }
  }
  let mx = 0, my = 0, count = 0;
  for (let s = 0; s < 8; s++) {
    if (!childType(type, s)) continue;
    const m = child[s];
    if (!m) throw new Error(`${type}: child ${s} is not glued to the rest`);
    mx += fx(m); my += fy(m); count++;
  }
  mx /= count; my /= count;
  // the turn that puts the hexagon's corners nearest the cluster's
  let turn = 0, best = Infinity;
  for (let k = 0; k < 6; k++) {
    const ang = (k * Math.PI) / 3;
    const re = INFLATION.re * Math.cos(ang) - hand * INFLATION.im * Math.sin(ang);
    const im = INFLATION.re * Math.sin(ang) + hand * INFLATION.im * Math.cos(ang);
    let cost = 0;
    for (let j = 0; j < 6; j++) {
      const c = edgeEnds(IDENTITY, -hand, j).start;
      const part = edgeParts(type, j)[0];
      const real = edgeEnds(child[part.s]!, hand, part.e).end;
      const x = re * fx(c) - im * fy(c) + mx, y = im * fx(c) + re * fy(c) + my;
      cost += (x - fx(real)) ** 2 + (y - fy(real)) ** 2;
    }
    if (cost < best) { best = cost; turn = k; }
  }
  const shape: Shape = { type, hand, child, mx, my, turn };
  cache.set(key, shape);
  return shape;
}

/** The hand of every supertile at a level: tiles are +1 and each level up flips. */
export const handAt = (level: number): number => (level % 2 === 0 ? 1 : -1);
