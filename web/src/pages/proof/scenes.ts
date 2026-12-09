/**
 * The Proof page's films, each made from the library on a real combination
 * (`film.ts` says what a film is). The examples are found here, not
 * written in: each builder searches the combination it is given for the
 * first case of its kind and throws if there is none.
 *
 *  - `pokeCase`, `depokeFilm`: a pair taken off, every side of one sign against every side of the other.
 *  - `cornerFilm`, `vertexFilm`: a circle round a vertex, in each configuration of its class.
 *  - `commuteFilms`: reduce then build up, against build up then reduce.
 *  - `insideFilm`, `acrossFilm`: a circuit closing inside a supertile, and across an edge.
 *  - `keptFilm`: a circle at only some configurations of its class.
 *  - `climbFilm`: a line's way up the hierarchy, link by link.
 *  - `catalogueFilm`: one circle at the levels where the metatiles repeat.
 */
import { HEX_EDGE_LABELS, HEX_TYPES, type HexType } from '../../core';
import { Borders } from '../../lib/hierarchy/borders';
import type { Link } from '../../lib/hierarchy/climb';
import { cornerArcs, cornerClasses, configName, type CornerCase, type VertexConfig } from '../../lib/hierarchy/corners';
import { depokeSteps, depokedBuild, depokedLevels, depokedState, edgeClasses, type DepokeIteration, type ReduceOptions } from '../../lib/hierarchy/depoke';
import { inspectEdge } from '../../lib/hierarchy/edgeInspect';
import { Fates } from '../../lib/hierarchy/fates';
import { stepsUp, type LineAt, type Step } from '../../lib/hierarchy/graph';
import { drawMetatile, sideLine, sidePoint } from '../../lib/hierarchy/metatileDrawing';
import { takeOff } from '../../lib/hierarchy/takeOff';
import { tileColor } from '../../lib/palette';
import { linePoint } from '../metaExplorer/curves';
import { depokedCircuits } from '../../lib/hierarchy/tileCount';
import { POINTS, across, cornerPoint, crossingPoint, drawnOf, offsetsOf, tween } from '../depoke/model';
import { buildCluster, type ClusterSource, type MorphCluster } from '../metaExplorer/cluster';
import { IDENTITY } from '../metaExplorer/lattice';
import { INFLATION, clusterShape, handAt } from '../metaExplorer/shape';
import { compose, sameBorder, type Border, type State } from '../period/period';
import { after, boxOf, framed, hexagon, hold, ident, mapLine, mapSim, placeMotion, shift, unionBox, type Film, type Ink, type Item, type Map2, type Shot } from './film';

type Combo = { readonly rule: readonly number[]; readonly combo: string };
const name = (c: Combo): string => `${c.rule.join('')} · ${c.combo}`;
const levelName = (l: number): string => (l === 0 ? 'tiles' : `level ${l}`);

// ---- pieces of pictures -------------------------------------------------------

/** A metatile's lines placed by `f`, one item per ink; `ink` says each line's (by low), null for the plain ink. */
export function metaItems(b: Border, f: Map2, ink: (low: number) => Ink | null = () => null, plain: Ink = 'line'): Item[] {
  const d = drawnOf(b), pic = drawMetatile(b.perEdge, d.lines, POINTS);
  const by = new Map<Ink, number[][]>();
  d.lows.forEach((low, l) => {
    const k = ink(low) ?? plain;
    if (!by.has(k)) by.set(k, []);
    by.get(k)!.push(mapLine(pic.paths.slice(l * 2 * POINTS, (l + 1) * 2 * POINTS), f));
  });
  return [...by].map(([k, from]) => ({ ink: k, from }));
}

export const hexItem = (f: Map2, ink: Ink = 'hex'): Item => ({ ink, from: [hexagon(f)], closed: true });

/** A metatile with its outline. */
const tile = (b: Border, f: Map2, ink?: (low: number) => Ink | null, plain?: Ink): Item[] => [hexItem(f), ...metaItems(b, f, ink, plain)];

/** Items that slide from one placement to another. */
function sliding(items: readonly Item[], from: Map2, to: Map2): Item[] {
  // each item was drawn with `ident`; place both ends
  return items.map((it) => ({ ...it, from: it.from.map((xy) => mapLine(xy, from)), to: it.from.map((xy) => mapLine(xy, to)) }));
}

const lowAt = (b: Border, p: number): number => Math.min(p, b.mate[p]);

/**
 * Where each crossing a step takes off goes on the edge: a pair to the gap it
 * leaves among the crossings kept, a corner arc's two to the corner.
 */
function gapPoints(before: Border, it: DepokeIteration): Map<number, [number, number]> {
  const o = offsetsOf(before.perEdge), off = new Set<number>(), out = new Map<number, [number, number]>();
  for (const r of it.removed) off.add(o[r.edge] + r.i).add(o[r.edge] + r.i + 1);
  for (const r of it.removed) {
    const p = o[r.edge] + r.i;
    let left = 0;
    for (let x = o[r.edge]; x < p; x++) if (!off.has(x)) left++;
    const g = sidePoint(r.edge, (left + 0.5) / (it.state.perEdge[r.edge] + 1));
    out.set(p, g).set(p + 1, g);
  }
  for (const r of it.corners ?? []) { const g = cornerPoint(r.corner); out.set(r.at[0], g).set(r.at[1], g); }
  return out;
}

/**
 * One step of a type's reduction as a morph in two parts, placed by `f`.
 * First every end at a crossing taken off slides to where its pair goes on
 * the edge, and a turn taken off shrinks there; the lines that join then
 * meet on the edge, where the neighbour's turn ends, so a line never comes
 * apart. Then the joined lines take their new shape. Lines in `track` are
 * lit and followed; the rest show the change when `changes`.
 */
function stepItems2(before: Border, it: DepokeIteration, f: Map2, track: ReadonlySet<number>, changes: boolean): { first: Item[]; then: Item[]; track: Set<number>; ended: boolean } {
  const tw = tween(before, it), gaps = gapPoints(before, it);
  const ends = [...gaps].map(([p, g]) => ({ at: crossingPoint(before, p), g }));
  const gapAt = (x: number, y: number): [number, number] | null => ends.find((e) => Math.hypot(e.at[0] - x, e.at[1] - y) < 1e-9)?.g ?? null;
  const groups = [new Map<string, Item & { from: number[][]; to: number[][] }>(), new Map<string, Item & { from: number[][]; to: number[][] }>()];
  const put = (k: number, ink: Ink, fade: readonly [number, number] | undefined, a: number[], b: number[]): void => {
    const key = `${ink}|${fade ?? ''}`;
    if (!groups[k].has(key)) groups[k].set(key, { ink, ...(fade ? { fade } : {}), from: [], to: [] });
    const g = groups[k].get(key)!;
    g.from.push(mapLine(a, f)); g.to.push(mapLine(b, f));
  };
  let ended = false;
  const next = new Set<number>();
  tw.from.forEach((f0, i) => {
    const low = tw.lows[i], into = it.into[low], gone = into < 0;
    if (track.has(low)) { if (gone) ended = true; else next.add(into); }
    const ink: Ink = track.has(low) ? 'lit' : gone ? 'warn' : changes && tw.moved[i] ? 'lit2' : 'line';
    let mid: number[];
    if (gone) mid = tw.to[i];
    else {
      const n = f0.length / 2, a = gapAt(f0[0], f0[1]), z = gapAt(f0[f0.length - 2], f0[f0.length - 1]);
      const da = a ? [a[0] - f0[0], a[1] - f0[1]] : [0, 0], dz = z ? [z[0] - f0[f0.length - 2], z[1] - f0[f0.length - 1]] : [0, 0];
      mid = f0.map((v, k) => { const w = Math.floor(k / 2) / (n - 1), c = k % 2; return v + da[c] * (1 - w) + dz[c] * w; });
    }
    put(0, ink, gone ? [1, 0.6] : undefined, f0, mid);
    put(1, ink, gone ? [0.6, 0] : undefined, mid, tw.to[i]);
  });
  return { first: [...groups[0].values()], then: [...groups[1].values()], track: next, ended };
}

