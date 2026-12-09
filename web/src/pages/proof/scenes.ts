/**
 * The Proof page's films, each made from the library on a real combination
 * (`film.ts` says what a film is). The examples are found here, not
 * written in: each builder searches the combination it is given for the
 * first case of its kind and throws if there is none.
 *
 *  - `depokeFilm`: a pair taken off, against every neighbour that can lie across it.
 *  - `cornerFilm`, `vertexFilm`: a circle round a vertex, in each configuration of its class.
 *  - `commuteFilms`: reduce then build up, against build up then reduce.
 *  - `insideFilm`, `acrossFilm`: a circuit closing inside a supertile, and across an edge.
 *  - `keptFilm`, `cornerLoopFilm`: a circle at only some configurations of its class, and a corner-loop.
 *  - `climbFilm`: a line's way up the hierarchy, link by link.
 *  - `catalogueFilm`: one circle at the levels where the metatiles repeat.
 */
import { HEX_TYPES, type HexType } from '../../core';
import { Borders } from '../../lib/hierarchy/borders';
import type { Link } from '../../lib/hierarchy/climb';
import { cornerArcs, cornerClasses, configName, rings, type CornerCase, type VertexConfig } from '../../lib/hierarchy/corners';
import { depokeSteps, depokedBuild, depokedLevels, depokedState, type DepokeIteration, type ReduceOptions } from '../../lib/hierarchy/depoke';
import { inspectEdge } from '../../lib/hierarchy/edgeInspect';
import { Fates } from '../../lib/hierarchy/fates';
import { stepsUp, type LineAt, type Step } from '../../lib/hierarchy/graph';
import { drawMetatile, sidePoint } from '../../lib/hierarchy/metatileDrawing';
import { depokedCircuits } from '../../lib/hierarchy/tileCount';
import { POINTS, across, cornerPoint, drawnOf, offsetsOf, tween } from '../depoke/model';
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

/** One step of a type's reduction as a morph, placed by `f`. Lines in `track` are lit and followed; the rest show the change when `changes`. */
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

