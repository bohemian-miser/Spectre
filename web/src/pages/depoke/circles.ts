/**
 * A corner arc tapped on the Meta (depoke) page, and the circle it makes
 * round a vertex with the arcs of the other two metatiles there
 * (`lib/hierarchy/corners.ts`, `inspectCorner`).
 *
 * The circle is read off the metatiles the grid shows: for every vertex
 * configuration the tapped corner takes part in, whether the three arcs at
 * the same depths close. What becomes of it is read off the level's
 * remaining steps: taken off by a corner step, or joined or taken off by
 * depoking, or still there when the level is stable. Its tiles are the
 * three arcs' line counts (`tileCount.ts`) at the step shown.
 */
import { HEX_TYPES, type HexType } from '../../core';
import { cornerClasses, inspectCorner, type VertexConfig } from '../../lib/hierarchy/corners';
import { depokedState, type ReduceOptions, type WholeStep } from '../../lib/hierarchy/depoke';
import { chordTiles, depokedTiles, tilesComposed, tilesThrough, type Arith, type LineTiles } from '../../lib/hierarchy/tileCount';
import type { State } from '../period/period';
import { offsetsOf, stateAt, stepCount, type LevelRun } from './model';

/** One arc of a circle: the type and corner it is at, and its crossings on edge `corner` and edge `corner + 1`. */
export interface CircleArc { readonly type: HexType; readonly corner: number; readonly p: number; readonly q: number }

/** A vertex configuration the tapped corner takes part in, and the circle there, if the three arcs close. */
export interface CircleAt {
  readonly config: VertexConfig;
  readonly arcs: readonly CircleArc[] | null;
}

/** What happens to the tapped arc in the level's steps after the one shown, by local step. */
export type ArcFate =
  | { readonly kind: 'corner'; readonly step: number }
  | { readonly kind: 'poke'; readonly step: number }
  | { readonly kind: 'joined'; readonly step: number }
  | { readonly kind: 'stays' };

export interface TappedArc {
  readonly level: number;
  readonly arc: CircleArc;
  /** Index into `cornerClasses()`. */
  readonly cls: number;
  /** Every configuration the corner takes part in, the ones it closes in first. */
  readonly at: readonly CircleAt[];
  readonly fate: ArcFate;
}

const sideOf = (o: readonly number[], p: number): number => { let j = 0; while (p >= o[j + 1]) j++; return j; };

/** The arc through border position `pos` of type T, or null if that line does not cut a corner off. */
export function arcThrough(state: State, T: HexType, pos: number): CircleArc | null {
  const b = state[T], o = offsetsOf(b.perEdge), x = pos, y = b.mate[pos];
  if (y < 0 || y === undefined) return null;
  const jx = sideOf(o, x), jy = sideOf(o, y);
  if ((jx + 1) % 6 === jy) return { type: T, corner: jx, p: x, q: y };
  if ((jy + 1) % 6 === jx) return { type: T, corner: jy, p: y, q: x };
  return null;
}

/** Where the arc goes from local step `k` of a level on. */
export function fateOf(r: LevelRun, k: number, arc: CircleArc): ArcFate {
  let { p, q } = arc;
  for (let j = k; j < stepCount(r); j++) {
    const it = r.steps[arc.type][j];
    if (it.corners?.some((c) => c.at[0] === p || c.at[1] === p || c.at[0] === q || c.at[1] === q)) return { kind: 'corner', step: j };
    if (it.into[p] < 0) return { kind: 'poke', step: j };
    let np = -1, nq = -1;
    for (let x = 0; x < it.from.length; x++) { if (it.from[x] === p) np = x; else if (it.from[x] === q) nq = x; }
    if (np < 0 || nq < 0 || it.state.mate[np] !== nq) return { kind: 'joined', step: j };
    p = np; q = nq;
  }
  return { kind: 'stays' };
}

/** The arc at `pos` of T in a level after `k` of its steps, with its circles; null if that line is not a corner arc. */
export function tapArc(r: LevelRun, level: number, k: number, T: HexType, pos: number): TappedArc | null {
  const state = Object.fromEntries(HEX_TYPES.map((U) => [U, stateAt(r, k, U)])) as unknown as State;
  const arc = arcThrough(state, T, pos);
  if (!arc) return null;
  const cls = cornerClasses().findIndex((c) => c.corners.some((x) => x.type === T && x.corner === arc.corner));
  const at: CircleAt[] = [];
  for (const v of inspectCorner(state, T, arc.corner).views) {
    const mine = v.arcs[v.me].findIndex((a) => a.p === arc.p);
    const circle = mine < 0 ? undefined : v.circles.find((c) => c[v.me] === mine);
    at.push({
      config: v.config,
      arcs: circle ? v.config.map((y, i) => { const a = v.arcs[i][circle[i]]; return { type: y.type, corner: y.corner, p: a.p, q: a.q }; }) : null,
    });
  }
  at.sort((a, b) => Number(!!b.arcs) - Number(!!a.arcs));
  return { level, arc, cls, at, fate: fateOf(r, k, arc) };
}

/** Counts that are null where a line takes in a turn whose count depends on the supertile across. */
const PARTIAL: Arith<bigint | null> = {
  zero: 0n,
  add: (a, b) => (a === null || b === null ? null : a + b),
  same: (_, xs) => (xs.some((x) => x === null || x !== xs[0]) ? null : xs[0]),
};

const counted = new WeakMap<LevelRun, Map<number, LineTiles<bigint | null>>>();

/** The line counts of a level after `k` of its steps, by type and border position. */
function lineTilesAt(rule: readonly number[], combo: string, opts: ReduceOptions, level: number, r: LevelRun, k: number): LineTiles<bigint | null> {
  let m = counted.get(r);
  if (!m) counted.set(r, (m = new Map()));
  let t = m.get(k);
  if (t) return t;
  let start: LineTiles<bigint | null>;
  if (r.from === 'raw') start = chordTiles(r.raw as unknown as State);
  else {
    try {
      start = tilesComposed(depokedState(rule, combo, level - 1, opts), depokedTiles(rule, combo, level - 1, opts)).tiles;
    } catch {
      start = Object.fromEntries(HEX_TYPES.map((T) => [T, new Array(r.raw[T].mate.length).fill(null)])) as unknown as LineTiles<bigint | null>;
    }
  }
  const steps: WholeStep[] = [];
  for (let j = 0; j < k; j++) steps.push({ types: Object.fromEntries(HEX_TYPES.map((T) => [T, r.steps[T][j]])) as unknown as WholeStep['types'], state: Object.fromEntries(HEX_TYPES.map((T) => [T, stateAt(r, j + 1, T)])) as unknown as State, orbits: 0 });
  t = tilesThrough(r.raw as unknown as State, start, steps, PARTIAL).tiles;
  m.set(k, t);
  return t;
}

/** Tiles of a circle: its three arcs' counts after `k` of the level's steps; null where a count depends on what lies across. */
export function circleTiles(rule: readonly number[], combo: string, opts: ReduceOptions, level: number, r: LevelRun, k: number, arcs: readonly CircleArc[]): bigint | null {
  const t = lineTilesAt(rule, combo, opts, level, r, Math.min(k, stepCount(r)));
  return arcs.reduce<bigint | null>((a, x) => PARTIAL.add(a, t[x.type][x.p] ?? null), 0n);
}