/** One step of a type's reduction as a morph in one part (`stepItems2` for the step told in two). */
function stepItems(before: Border, it: DepokeIteration, f: Map2, track: ReadonlySet<number>, changes: boolean): { items: Item[]; track: Set<number>; ended: boolean } {
  const tw = tween(before, it);
  const groups = new Map<string, { ink: Ink; fade?: readonly [number, number]; from: number[][]; to: number[][] }>();
  const put = (ink: Ink, fade: readonly [number, number] | undefined, f0: number[], t0: number[]): void => {
    const key = `${ink}|${fade ?? ''}`;
    if (!groups.has(key)) groups.set(key, { ink, fade, from: [], to: [] });
    const g = groups.get(key)!;
    g.from.push(mapLine(f0, f)); g.to.push(mapLine(t0, f));
  };
  let ended = false;
  const next = new Set<number>();
  tw.from.forEach((f0, i) => {
    const low = tw.lows[i], into = it.into[low], gone = into < 0;
    if (track.has(low)) { if (gone) ended = true; else next.add(into); }
    const ink: Ink = track.has(low) ? 'lit' : gone ? 'warn' : changes && tw.moved[i] ? 'lit2' : 'line';
    put(ink, gone ? [1, 0] : undefined, f0, tw.to[i]);
  });
  return { items: [...groups.values()], track: next, ended };
}

/** The share of a step's time its first part takes. */
const FIRST = 0.45;

/** The steps of a type's reduction as shots, two to a step, from `start`, placed by `f`, with an outline. */
function stepShots(start: Border, its: readonly DepokeIteration[], f: Map2, track: ReadonlySet<number>, changes: boolean, ms: number, note?: string): { shots: Omit<Shot, 'box'>[]; end: Border; track: Set<number>; ended: boolean } {
  const shots: Omit<Shot, 'box'>[] = [];
  let cur = start, lit = new Set(track), ended = false;
  for (const it of its) {
    if (it.removed.length === 0 && !(it.corners?.length)) { cur = it.state; continue; }
    const s = stepItems2(cur, it, f, lit, changes);
    shots.push({ ms: ms * FIRST, items: [hexItem(f), ...s.first], note }, { ms: ms * (1 - FIRST), items: [hexItem(f), ...s.then], note });
    cur = it.state; lit = s.track; ended ||= s.ended;
  }
  return { shots, end: cur, track: lit, ended };
}

// ---- a supertile built from its children -------------------------------------

/** The morph of a level-(level + 1) supertile from its children, the hexagon laid over the cluster as the Meta Explorer lays it, and the map that places the supertile's own drawing. */
export function clusterOf(src: ClusterSource, level: number, type: HexType): { cl: MorphCluster; parent: Map2 } {
  const hand = handAt(level + 1), shape = clusterShape(type, -hand);
  const ang = (shape.turn * Math.PI) / 3, im0 = -hand * INFLATION.im;
  const sim = { re: INFLATION.re * Math.cos(ang) - im0 * Math.sin(ang), im: INFLATION.re * Math.sin(ang) + im0 * Math.cos(ang), cx: shape.mx, cy: shape.my };
  const cl = buildCluster(src, { key: type, node: { type, up: [] }, type, level, at: IDENTITY, hand, cluster: IDENTITY, sim, samples: 6 });
  return { cl, parent: after(mapSim(sim), placeMotion(IDENTITY, hand)) };
}

const pts = (a: Float64Array): number[] => Array.from(a);
const vx = (a: Float64Array, vs: readonly number[]): number[] => vs.flatMap((v) => [a[2 * v], a[2 * v + 1]]);

/** The children placed in the cluster: each child's map. */
export const childMaps = (cl: MorphCluster): { slot: number; type: HexType; f: Map2 }[] => cl.cells.map((c) => ({ slot: c.slot, type: c.type, f: placeMotion(c.at, -cl.hand) }));

/**
 * The morph as one shot's items. `track` names child lines as `slot|low`;
 * the strand they are on is lit, and a circuit they close is lit as it fades.
 * Returns the parent's lines (composed positions, by low) the tracked lines are on.
 */
function morphItems(cl: MorphCluster, track: ReadonlySet<string>, loopInk: Ink = 'lit2'): { items: Item[]; track: Set<number>; ended: boolean } {
  const items: Item[] = [];
  const outline = cl.cells.map((c) => vx(cl.from, c.corners));
  items.push({ ink: 'hex-dim', from: outline, to: cl.cells.map((c) => vx(cl.to, c.corners)), closed: true, fade: [1, 0] });
  const side = (a: Float64Array): number[] => cl.sides.flatMap((s) => vx(a, s));
  items.push({ ink: 'hex', from: [side(cl.from)], to: [side(cl.to)], closed: true, fade: [0.5, 1] });
  const on = (l: MorphCluster['strands'][number]): boolean => l.pieces.some((p) => track.has(`${p.slot}|${Math.min(p.p, p.q)}`));
  const lit: number[][][] = [[], []], rest: number[][][] = [[], []], loops: number[][][] = [[], []], litLoops: number[][][] = [[], []];
  const next = new Set<number>();
  for (const s of cl.strands) {
    const target = on(s) ? lit : rest;
    if (on(s) && s.ends) next.add(Math.min(s.ends.p, s.ends.q));
    target[0].push(pts(s.from)); target[1].push(pts(s.to));
  }
  let ended = false;
  for (const l of cl.loops) {
    const target = on(l) ? litLoops : loops;
    if (on(l)) ended = true;
    target[0].push(pts(l.from)); target[1].push(pts(l.to));
  }
  if (rest[0].length) items.push({ ink: 'line', from: rest[0], to: rest[1] });
  if (loops[0].length) items.push({ ink: loopInk, from: loops[0], to: loops[1], fade: [1, 0] });
  if (lit[0].length) items.push({ ink: 'lit', from: lit[0], to: lit[1] });
  if (litLoops[0].length) items.push({ ink: 'lit', from: litLoops[0], to: litLoops[1], fade: [1, 0] });
  return { items, track: next, ended };
}