/** The steps of a type's reduction as shots, from `start`, placed by `f`, with an outline. */
function stepShots(start: Border, its: readonly DepokeIteration[], f: Map2, track: ReadonlySet<number>, changes: boolean, ms: number, note?: string): { shots: Omit<Shot, 'box'>[]; end: Border; track: Set<number>; ended: boolean } {
  const shots: Omit<Shot, 'box'>[] = [];
  let cur = start, lit = new Set(track), ended = false;
  for (const it of its) {
    if (it.removed.length === 0 && !(it.corners?.length)) { cur = it.state; continue; }
    const s = stepItems(cur, it, f, lit, changes);
    shots.push({ ms, items: [hexItem(f), ...s.items], note });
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

/** A pair every neighbour turns back at, taken off: each neighbour glued on in turn, then the step. */
export function depokeFilm(c: Combo, level: number): Film & { type: HexType; edge: number } {
  const raw = new Borders(c.rule, c.combo).state(level);
  let best: { T: HexType; k: number } | null = null;
  for (const T of HEX_TYPES) {
    const st = depokeSteps(c.rule, c.combo, level, T);
    st[0]?.removed.forEach((r, k) => { if (r.kind === 'join' && (!best || r.cases.length > depokeSteps(c.rule, c.combo, level, best.T)[0].removed[best.k].cases.length)) best = { T, k }; });
  }
  if (!best) throw new Error(`${name(c)} ${levelName(level)}: no pair is taken off as a join`);
  const { T, k } = best as { T: HexType; k: number };
  const it = depokeSteps(c.rule, c.combo, level, T)[0], pair = it.removed[k], b = raw[T];
  const mine = new Set(pair.lines);
  const inkT = (low: number): Ink | null => (mine.has(low) ? 'lit' : null);
  const shots: Omit<Shot, 'box'>[] = [{ ms: 1300, items: tile(b, ident, inkT), note: `${T}: these two lines cross side ${pair.edge}` }];
  const [nx, ny] = outward(pair.edge);
  for (const cs of pair.cases) {
    const U = raw[cs.type], p = offsetsOf(U.perEdge)[cs.edge] + cs.i, turn = lowAt(U, p);
    const glued = across(pair.edge, cs.edge), away = after(shift(nx * 0.9, ny * 0.9), glued);
    const theirs = tile(U, ident, (low) => (low === turn ? 'warn' : null), 'dim');
    const note = `${cs.type} across side ${pair.edge}: it turns back`;
    const slide: Omit<Shot, 'box'> = { ms: 700, items: [...tile(b, ident, inkT), ...sliding(theirs, away, glued)], note };
    shots.push(slide, { ...hold({ ...slide, box: [0, 0, 1, 1] }, 1000), note }, { ms: 500, items: [...tile(b, ident, inkT), ...sliding(theirs, glued, away)], note });
  }
  const s = stepItems(b, it, ident, new Set(), true);
  const step: Omit<Shot, 'box'> = { ms: 1500, items: [hexItem(ident), ...s.items], note: 'every neighbour turns back: the turn comes off, the two lines join' };
  shots.push(step, { ...hold({ ...step, box: [0, 0, 1, 1] }, 1300) });
  return { shots: framed(shots), type: T, edge: pair.edge };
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

/** Every configuration of the class of the first circle a corner step takes off, its arcs lit; then the arcs go. `most` configurations at most. */
export function cornerFilm(c: Combo, level: number, most = 4): Film & { configs: string[] } {
  const at = cornerStepAt(c, level);
  if (!at) throw new Error(`${name(c)} ${levelName(level)}: no corner step`);
  const first = HEX_TYPES.flatMap((T) => at.its[T].corners ?? [])[0];
  const seen = new Map<string, CornerCase>();
  for (const cs of first.cases) if (!seen.has(configName(cs.config))) seen.set(configName(cs.config), cs);
  const cases = [...seen.values()].slice(0, most);
  const shots: Omit<Shot, 'box'>[] = [];
  for (const cs of cases) {
    const states = cs.config.map((y) => at.before[y.type]), lines = caseLines(states, cs);
    shots.push(...vertexShots(states, cs.config, (i, low) => (lines[i].has(low) ? 'lit' : null), configName(cs.config)));
  }
  // the arcs go: each metatile's step, at the first configuration
  const cs = cases[0], { maps } = vertexMaps(cs.config), lines = caseLines(cs.config.map((y) => at.before[y.type]), cs);
  const go = cs.config.flatMap((y, i) => stepItems(at.before[y.type], at.its[y.type], maps[i], lines[i], false).items);
  const gone: Omit<Shot, 'box'> = { ms: 1300, items: [...maps.map((f) => hexItem(f)), ...go], note: 'closed at every configuration: taken off' };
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

/** A poke round a vertex: two of the three metatiles have the arc and the third goes round through them. */
export function cornerLoopFilm(c: Combo, top = 6): (Film & { level: number; config: string }) | null {
  for (let level = 0; level <= top; level++) {
    const s = depokedState(c.rule, c.combo, level, { corners: 'circles' });
    for (const r of rings(s, { joins: true })) for (const cs of r.cases) {
      if (cs.arcs.filter(Boolean).length !== 2) continue;
      const states = cs.config.map((y) => s[y.type]), lines = caseLines(states, cs);
      const shots = vertexShots(states, cs.config, (i, low) => (lines[i].has(low) ? (cs.arcs[i] ? 'lit' : 'lit2') : null), `${configName(cs.config)}: two arcs, the third goes round them`, 1800);
      return { shots: framed(shots), level, config: configName(cs.config) };
    }
  }
  return null;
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
    const items = kids.flatMap((k) => {
      const st = childSteps[k.type], before = s === 0 ? raw.state(n)[k.type] : st[Math.min(s, st.length) - 1].state;
      return s < st.length ? [hexItem(k.f, 'hex-dim'), ...stepItems(before, st[s], k.f, new Set(), true).items] : tile(before, k.f).map(dimHex);
    });
    left.push({ ms: 1200, items, note: 'reduce' });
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
