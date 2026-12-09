/**
 * What the Meta (depoke) page draws, from the steps of
 * `lib/hierarchy/depoke.ts`.
 *
 * A level's steps start from its full metatiles (`raw`); step k takes off
 * the pairs listed in `steps[T][k].removed` (positions of the metatile
 * before it) and leaves `steps[T][k].state`.
 *
 * A step is drawn as a morph (`tween`). Each line after it is a run of
 * lines before it, joined at the pairs taken off: each line of the run goes
 * to its share of the joined line, so the two ends at a pair slide off the
 * side and meet inside. A line between the two crossings of a pair (a turn)
 * shrinks onto the side, where the pair was. The crossings left move to
 * their new places along the side. A run that closes on itself shrinks to a
 * point. In a corner step (`corners.ts`) the removed arc shrinks into its
 * corner's vertex.
 */
import { HEX_TYPES, type HexType } from '../../core';
import type { GridTile } from '../../components/hierarchy/LevelGrid';
import type { CornerRemoval } from '../../lib/hierarchy/corners';
import type { DepokeIteration, DepokePair } from '../../lib/hierarchy/depoke';
import { sideLine, sidePoint } from '../../lib/hierarchy/metatileDrawing';
import { linePoint, type LineShape } from '../metaExplorer/curves';
import { likeness, type MetaPrint } from '../metaExplorer/view/metaSame';
import type { Border } from '../period/period';

/** Points along each line drawn. */
export const POINTS = 9;

/**
 * One level: the metatiles the steps start from and every type's steps.
 * Low levels start from the full metatiles (`from: 'raw'`); above them the
 * level is built from the depoked level below (`from: 'below'`, the
 * library's `depokedBuild`): its metatiles composed, then the steps left.
 */
export interface LevelRun {
  readonly from: 'raw' | 'below';
  readonly raw: Readonly<Record<HexType, Border>>;
  readonly steps: Readonly<Record<HexType, readonly DepokeIteration[]>>;
}

export const offsetsOf = (perEdge: readonly number[]): number[] => {
  const o = [0];
  for (const m of perEdge) o.push(o[o.length - 1] + m);
  return o;
};

/** Steps the level takes to be stable. */
export const stepCount = (r: LevelRun): number => r.steps[HEX_TYPES[0]].length;

/** A type's metatile after `k` steps, or the stable one if it takes fewer. */
export function stateAt(r: LevelRun, k: number, T: HexType): Border {
  const s = r.steps[T];
  return k <= 0 || s.length === 0 ? r.raw[T] : s[Math.min(k, s.length) - 1].state;
}

/** The pairs step k takes off a type (positions of `stateAt(r, k, T)`). */
export const pairsAt = (r: LevelRun, k: number, T: HexType): readonly DepokePair[] => (k < 0 ? [] : r.steps[T][k]?.removed ?? []);

/**
 * The corner arcs step k takes off a type (positions of `stateAt(r, k, T)`).
 * Pages take circles only: every removal is an arc.
 */
export function cornersAt(r: LevelRun, k: number, T: HexType): readonly CornerRemoval[] {
  const out = (k < 0 ? undefined : r.steps[T][k]?.corners) ?? [];
  for (const c of out) if (c.kind !== 'arc' || c.cases.some((x) => !x.circle)) throw new Error(`${T} corner ${c.corner}: not a circle`);
  return out;
}

/** Whether step k of a level is a corner step. */
export const isCornerAt = (r: LevelRun, k: number): boolean => r.steps[HEX_TYPES[0]][k]?.corners !== undefined;

/**
 * The page's iterations over every level together. A level's steps are runs
 * of poke steps and corner steps in turn, pokes first (`reduceWith`). Phase
 * i of the page is the i-th run of every level, as long as the longest: all
 * levels take their pokes off, then their corner circles, then pokes again
 * if a corner step made any.
 */
export interface Schedule { readonly phases: readonly { readonly kind: 'poke' | 'corner'; readonly length: number }[]; readonly total: number }

const runLengths = new WeakMap<LevelRun, number[]>();

/** A level's runs of poke steps and corner steps, pokes first (the first run may be empty). */
function runsOf(r: LevelRun): number[] {
  let out = runLengths.get(r);
  if (out) return out;
  out = [0];
  let corner = false;
  for (let k = 0; k < stepCount(r); k++) {
    if (isCornerAt(r, k) !== corner) { out.push(0); corner = !corner; }
    out[out.length - 1]++;
  }
  runLengths.set(r, out);
  return out;
}

export function scheduleOf(runs: Iterable<LevelRun>): Schedule {
  const lengths: number[] = [];
  for (const r of runs) runsOf(r).forEach((n, i) => { lengths[i] = Math.max(lengths[i] ?? 0, n); });
  while (lengths.length && lengths[lengths.length - 1] === 0) lengths.pop();
  return { phases: lengths.map((length, i) => ({ kind: i % 2 ? 'corner' : 'poke', length })), total: lengths.reduce((a, b) => a + b, 0) };
}