/** The children before the morph: each drawn from its own metatile, so that they match the morph's first frame. */
function childItems(cl: MorphCluster, lo: State, track: ReadonlySet<string>): Item[] {
  return childMaps(cl).flatMap((c) => tile(lo[c.type], c.f, (low) => (track.has(`${c.slot}|${low}`) ? 'lit' : null)).map((it) => (it.ink === 'hex' ? { ...it, ink: 'hex-dim' as Ink } : it)));
}

/** How a combination's level-(l + 1) supertiles are built from level l: the level-l metatiles, the composed ones, and the reduction after. */
interface Level {
  readonly lo: State;
  readonly composed: State;
  readonly source: ClusterSource;
  readonly reduce: (type: HexType) => DepokeIteration[];
}

function levelOf(b: Borders, l: number): Level {
  const lo = b.state(l);
  if (!b.depoked) return { lo, composed: b.state(l + 1), source: b, reduce: () => [] };
  const composed = depokedLevels(b.rule, b.combo, b.reduce).composed(l).state;
  const source: ClusterSource = { state: (L: number) => (L === l ? lo : composed), composition: (L: number, T: HexType) => b.composition(L, T) };
  return { lo, composed, source, reduce: (T) => b.build(l + 1).map((s) => s.types[T]) };
}

// ---- 2. depoke ------------------------------------------------------------------

/** The outward normal of side j of a metatile's own drawing. */
function outward(j: number): [number, number] {
  const a = sidePoint(j, 0.5), n = Math.hypot(a[0], a[1]);
  return [a[0] / n, a[1] / n];
}

/** One side of a metatile in an edge class, and the pair of crossings on it. */
export interface Side { readonly type: HexType; readonly edge: number; readonly i: number; readonly turn: boolean }

/**
 * One pair of an edge class (`depoke.ts`), its sides split by the sign of
 * their edge label: `top` is the sign whose sides all have a turn at the
 * pair, `bottom` the other.
 */
export interface PokeCase {
  readonly combo: Combo;
  readonly level: number;
  /** The top sides' label, as `+1`; the bottom's is its negative. */
  readonly label: string;
  readonly top: readonly Side[];
  readonly bottom: readonly Side[];
  /** The metatiles the pair is on. */
  readonly state: State;
}

const signOf = (T: HexType, j: number): { neg: boolean; major: string } => {
  const l = HEX_EDGE_LABELS[T][j], neg = l.startsWith('-');
  return { neg, major: l.slice(neg ? 1 : 0).split('.')[0] };
};

/** The score `pokeCase` ranks candidates by, highest first. */
const pokeScore = (pc: PokeCase): number[] => [Math.min(pc.top.length, pc.bottom.length), pc.top.length + pc.bottom.length, pc.bottom.filter((x) => !x.turn).length, -pc.level];

/**
 * Every pair of a state whose orbit `depoke.ts` takes off with every side of
 * one sign holding a turn there and some side of the other sign joining.
 */
export function pokeCases(st: State, combo: Combo, level: number): PokeCase[] {
  const out: PokeCase[] = [];
  for (const cls of edgeClasses()) {
    if (cls.twoWay) continue;
    const ref = cls.edges[0], m = st[ref.type].perEdge[ref.edge], refNeg = signOf(ref.type, ref.edge).neg;
    for (const e of cls.edges) if (signOf(e.type, e.edge).neg !== (refNeg !== e.rev)) throw new Error(`${e.type}.${e.edge}: sign and direction disagree`);
    for (let i = 0; i + 1 < m; i++) {
      const sides: Side[] = cls.edges.map((e) => {
        const li = e.rev ? m - 2 - i : i, p = offsetsOf(st[e.type].perEdge)[e.edge] + li;
        return { type: e.type, edge: e.edge, i: li, turn: st[e.type].mate[p] === p + 1 };
      });
      // the orbit comes off when every two sides that can meet have a turn between them
      if (!cls.meets.every(([x, y]) => sides[x].turn || sides[y].turn)) continue;
      for (const neg of [false, true]) {
        const t = cls.edges.flatMap((e, k) => (signOf(e.type, e.edge).neg === neg ? [k] : [])), b = cls.edges.flatMap((_, k) => (t.includes(k) ? [] : [k]));
        if (!t.every((k) => sides[k].turn) || b.every((k) => sides[k].turn)) continue;
        out.push({ combo, level, state: st, label: `${neg ? '−' : '+'}${signOf(ref.type, ref.edge).major}`, top: t.map((k) => sides[k]), bottom: b.map((k) => sides[k]) });
      }
    }
  }
  return out;
}

/**
 * The pair, over the combinations and levels given, whose orbit `depoke.ts`
 * takes off with every side of one sign holding a turn there, with the most
 * sides in the smaller row, then in both rows, then the most bottom sides
 * that join rather than turn.
 */
export function pokeCase(combos: readonly Combo[], levels: readonly number[]): PokeCase {
  let best: PokeCase | null = null, bestScore: number[] = [];
  for (const c of combos) for (const level of levels) for (const pc of pokeCases(new Borders(c.rule, c.combo).state(level), c, level)) {
    const score = pokeScore(pc), k = score.findIndex((x, n) => x !== bestScore[n]);
    if (best && !(k >= 0 && score[k] > bestScore[k])) continue;
    best = pc; bestScore = score;
  }
  if (!best) throw new Error('no pair comes off with every side of one sign holding a turn');
  return best;
}

/** The state once a poke's pair is taken off every side of its class. */
export function afterPoke(pc: PokeCase): State {
  const st = { ...pc.state } as Record<HexType, Border>;
  for (const x of [...pc.top, ...pc.bottom]) st[x.type] = pairOff(st[x.type], x.edge, x.i).state;
  return st as State;
}

/** A metatile's step taking off only the pair at crossings i and i + 1 of side `edge`. */
function pairOff(b: Border, edge: number, i: number): DepokeIteration {
  const o = offsetsOf(b.perEdge), p = o[edge] + i, partner = new Int32Array(b.mate.length).fill(-1);
  partner[p] = p + 1; partner[p + 1] = p;
  const t = takeOff(b, o, partner);
  const kind = b.mate[p] === p + 1 ? 'turn' as const : 'join' as const;
  return { state: t.state, removed: [{ edge, i, kind, lines: [lowAt(b, p), lowAt(b, p + 1)], cases: [] }], closed: t.closed, from: t.from, into: t.into };
}

/** Turned about the centre so that side j faces `angle`, then moved to (x, y). */
function facing(j: number, angle: number, x: number, y: number): Map2 {
  const [nx, ny] = outward(j), a = angle - Math.atan2(ny, nx), c = Math.cos(a), s = Math.sin(a);
  return (px, py) => [c * px - s * py + x, s * px + c * py + y];
}

