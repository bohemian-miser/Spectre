/**
 * What the tests compare the module against: a metatile worked out from a
 * placement with plain trigonometry, and borders from `period.run`.
 */
import type { HexType } from '../../../core';
import { run, type State } from '../../period/period';
import type { Motion } from '../lattice';

export const RULE = [0, 2, 3, 4, 6, 8];
export const COMBOS = ['110000001', '140000001', '020000000'];

const statesOf = new Map<string, readonly State[]>();
export function states(rule: readonly number[], combo: string, top: number): readonly State[] {
  const key = `${rule.join('')}.${combo}.${top}`;
  let s = statesOf.get(key);
  if (!s) statesOf.set(key, (s = run([...rule], [...combo].map(Number), top).states));
  return s;
}

export type XY = [number, number];
const R3 = Math.sqrt(3);
export const centreOf = (at: Motion): XY => [at.a + at.b / 2, (at.b * R3) / 2];

/** Vertex j of a placed hexagon: the start of its edge j. */
export function vertex(at: Motion, hand: number, j: number): XY {
  const [cx, cy] = centreOf(at);
  const k = at.r + hand * j + (hand < 0 ? 1 : 0);
  return [cx + Math.cos((k * Math.PI) / 3), cy + Math.sin((k * Math.PI) / 3)];
}

/** Crossing i of n on edge j: (i + 1)/(n + 1) of the way from vertex j to vertex j + 1. */
export function crossing(at: Motion, hand: number, j: number, i: number, n: number): XY {
  const a = vertex(at, hand, j), b = vertex(at, hand, j + 1), u = (i + 1) / (n + 1);
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
}

export function normal(at: Motion, hand: number, j: number): XY {
  const a = vertex(at, hand, j), b = vertex(at, hand, j + 1), c = centreOf(at);
  const x = c[0] - (a[0] + b[0]) / 2, y = c[1] - (a[1] + b[1]) / 2, len = Math.hypot(x, y);
  return [x / len, y / len];
}

const SHARE = [2 / 3, ((2 / 3) * Math.tan(Math.PI / 6)) / Math.sin(Math.PI / 3), ((2 / 3) * Math.tan(Math.PI / 12)) / Math.sin(Math.PI / 6), 1 / 3];

export interface End { j: number; i: number }
export function endOf(state: State, type: HexType, pos: number): End {
  let j = 0, p = pos;
  while (p >= state[type].perEdge[j]) { p -= state[type].perEdge[j]; j++; }
  return { j, i: p };
}

/** The point at parameter s of the line from border position p to q of a placed metatile. */
export function linePointOf(state: State, type: HexType, at: Motion, hand: number, p: number, q: number, s: number): XY {
  const a = endOf(state, type, p), b = endOf(state, type, q);
  const P = crossing(at, hand, a.j, a.i, state[type].perEdge[a.j]), Q = crossing(at, hand, b.j, b.i, state[type].perEdge[b.j]);
  const na = normal(at, hand, a.j), nb = normal(at, hand, b.j);
  const apart = Math.min(Math.abs(a.j - b.j), 6 - Math.abs(a.j - b.j));
  const d = Math.hypot(Q[0] - P[0], Q[1] - P[1]) * SHARE[apart];
  const C1: XY = [P[0] + na[0] * d, P[1] + na[1] * d], C2: XY = [Q[0] + nb[0] * d, Q[1] + nb[1] * d];
  const r = 1 - s;
  return [0, 1].map((k) => r * r * r * P[k] + 3 * r * r * s * C1[k] + 3 * r * s * s * C2[k] + s * s * s * Q[k]) as XY;
}

export const signedArea = (xy: ArrayLike<number>): number => {
  let a = 0;
  const n = xy.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) a += xy[2 * j] * xy[2 * i + 1] - xy[2 * i] * xy[2 * j + 1];
  return a / 2;
};