/** Steps a level has taken after k of the page's iterations. */
export function localStep(s: Schedule, r: LevelRun, k: number): number {
  const own = runsOf(r);
  let base = 0, done = 0;
  for (let i = 0; i < s.phases.length; i++) {
    const len = s.phases[i].length, mine = own[i] ?? 0;
    if (k <= base + len) return done + Math.min(k - base, mine);
    base += len;
    done += mine;
  }
  return done;
}

/** The level's step taken by iteration k of the page (from k to k + 1), or null if the level waits then. */
export function stepTaken(s: Schedule, r: LevelRun, k: number): number | null {
  const a = localStep(s, r, k);
  return localStep(s, r, k + 1) > a ? a : null;
}

/** The kind of iteration k of the page, or null when there is none. */
export function phaseAt(s: Schedule, k: number): 'poke' | 'corner' | null {
  let base = 0;
  for (const p of s.phases) { if (k < base + p.length) return p.kind; base += p.length; }
  return null;
}

/** The page's iteration in which a level takes its step j. */
export function iterationOf(s: Schedule, r: LevelRun, j: number): number {
  for (let k = 0; k < s.total; k++) if (stepTaken(s, r, k) === j) return k;
  return s.total;
}

/** What step k takes off a type, pairs or corner arcs: the lines through them. */
export const markedAt = (r: LevelRun, k: number, T: HexType): readonly { readonly lines: readonly [number, number] }[] => [...pairsAt(r, k, T), ...cornersAt(r, k, T)];

/** A metatile as the grid draws it, with each line's lower border position. */
export interface Drawn extends GridTile { readonly lows: readonly number[] }

const drawn = new WeakMap<Border, Drawn>();

export function drawnOf(b: Border): Drawn {
  let d = drawn.get(b);
  if (d) return d;
  const o = offsetsOf(b.perEdge), lines: number[] = [], lows: number[] = [];
  const at = (p: number): [number, number] => { let j = 0; while (p >= o[j + 1]) j++; return [j, p - o[j]]; };
  for (let p = 0; p < b.mate.length; p++) {
    const q = b.mate[p];
    if (q > p) { lines.push(...at(p), ...at(q)); lows.push(p); }
  }
  drawn.set(b, (d = { perEdge: b.perEdge, lines, lows }));
  return d;
}

/** Side and share along it of border position p. */
function place(b: Border, p: number): [number, number] {
  const o = offsetsOf(b.perEdge);
  let j = 0;
  while (p >= o[j + 1]) j++;
  return [j, (p - o[j] + 1) / (b.perEdge[j] + 1)];
}

export function crossingPoint(b: Border, p: number): [number, number] {
  const [j, u] = place(b, p);
  return sidePoint(j, u);
}

function lineOf(b: Border, p: number): LineShape {
  const [ja, ua] = place(b, p), [jb, ub] = place(b, b.mate[p]);
  return sideLine(ja, ua, jb, ub);
}

/** Where a point of the neighbour's own drawing lies when its side jj is glued onto side j: turned, then half a turn about the side's middle. */
export function across(j: number, jj: number): (x: number, y: number) => [number, number] {
  const a = ((j - jj) * Math.PI) / 3, c = Math.cos(a), s = Math.sin(a);
  const p = sidePoint(j, 0), q = sidePoint(j, 1), mx = p[0] + q[0], my = p[1] + q[1];
  return (x, y) => [mx - (c * x - s * y), my - (s * x + c * y)];
}

/** Corner c of the hexagon: where side c ends and side c + 1 starts. */
export const cornerPoint = (c: number): [number, number] => sidePoint(c, 1);

/** The line through border position p, as path data. */
export function linePath(b: Border, p: number): string {
  const xy: number[] = [];
  sample(lineOf(b, p), 0, 1, xy);
  return pathOf([xy]);
}

/** Points of a curve from parameter s0 to s1, x and y each. */
function sample(l: LineShape, s0: number, s1: number, out: number[]): void {
  const pt = [0, 0];
  for (let k = 0; k < POINTS; k++) { linePoint(l, s0 + ((s1 - s0) * k) / (POINTS - 1), pt, 0); out.push(pt[0], pt[1]); }
}

export interface Tween {
  /** Per line of the metatile before the step: its points then, and where they go. */
  readonly from: readonly number[][];
  readonly to: readonly number[][];
  /** Per line: whether the step changes it (joined, or taken off). */
  readonly moved: readonly boolean[];
  /** Per line: its lower border position in the metatile before the step. */
  readonly lows: readonly number[];
}