/** Points along the turn from crossing i to i + 1 of side j of an m-crossing side, as the metatile drawing has it. */
function turnPoints(j: number, i: number, m: number): number[] {
  const l = sideLine(j, (i + 1) / (m + 1), j, (i + 2) / (m + 1)), out: number[] = [];
  for (let k = 0; k < POINTS; k++) { const pt = [0, 0]; linePoint(l, k / (POINTS - 1), pt, 0); out.push(pt[0], pt[1]); }
  return out;
}

/**
 * A poke (`pokeCase`) in four stages. Top row: every side of one sign, each
 * with a turn at the pair; bottom row: every side of the other sign. `meet`:
 * the bottom row slides past the top, stopping at each place where a bottom
 * side lies against a top one. `line up`: the rows come back with bottom
 * side k under top side k, the longer row's extra side at the end. `pull
 * across`: each turn leaves its top side and a turn comes across into each
 * bottom side. `join`: on each bottom side the two lines there and the turn
 * between them shrink as one line into the line they become.
 */
export function depokeFilm(pc: PokeCase): Film & { top: number; bottom: number } {
  const st = pc.state;
  const nt = pc.top.length, nb = pc.bottom.length, dx = 2.3, h = Math.sqrt(3) / 2, mid = (Math.max(nt, nb) - 1) / 2;
  const at = (x: Side): { b: Border; p: number; m: number } => { const b = st[x.type]; return { b, p: offsetsOf(b.perEdge)[x.edge] + x.i, m: b.perEdge[x.edge] }; };
  const topMap = (a: number): Map2 => facing(pc.top[a].edge, -Math.PI / 2, (a - mid) * dx, h);
  const botMap = (b: number, s: number): Map2 => facing(pc.bottom[b].edge, Math.PI / 2, (b + s - mid) * dx, -h);
  /** The lines through the pair of a side. */
  const pairLines = (x: Side): Set<number> => { const { b, p } = at(x); return new Set([lowAt(b, p), lowAt(b, p + 1)]); };
  const filled = (x: Side, f: Map2, lit: ReadonlySet<number>): Item[] => [{ ...hexItem(f), fill: tileColor(x.type) }, ...metaItems(at(x).b, f, (low) => (lit.has(low) ? 'lit' : null))];
  const tops = (lit: boolean): Item[] => pc.top.flatMap((x, a) => filled(x, topMap(a), lit ? pairLines(x) : new Set()));
  const bots = (s: number, s1: number, lit: boolean): Item[] => pc.bottom.flatMap((x, b) => sliding(filled(x, ident, lit ? pairLines(x) : new Set()), botMap(b, s), botMap(b, s1)));
  const shots: Omit<Shot, 'box'>[] = [];

  // meet: from the last bottom side under the first top side to the first under the last
  const first = -(nb - 1), last = nt - 1;
  shots.push({ ms: 1400, items: [...tops(false), ...bots(first, first, false)], stage: 'meet' });
  for (let s = first; s <= last; s++) {
    if (s > first) shots.push({ ms: 600, items: [...tops(false), ...bots(s - 1, s, false)], stage: 'meet' });
    shots.push({ ms: 900, items: [...tops(false), ...bots(s, s, false)], stage: 'meet' });
  }
  // line up: bottom side k under top side k
  shots.push({ ms: 1100, items: [...tops(false), ...bots(last, 0, false)], stage: 'line up' });
  shots.push({ ms: 500, items: [...tops(true), ...bots(0, 0, true)], stage: 'line up' });

  // pull across: each top turn flips over the edge into the bottom side under it; a bottom side with no top side over it has its turn grow out of the edge
  const topSteps = pc.top.map((x) => pairOff(at(x).b, x.edge, x.i));
  const botSteps = pc.bottom.map((x) => pairOff(at(x).b, x.edge, x.i));
  const turns = pc.bottom.map((x) => turnPoints(x.edge, x.i, at(x).m));
  const ghosts = pc.bottom.map((_, b) => mapLine(turns[b], botMap(b, 0)));
  const flat = (xy: readonly number[]): number[] => xy.map((v, k) => (k % 2 ? 0 : v));
  const pull: Item[] = [
    ...pc.top.flatMap((x, a) => {
      const f = topMap(a), { b, p } = at(x), items = stepItems(b, topSteps[a], f, new Set([p]), false).items;
      // a top turn with a bottom side under it is the one that flips, drawn below
      return [{ ...hexItem(f), fill: tileColor(x.type) }, ...(a < nb ? items.filter((it) => it.ink !== 'lit') : items)];
    }),
    ...bots(0, 0, true),
    ...pc.top.flatMap((x, a): Item[] => (a < nb ? [{ ink: 'lit', from: [mapLine(turnPoints(x.edge, x.i, at(x).m), topMap(a))], to: [ghosts[a]] }] : [])),
    ...ghosts.flatMap((g, b): Item[] => (b >= nt ? [{ ink: 'lit', from: [flat(g)], to: [g], fade: [0, 1] }] : [])),
  ];
  shots.push({ ms: 1600, items: pull, stage: 'pull across' });

  // join: the turn ends where the two crossings of the pair end, so the lines and the turn stay one line
  const turnTo = (x: Side, b: number): number[] => {
    const tw = tween(at(x).b, botSteps[b]), { m } = at(x);
    const end = (u: number): [number, number] => {
      const c = sidePoint(x.edge, u);
      let best: [number, number] = c, d = Infinity;
      tw.from.forEach((f0, k) => {
        for (const [i, j] of [[0, 0], [f0.length - 2, tw.to[k].length - 2]]) {
          const e = Math.hypot(f0[i] - c[0], f0[i + 1] - c[1]);
          if (e < d) { d = e; best = [tw.to[k][j], tw.to[k][j + 1]]; }
        }
      });
      return best;
    };
    const a = end((x.i + 1) / (m + 1)), z = end((x.i + 2) / (m + 1));
    return mapLine(turns[b].map((_, i) => { const k = Math.floor(i / 2) / (POINTS - 1); return i % 2 ? a[1] + (z[1] - a[1]) * k : a[0] + (z[0] - a[0]) * k; }), botMap(b, 0));
  };
  const join: Item[] = [
    ...pc.top.flatMap((x, a) => [{ ...hexItem(topMap(a)), fill: tileColor(x.type) }, ...metaItems(topSteps[a].state, topMap(a))]),
    ...pc.bottom.flatMap((x, b) => { const f = botMap(b, 0); return [{ ...hexItem(f), fill: tileColor(x.type) }, ...stepItems(at(x).b, botSteps[b], f, pairLines(x), false).items]; }),
    // a turn that meets a turn closes a circuit, and both fade on the side
    ...pc.bottom.map((x, b): Item => ({ ink: 'lit', from: [ghosts[b]], to: [turnTo(x, b)], ...(x.turn ? { fade: [1, 0] as const } : {}) })),
  ];
  const joined: Omit<Shot, 'box'> = { ms: 1600, items: join, stage: 'join' };
  shots.push(joined, { ...hold({ ...joined, box: [0, 0, 1, 1] }, 1800), stage: 'join' });
  // the window holds the rows lined up; in the passing, bottom sides come in at one end and go out at the other
  const box = boxOf(join, 0.04);
  return { shots: shots.map((x) => ({ ...x, box })), wide: true, top: nt, bottom: nb };
}

// ---- 3. circles round a vertex ---------------------------------------------------

/** Maps placing the three metatiles of a configuration round their vertex, and the vertex. */
export function vertexMaps(g: VertexConfig): { maps: [Map2, Map2, Map2]; vertex: [number, number] } {
  const [a, b, c] = g;
  const B = across((a.corner + 1) % 6, b.corner), C = after(B, across((b.corner + 1) % 6, c.corner));
  return { maps: [ident, B, C], vertex: cornerPoint(a.corner) };
}

/** Each map pulled away from the vertex. */
function apart(maps: readonly Map2[], v: readonly [number, number], by = 0.35): Map2[] {
  return maps.map((f) => { const [cx, cy] = f(0, 0); return after(shift((cx - v[0]) * by, (cy - v[1]) * by), f); });
}

/** The three metatiles of a configuration, coming together; `ink` per tile and line. */
function vertexShots(states: readonly Border[], g: VertexConfig, ink: (i: number, low: number) => Ink | null, note: string, holdMs = 1100): Omit<Shot, 'box'>[] {
  const { maps, vertex } = vertexMaps(g), far = apart(maps, vertex);
  const items = states.flatMap((b, i) => sliding(tile(b, ident, (low) => ink(i, low), 'dim'), far[i], maps[i]));
  const come: Omit<Shot, 'box'> = { ms: 800, items, note };
  return [come, { ...hold({ ...come, box: [0, 0, 1, 1] }, holdMs), note }];
}

/** The lines through a configuration case's crossings, per tile. */
const caseLines = (states: readonly Border[], cs: Pick<CornerCase, 'at'>): Set<number>[] => cs.at.map(([p, q], i) => new Set([lowAt(states[i], p), lowAt(states[i], q)]));

/** The first corner step of a level: each type's state before it and its iteration. */
function cornerStepAt(c: Combo, level: number): { before: State; its: Record<HexType, DepokeIteration> } | null {
  const opts: ReduceOptions = { corners: 'circles' };
  const raw = new Borders(c.rule, c.combo).state(level);
  const steps = Object.fromEntries(HEX_TYPES.map((T) => [T, depokeSteps(c.rule, c.combo, level, T, opts)])) as Record<HexType, DepokeIteration[]>;
  const k = steps[HEX_TYPES[0]].findIndex((_, i) => HEX_TYPES.some((T) => steps[T][i]?.corners?.length));
  if (k < 0) return null;
  const before = Object.fromEntries(HEX_TYPES.map((T) => [T, k === 0 ? raw[T] : steps[T][k - 1].state])) as unknown as State;
  return { before, its: Object.fromEntries(HEX_TYPES.map((T) => [T, steps[T][k]])) as Record<HexType, DepokeIteration> };
}

/** A configuration's three metatiles round their vertex, filled with their types' colours, the case's arcs lit. */
function assembled(at: { before: State }, cs: CornerCase): Item[] {
  const { maps } = vertexMaps(cs.config), states = cs.config.map((y) => at.before[y.type]), lines = caseLines(states, cs);
  return cs.config.flatMap((y, i) => [{ ...hexItem(maps[i]), fill: tileColor(y.type) }, ...metaItems(states[i], maps[i], (low) => (lines[i].has(low) ? 'lit' : null))]);
}

/** The items faded from `a` to `b` over a shot. */
const faded = (items: readonly Item[], a: number, b: number): Item[] => items.map((it) => ({ ...it, fade: [a, b] as const }));

/** Every configuration of the class of the first circle a corner step takes off, each round its vertex with its arcs lit, one after another; then the arcs go. */
export function cornerFilm(c: Combo, level: number, holdMs = 4200): Film & { configs: string[] } {
  const at = cornerStepAt(c, level);
  if (!at) throw new Error(`${name(c)} ${levelName(level)}: no corner step`);
  // the class of the first corner taken off, and what each of its configurations has at the ring
  const T0 = HEX_TYPES.find((T) => at.its[T].corners?.length)!, c0 = at.its[T0].corners![0].corner;
  const cls = cornerClasses().find((k) => k.corners.some((x) => x.type === T0 && x.corner === c0))!;
  const mine = (T: HexType, corner: number): boolean => cls.corners.some((x) => x.type === T && x.corner === corner);
  const seen = new Map<string, CornerCase>();
  for (const T of HEX_TYPES) for (const r of at.its[T].corners ?? []) if (mine(T, r.corner)) for (const cs of r.cases) if (!seen.has(configName(cs.config))) seen.set(configName(cs.config), cs);
  const cases = cls.configs.map((g) => seen.get(configName(g))!);
  // a configuration holds for a share of `holdMs`, from 500 to 1400 ms, and gives way to the next by a cross-fade
  const each = Math.min(1400, Math.max(500, Math.round(holdMs / cases.length))), shots: Omit<Shot, 'box'>[] = [];
  cases.forEach((cs, k) => {
    const items = assembled(at, cs), note = configName(cs.config);
    if (k > 0) shots.push({ ms: 450, items: [...faded(assembled(at, cases[k - 1]), 1, 0), ...faded(items, 0, 1)], note });
    shots.push({ ms: each, items, note });
  });
  // the arcs go: each metatile's step, at the first configuration
  const cs = cases[0], { maps } = vertexMaps(cs.config), lines = caseLines(cs.config.map((y) => at.before[y.type]), cs);
  shots.push({ ms: 450, items: [...faded(assembled(at, cases[cases.length - 1]), 1, 0), ...faded(assembled(at, cs), 0, 1)], note: configName(cs.config) });
  const go = cs.config.flatMap((y, i) => stepItems(at.before[y.type], at.its[y.type], maps[i], lines[i], false).items);
  const gone: Omit<Shot, 'box'> = { ms: 1300, items: [...cs.config.map((y, i) => ({ ...hexItem(maps[i]), fill: tileColor(y.type) })), ...go], note: 'closed at every configuration: taken off' };
  shots.push(gone, { ...hold({ ...gone, box: [0, 0, 1, 1] }, 900) });
  return { shots: framed(shots), configs: cases.map((x) => configName(x.config)) };
}

/** One circle closing round a vertex, the three metatiles coming together. */
export function vertexFilm(c: Combo, level: number): Film & { config: string } {
  const at = cornerStepAt(c, level);
  if (!at) throw new Error(`${name(c)} ${levelName(level)}: no corner step`);
  const cs = HEX_TYPES.flatMap((T) => at.its[T].corners ?? [])[0].cases.find((x) => x.circle)!;
  const states = cs.config.map((y) => at.before[y.type]), lines = caseLines(states, cs);
  const shots = vertexShots(states, cs.config, (i, low) => (lines[i].has(low) ? 'lit' : null), `${configName(cs.config)}: three arcs close`, 1800);
  return { shots: framed(shots), config: configName(cs.config) };
}