/** One step of one type, from the metatile `before` to `it.state`. */
export function tween(before: Border, it: DepokeIteration): Tween {
  const after = it.state, o = offsetsOf(before.perEdge);
  const partner = new Map<number, number>();
  for (const r of it.removed) { const p = o[r.edge] + r.i; partner.set(p, p + 1); partner.set(p + 1, p); }
  // a corner arc: both its crossings, and the corner it shrinks into
  const vertex = new Map<number, [number, number]>();
  for (const r of it.corners ?? []) {
    partner.set(r.at[0], r.at[1]); partner.set(r.at[1], r.at[0]);
    vertex.set(r.at[0], cornerPoint(r.corner)); vertex.set(r.at[1], cornerPoint(r.corner));
  }
  // where a crossing taken off goes: the middle of its gap among the crossings left
  const gone = (p: number): [number, number] => {
    const [j] = place(before, p);
    let left = 0;
    for (let x = o[j]; x < p; x++) if (!partner.has(x)) left++;
    return sidePoint(j, (left + 0.5) / (after.perEdge[j] + 1));
  };
  const seen = new Set<number>();
  const from: number[][] = [], to: number[][] = [], moved: boolean[] = [], lows: number[] = [];
  for (let d = 0; d < after.mate.length; d++) {
    const e = after.mate[d];
    if (!(e > d)) continue;
    const start = it.from[d], end = it.from[e];
    const run: [number, number][] = [];
    for (let cur = start, guard = 0; guard <= before.mate.length; guard++) {
      const x = before.mate[cur];
      run.push([cur, x]);
      if (x === end) break;
      cur = partner.get(x)!;
    }
    const big = lineOf(after, d);
    run.forEach(([x, y], k) => {
      seen.add(Math.min(x, y));
      const [ja, ua] = place(before, x), [jb, ub] = place(before, y);
      const f: number[] = [], t: number[] = [];
      sample(sideLine(ja, ua, jb, ub), 0, 1, f);
      sample(big, k / run.length, (k + 1) / run.length, t);
      from.push(f); to.push(t); moved.push(run.length > 1); lows.push(Math.min(x, y));
    });
  }
  for (let p = 0; p < before.mate.length; p++) {
    const q = before.mate[p];
    if (!(q > p) || seen.has(p)) continue;
    const f: number[] = [];
    sample(lineOf(before, p), 0, 1, f);
    let t: number[];
    const corner = vertex.get(p);
    if (corner) {
      // a corner arc: into the corner's vertex
      t = f.map((_, i) => corner[i % 2]);
    } else if (it.into[p] === -1) {
      // a turn taken off: onto the side, where its pair was
      const a = gone(p), b = gone(q);
      t = f.map((_, i) => { const k = Math.floor(i / 2) / (POINTS - 1); return i % 2 ? a[1] + (b[1] - a[1]) * k : a[0] + (b[0] - a[0]) * k; });
    } else {
      // on a circuit the step closes: to a point
      let cx = 0, cy = 0;
      for (let i = 0; i < f.length; i += 2) { cx += f[i]; cy += f[i + 1]; }
      t = f.map((_, i) => (i % 2 ? cy : cx) / POINTS);
    }
    from.push(f); to.push(t); moved.push(true); lows.push(p);
  }
  return { from, to, moved, lows };
}

/** SVG path data of points (y up), each list one polyline. */
export function pathOf(lists: readonly (readonly number[])[]): string {
  let s = '';
  for (const xy of lists) for (let i = 0; i < xy.length; i += 2) s += `${i ? 'L' : 'M'}${xy[i].toFixed(3)} ${(-xy[i + 1]).toFixed(3)}`;
  return s;
}

/** The tween at time s, 0 to 1: the lines the step changes and the rest, as path data. */
export function tweenPaths(tw: Tween, s: number): { rest: string; moved: string } {
  const e = s * s * (3 - 2 * s);
  const rest: number[][] = [], moved: number[][] = [];
  tw.from.forEach((f, i) => {
    const t = tw.to[i];
    (tw.moved[i] ? moved : rest).push(f.map((v, k) => v + (t[k] - v) * e));
  });
  return { rest: pathOf(rest), moved: pathOf(moved) };
}

/** Crossings of a level after k steps, every type together. */
export function crossingsAt(r: LevelRun, k: number): number {
  let n = 0;
  for (const T of HEX_TYPES) n += stateAt(r, k, T).mate.length;
  return n;
}

/** The lines through the pairs, by line index of `drawnOf`. */
export function linesThrough(b: Border, pairs: readonly { readonly lines: readonly [number, number] }[]): Set<number> {
  const d = drawnOf(b), index = new Map(d.lows.map((low, i) => [low, i])), out = new Set<number>();
  for (const r of pairs) for (const low of r.lines) { const i = index.get(low); if (i !== undefined) out.add(i); }
  return out;
}

type Column = Readonly<Record<HexType, GridTile>>;

/** For each cell (by `type|level`) that has company, the first cell with its pairing, lowest level first. */
export function sameGroups(columns: ReadonlyMap<number, Column>): Map<string, string> {
  const keys: string[] = [], prints: MetaPrint[] = [];
  for (const l of [...columns.keys()].sort((x, y) => x - y)) for (const T of HEX_TYPES) {
    const t = columns.get(l)![T];
    keys.push(`${T}|${l}`);
    prints.push({ perEdge: t.perEdge, pairs: t.lines });
  }
  const like = likeness(prints);
  const size = new Map<number, number>();
  like.forEach((x) => size.set(x.sameAs, (size.get(x.sameAs) ?? 0) + 1));
  const out = new Map<string, string>();
  like.forEach((x, i) => { if ((size.get(x.sameAs) ?? 1) > 1) out.set(keys[i], keys[x.sameAs]); });
  return out;
}