/** A class some of whose configurations have a closed circle of innermost arcs and some do not. */
export function keptFilm(c: Combo, top = 8): Film & { level: number; closes: string; open: string } {
  for (let level = 1; level <= top; level++) {
    const s = depokedState(c.rule, c.combo, level, { corners: 'circles' });
    for (const k of cornerClasses()) {
      const inner = (g: VertexConfig): (readonly [number, number] | null)[] => g.map((y) => { const a = cornerArcs(s[y.type], y.corner)[0]; return a && a.depth[0] === 0 && a.depth[1] === 0 ? [a.p, a.q] as const : null; });
      const shut = k.configs.find((g) => inner(g).every(Boolean)), open = k.configs.find((g) => !inner(g).every(Boolean));
      if (!shut || !open) continue;
      const shots: Omit<Shot, 'box'>[] = [];
      for (const [g, closes] of [[shut, true], [open, false]] as const) {
        const states = g.map((y) => s[y.type]), arcs = inner(g);
        // the crossings nearest the vertex on each tile's two edges, arc or not
        const ring = g.map((y, i) => { const o = offsetsOf(states[i].perEdge), c1 = (y.corner + 1) % 6; return new Set([lowAt(states[i], o[y.corner + 1] - 1), lowAt(states[i], o[c1])]); });
        shots.push(...vertexShots(states, g, (i, low) => (ring[i].has(low) ? (arcs[i] ? 'lit' : 'warn') : null), `${configName(g)}: ${closes ? 'closes' : 'does not close'}`, 1500));
      }
      return { shots: framed(shots), level, closes: configName(shut), open: configName(open) };
    }
  }
  throw new Error(`${name(c)}: every class closes at all of its configurations or none, to level ${top}`);
}

// ---- 4. commutation ---------------------------------------------------------------

export interface Commute { readonly left: Film; readonly right: Film; readonly type: HexType; readonly equal: boolean; readonly crossings: number }

/**
 * Level n to n + 1 of one type, both ways round. Left: the children
 * reduced, the supertile built from them, then reduced. Right: the
 * supertile built from the full children, then reduced. Both end on the
 * reduced metatile of level n + 1, drawn as equal when they are.
 */
export function commuteFilms(c: Combo, n: number, opts: ReduceOptions = {}, most = 160): Commute {
  const raw = new Borders(c.rule, c.combo), stack = depokedLevels(c.rule, c.combo, opts);
  const childSteps = Object.fromEntries(HEX_TYPES.map((T) => [T, depokeSteps(c.rule, c.combo, n, T, opts)])) as Record<HexType, DepokeIteration[]>;
  const reduced = stack.state(n), composed = stack.composed(n).state, build = depokedBuild(c.rule, c.combo, n + 1, opts);
  // the type with most taken off on the right, among those small enough to draw
  const score = (T: HexType): number => depokeSteps(c.rule, c.combo, n + 1, T, opts).reduce((x, it) => x + it.removed.length + 4 * (it.corners?.length ?? 0), 0) + build.reduce((x, s) => x + 4 * (s.types[T].corners?.length ?? 0), 0);
  const P = HEX_TYPES.filter((T) => raw.state(n + 1)[T].mate.length <= most).sort((a, b) => score(b) - score(a))[0];
  if (!P) throw new Error(`${name(c)} level ${n + 1}: every type has more than ${most} crossings`);

  // left: reduce the children, build up, reduce
  const L = clusterOf({ state: (l: number) => (l === n ? reduced : composed), composition: (_l: number, T: HexType) => compose(reduced, T) }, n, P);
  const kids = childMaps(L.cl);
  const left: Omit<Shot, 'box'>[] = [{ ms: 900, items: kids.flatMap((k) => tile(raw.state(n)[k.type], k.f).map(dimHex)), note: `${levelName(n)}, full` }];
  const most2 = Math.max(...kids.map((k) => childSteps[k.type].length));
  for (let s = 0; s < most2; s++) {
    const parts = kids.map((k) => {
      const st = childSteps[k.type], before = s === 0 ? raw.state(n)[k.type] : st[Math.min(s, st.length) - 1].state;
      if (s >= st.length) { const still = tile(before, k.f).map(dimHex); return { first: still, then: still }; }
      const x = stepItems2(before, st[s], k.f, new Set(), true);
      return { first: [hexItem(k.f, 'hex-dim'), ...x.first], then: [hexItem(k.f, 'hex-dim'), ...x.then] };
    });
    left.push({ ms: 1200 * FIRST, items: parts.flatMap((x) => x.first), note: 'reduce' }, { ms: 1200 * (1 - FIRST), items: parts.flatMap((x) => x.then), note: 'reduce' });
  }
  for (const k of kids) if (!sameBorder(childSteps[k.type].length ? childSteps[k.type][childSteps[k.type].length - 1].state : raw.state(n)[k.type], reduced[k.type])) throw new Error(`${k.type}: reduced two ways differently`);
  left.push({ ms: 1700, items: morphItems(L.cl, new Set()).items, note: 'build up' });
  const lsteps = stepShots(composed[P], build.map((s) => s.types[P]), L.parent, new Set(), true, 1200, 'reduce');
  left.push(...lsteps.shots);

  // right: build up, reduce
  const R = clusterOf(raw, n, P);
  const right: Omit<Shot, 'box'>[] = [{ ms: 900, items: childMaps(R.cl).flatMap((k) => tile(raw.state(n)[k.type], k.f).map(dimHex)), note: `${levelName(n)}, full` }];
  right.push({ ms: 1700, items: morphItems(R.cl, new Set()).items, note: 'build up' });
  const rsteps = stepShots(raw.state(n + 1)[P], depokeSteps(c.rule, c.combo, n + 1, P, opts), R.parent, new Set(), true, 1200, 'reduce');
  right.push(...rsteps.shots);

  const equal = sameBorder(lsteps.end, rsteps.end) && sameBorder(lsteps.end, stack.state(n + 1)[P]);
  const lt = left.reduce((x, s) => x + s.ms, 0), rt = right.reduce((x, s) => x + s.ms, 0), end = Math.max(lt, rt) + 2200;
  const last = (f: Map2, b: Border, ms: number): Omit<Shot, 'box'> => ({ ms, items: tile(b, f, () => null, equal ? 'same' : 'line'), note: equal ? `${levelName(n + 1)}: the same metatile both ways` : 'different' });
  left.push(last(L.parent, lsteps.end, end - lt));
  right.push(last(R.parent, rsteps.end, end - rt));
  // one box for both, so the two end on the same picture at the same size
  const lb = boxOf(left.flatMap((s) => s.items)), rb = boxOf(right.flatMap((s) => s.items)), box = unionBox([lb, rb]);
  return { left: { shots: left.map((s) => ({ ...s, box })) }, right: { shots: right.map((s) => ({ ...s, box })) }, type: P, equal, crossings: raw.state(n + 1)[P].mate.length };
}

const dimHex = (it: Item): Item => (it.ink === 'hex' ? { ...it, ink: 'hex-dim' } : it);


// ---- 5. where a circuit closes ------------------------------------------------------

/** A circuit closing inside one supertile: the children with the circuit lit, built up; the circuit fades as the supertile forms. */
export function insideFilm(c: Combo, top = 3): Film & { level: number; type: HexType; circuits: number } {
  const b = new Borders(c.rule, c.combo);
  for (let l = 0; l < top; l++) {
    const cand = HEX_TYPES.filter((T) => b.composition(l, T).circuits.length > 0).sort((x, y) => b.state(l + 1)[x].mate.length - b.state(l + 1)[y].mate.length);
    if (!cand.length) continue;
    const T = cand[0], { cl } = clusterOf(b, l, T);
    const track = new Set<string>();
    for (const loop of cl.loops) for (const p of loop.pieces) track.add(`${p.slot}|${Math.min(p.p, p.q)}`);
    const m = morphItems(cl, track);
    const kids = childItems(cl, b.state(l), track);
    const shots: Omit<Shot, 'box'>[] = [
      { ms: 1500, items: kids, note: `${levelName(l)}: lines of ${cl.cells.length} children that close up inside a ${T}` },
      { ms: 1800, items: m.items, note: 'built up: the circuit is inside the supertile' },
    ];
    shots.push(hold({ ...shots[1], box: [0, 0, 1, 1] }, 1000));
    return { shots: framed(shots), level: l + 1, type: T, circuits: cl.loops.length };
  }
  throw new Error(`${name(c)}: no circuit closes inside a supertile to level ${top}`);
}

/** Two metatiles that both turn back at one pair of crossings of the edge between them. */
export function acrossFilm(c: Combo, level: number): Film & { type: HexType; edge: number; other: string } {
  const st = depokedLevels(c.rule, c.combo).composed(level - 1).state;
  for (const T of HEX_TYPES) for (let j = 0; j < 6; j++) {
    if (!st[T].perEdge[j]) continue;
    const x = inspectEdge(st, T, j);
    for (const g of x.neighbours) {
      const circle = g.circles.find((cc) => cc.length === 2);
      if (!circle) continue;
      const U = g.neighbour.type, jj = g.neighbour.edge, o = offsetsOf(st[T].perEdge)[j], oo = offsetsOf(st[U].perEdge)[jj];
      const mine = lowAt(st[T], o + circle[0]), theirs = lowAt(st[U], oo + x.m - 1 - circle[0]);
      const glued = across(j, jj), [nx, ny] = outward(j), away = after(shift(nx * 0.9, ny * 0.9), glued);
      const near = tile(st[T], ident, (low) => (low === mine ? 'lit' : null));
      const far = tile(st[U], ident, (low) => (low === theirs ? 'lit' : null), 'dim');
      const come: Omit<Shot, 'box'> = { ms: 900, items: [...near, ...sliding(far, away, glued)], note: `${T} side ${j} against ${U} side ${jj}: a turn on each side` };
      const shots: Omit<Shot, 'box'>[] = [{ ms: 900, items: [...near, ...sliding(far, away, away)], note: come.note }, come, { ...hold({ ...come, box: [0, 0, 1, 1] }, 1800), note: 'turn against turn: a closed circuit' }];
      return { shots: framed(shots), type: T, edge: j, other: `${U}.${jj}` };
    }
  }
  throw new Error(`${name(c)} ${levelName(level)}: no two turns meet across an edge`);
}

// ---- 7. climbing -------------------------------------------------------------------

export interface ClimbStep { readonly from: LineAt; readonly link: Link; readonly closes: boolean; readonly hops?: Step['hops'] }

/** The shots of a line's way up through the links given: each link the supertile built from its children, then reduced, the line lit. */
export function climbShots(b: Borders, steps: readonly ClimbStep[]): Shot[] {
  const out: Shot[] = [];
  for (const s of steps) {
    const { level: l, type, low } = s.from, P = s.link.parent, lv = levelOf(b, l);
    const { cl, parent } = clusterOf(lv.source, l, P);
    const slot = s.link.slot;
    const track = new Set([`${slot}|${low}`]);
    const m = morphItems(cl, track, 'line');
    const note = `${levelName(l)} ${type}, line ${low}: slot ${slot} of a ${P}`;
    const seg: Omit<Shot, 'box'>[] = [{ ms: 800, items: childItems(cl, lv.lo, track), note }, { ms: 1400, items: m.items, note }];
    let ended = m.ended;
    const hop = s.hops?.[0];
    if (!ended && hop) {
      // the line is a turn the parent gives up across an edge; the supertile there turns back too
      const C = lv.composed, lit = [...m.track][0], o = offsetsOf(C[P].perEdge)[hop.edge], mm = C[P].perEdge[hop.edge];
      if (C[P].mate[lit] !== lit + 1 || lit < o || lit + 1 >= o + mm) throw new Error(`${P}: the line handed over is not a turn on side ${hop.edge}`);
      const i = lit - o;
      const oo = offsetsOf(C[hop.to].perEdge)[hop.toEdge], theirs = lowAt(C[hop.to], oo + mm - 1 - i);
      const glued = after(parent, across(hop.edge, hop.toEdge)), [nx, ny] = outward(hop.edge);
      const away = after(parent, after(shift(nx * 0.9, ny * 0.9), across(hop.edge, hop.toEdge)));
      const near = tile(C[P], parent, (low) => (low === lit ? 'lit' : null));
      const far = tile(C[hop.to], ident, (low) => (low === theirs ? 'lit' : null), 'dim');
      const say = `a turn at side ${hop.edge}; the ${hop.to} across turns back too`;
      const come: Omit<Shot, 'box'> = { ms: 900, items: [...near, ...sliding(far, away, glued)], note: say };
      seg.push(come, { ...hold({ ...come, box: [0, 0, 1, 1] }, 1200), note: say });
    }
    if (!ended) {
      const r = stepShots(lv.composed[P], lv.reduce(P), parent, m.track, false, 900, note);
      seg.push(...r.shots);
      ended = r.ended;
      if (!ended && r.track.size !== 1) throw new Error(`${type} line ${low}: lands on ${r.track.size} lines of the ${P}`);
    }
    if (ended !== s.closes) throw new Error(`${levelName(l)} ${type} line ${low}, slot ${slot} of ${P}: drawn ${ended ? 'closing' : 'open'}, the climb says ${s.closes ? 'closing' : 'open'}`);
    const last = seg[seg.length - 1];
    seg.push({ ...hold({ ...last, box: [0, 0, 1, 1] }, ended ? 1400 : 600), note: ended ? `${note}: closes` : note });
    out.push(...framed(seg));
  }
  return out;
}

const keyOf = (b: Borders, l: LineAt): string => `${b.id(l.level)}|${l.type}|${l.low}`;

/** Along `pick` (a link each level), from `start`, until a line comes round again at an equal level: the steps of the cycle only. */
export function climbCycle(b: Borders, start: LineAt, pick: (ways: ReturnType<typeof stepsUp>, at: LineAt) => ReturnType<typeof stepsUp>[number], most = 12): ClimbStep[] {
  const path: ClimbStep[] = [], seen = new Map<string, number>();
  let at = start;
  for (let k = 0; k < most; k++) {
    const key = keyOf(b, at);
    if (seen.has(key)) return path.slice(seen.get(key)!);
    seen.set(key, path.length);
    const w = pick(stepsUp(b, at.level, at.type, at.low), at);
    if (w.to.closes) throw new Error('the climb closes');
    path.push({ from: at, link: w.step.link, closes: false });
    at = { level: at.level + 1, type: w.to.type, low: w.to.low };
  }
  throw new Error(`no line came round again in ${most} levels`);
}

/** An endless line: its climb along the first link that never closes, round its cycle. */
export function infiniteFilm(c: Combo, level: number): Film & { cycle: string[] } {
  const b = new Borders(c.rule, c.combo);
  for (let l = 0; l < 8; l++) b.id(l);
  const fates = Fates.of(b);
  if (!fates) throw new Error(`${name(c)}: the metatiles do not repeat`);
  const T = HEX_TYPES.find((x) => b.lines(level, x).some((ln) => fates.fate(level, x, ln.p).kind === 'never'));
  if (!T) throw new Error(`${name(c)}: no line never closes`);
  const low = b.lines(level, T).find((ln) => fates.fate(level, T, ln.p).kind === 'never')!.p;
  const cycle = climbCycle(b, { level, type: T, low }, (ways) => ways.find((w) => !w.to.closes && w.step.hops.length === 0)!);
  return { shots: climbShots(b, cycle), cycle: cycle.map((s) => `slot ${s.link.slot} of ${s.link.parent}`) };
}

/** A line whose fate depends on the chain: one way up that closes, and the way up the fate gives that never does. */
export function dependsFilms(c: Combo, start: LineAt, depth = 6): { closes: Film; never: Film; closing: string[]; cycle: string[] } {
  const b = new Borders(c.rule, c.combo, { depoked: true });
  for (let l = 0; l < 8; l++) b.id(l);
  const fates = Fates.of(b);
  if (!fates) throw new Error(`${name(c)}: the depoked metatiles do not repeat`);
  const f = fates.fate(start.level, start.type, start.low);
  if (f.kind !== 'depends') throw new Error(`${start.type} line ${start.low}: ${f.kind}`);
  // the never-closing way: the escape's prefix, then its cycle once
  const esc: Step[] = [...f.escape.prefix, ...f.escape.cycle];
  if (esc.some((s) => s.hops.length)) throw new Error('the escape hands the line across an edge');
  const never: ClimbStep[] = [];
  let at = start;
  for (const s of esc) {
    const w = stepsUp(b, at.level, at.type, at.low).find((x) => x.step.link.slot === s.link.slot && x.step.link.parent === s.link.parent && !x.step.hops.length)!;
    never.push({ from: at, link: s.link, closes: false });
    if (w.to.closes) throw new Error('the escape closes');
    at = { level: at.level + 1, type: w.to.type, low: w.to.low };
  }
  // a closing way: breadth first over links with no hand-over, shortest first
  let front: { at: LineAt; path: ClimbStep[] }[] = [{ at: start, path: [] }];
  let closing: ClimbStep[] | null = null;
  for (let d = 0; d < depth && !closing && front.length; d++) {
    const next: typeof front = [];
    for (const x of front) {
      for (const w of stepsUp(b, x.at.level, x.at.type, x.at.low)) {
        // a hand-over across an edge only where it closes
        if (w.step.hops.length && !(w.to.closes && w.step.hops.length === 1)) continue;
        const path = [...x.path, { from: x.at, link: w.step.link, closes: w.to.closes, hops: w.step.hops }];
        if (w.to.closes) { closing = path; break; }
        next.push({ at: { level: x.at.level + 1, type: w.to.type, low: w.to.low }, path });
      }
      if (closing) break;
    }
    front = next.slice(0, 200);
  }
  if (!closing) throw new Error(`${start.type} line ${start.low}: no way up closes within ${depth} levels`);
  const words = (p: readonly ClimbStep[]): string[] => p.map((s) => `slot ${s.link.slot} of ${s.link.parent}`);
  return { closes: { shots: climbShots(b, closing) }, never: { shots: climbShots(b, never) }, closing: words(closing), cycle: words(f.escape.cycle.map((s) => ({ from: start, link: s.link, closes: false }))) };
}

// ---- 6. catalogue -------------------------------------------------------------------

/** One circle round a vertex at every level it is taken off at, to `top`: the same metatiles, more tiles each time. */
export function catalogueFilm(c: Combo, top = 8): Film & { rows: { level: number; tiles: string; same: boolean }[]; config: string } {
  const opts: ReduceOptions = { corners: 'circles' };
  const stack = depokedLevels(c.rule, c.combo, opts);
  let config: string | null = null;
  const rows: { level: number; tiles: string; before: State; cs: CornerCase }[] = [];
  for (let level = 1; level <= top; level++) {
    const circles = depokedCircuits(c.rule, c.combo, level, opts).filter((x) => x.kind === 'corners');
    const pick = circles.find((x) => config === null || configName(x.round!) === config);
    if (!pick) continue;
    config ??= configName(pick.round!);
    // the state the corner step starts from, and the circle's arcs in it
    let before = stack.composed(level - 1).state;
    let found: CornerCase | null = null;
    for (const s of stack.build(level)) {
      const cs = HEX_TYPES.flatMap((T) => s.types[T].corners ?? []).flatMap((r) => r.cases).find((x) => x.circle && configName(x.config) === config);
      if (cs) { found = cs; break; }
      before = s.state;
    }
    if (!found) throw new Error(`level ${level}: no corner step takes off ${config}`);
    rows.push({ level, tiles: pick.tiles.toLocaleString('en-US'), before, cs: found });
  }
  if (!rows.length) throw new Error(`${name(c)}: no circle round a vertex to level ${top}`);
  const shots: Omit<Shot, 'box'>[] = rows.flatMap((r) => {
    const states = r.cs.config.map((y) => r.before[y.type]), lines = caseLines(states, r.cs), { maps } = vertexMaps(r.cs.config);
    const items = states.flatMap((b, i) => tile(b, maps[i], (low) => (lines[i].has(low) ? 'lit' : null), 'dim'));
    return [{ ms: 1600, items, note: `${levelName(r.level)}: ${r.tiles} tiles` }];
  });
  // the same three metatiles as the level two below
  const same = (a: (typeof rows)[number], b: (typeof rows)[number]): boolean => a.cs.config.every((y) => sameBorder(a.before[y.type], b.before[y.type]));
  return { shots: framed(shots), rows: rows.map((r, i) => ({ level: r.level, tiles: r.tiles, same: i > 0 && rows[i - 1].level === r.level - 2 && same(r, rows[i - 1]) })), config: config! };
}
