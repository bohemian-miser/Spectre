/**
 * The Meta (depoke) page's worker: the steps of every level
 * (`lib/hierarchy/depoke.ts`), one level at a time, so the page's thread
 * only draws.
 *
 * A level whose full metatiles have at most `RAW_BUDGET` crossings (counted
 * from the crossing counts alone, `rawCrossings`) is stepped from them, and
 * its stable metatiles are checked against the ones built from the depoked
 * level below: the two must agree. Above that the level is stepped from the
 * depoked level below (`depokedBuild`), and nothing full is built.
 *
 * With `corners` every level is built with the corner circles taken off as
 * well (`ReduceOptions`).
 *
 * On request it also gives the circuits closing at a level of the depoked
 * build (`catalogue.ts`, `circuitsAt`), a drawing of each tile count from the
 * renormalisation (`circuitsGallery/gallery.ts`) and a line of each for
 * circuit.html (`findRef`).
 */
import { HEX_TYPES, type HexType } from '../../core';
import { Borders } from '../../lib/hierarchy/borders';
import { depokeSteps, depokedBuild, depokedLevels, depokedState, type ReduceOptions } from '../../lib/hierarchy/depoke';
import { sameBorder, type Border, type State } from '../period/period';
import { catalogue, circuitsAt, classCount, type Catalogue } from '../../lib/hierarchy/catalogue';
import type { CircuitRef } from '../../lib/hierarchy/expandCircuit';
import { drawCounts, findRef, nearShapes, shapesBuild, type Shape } from '../circuitsGallery/gallery';
import type { CircuitShapes } from '../shapes/circuitShapes';
import type { LevelRun } from './model';
import { rawCrossings } from './rawCounts';

/**
 * Most crossings of a level's full metatiles, all types together, stepped
 * from the full metatiles. Every step keeps its metatiles (12 bytes a
 * crossing), so a level of this size holds some tens of megabytes; on
 * 258 · 001010110 it is levels 0 to 7.
 */
export const RAW_BUDGET = 1_000_000;

/** A level whose stable metatiles from the full ones and from the depoked level below differ. */
export interface Mismatch {
  readonly level: number;
  readonly types: readonly { readonly type: HexType; readonly fromRaw: Border; readonly fromBelow: Border }[];
  /** Pairs taken off at each step from the full metatiles, every type together. */
  readonly steps: readonly number[];
}

/** The highest level of the renormalisation drawings are taken from. */
export const DRAW_LEVEL = 6;

/** A circuit closing at a level: its tiles, and the count whose drawing stands for it. */
export interface ClosedCircuit {
  readonly tiles: string;
  /**
   * Its own count, or when that has no drawing (above `DRAW_LEVEL`, or not
   * found in the renormalisation) its class's count (`catalogue.ts`) at the
   * highest level below that has one: a class closes once a period, from the
   * same lines of the same metatiles.
   */
  readonly drawn: string;
}

export type ClosedRef = Omit<CircuitRef, 'rule' | 'combo'>;

export type ToWorker =
  /** `mismatchAt`: a test hook; the check at that level is made against a spoiled copy. */
  | { readonly type: 'combo'; readonly rule: string; readonly combo: string; readonly corners: boolean; readonly mismatchAt?: number }
  /** Send the steps of every level up to `upTo`. */
  | { readonly type: 'build'; readonly upTo: number }
  /** Send the circuits closing at `level`, then their drawings and lines. */
  | { readonly type: 'closed'; readonly level: number };

export type FromWorker =
  | { readonly type: 'run'; readonly rule: string; readonly combo: string; readonly corners: boolean; readonly level: number; readonly run: LevelRun; readonly ms: number; readonly checked: boolean }
  | { readonly type: 'mismatch'; readonly rule: string; readonly combo: string; readonly corners: boolean; readonly mismatch: Mismatch }
  | { readonly type: 'closed'; readonly rule: string; readonly combo: string; readonly corners: boolean; readonly level: number; readonly circuits: readonly ClosedCircuit[] }
  /** Drawings of counts not drawn before, and the pairs of drawn counts whose outlines are near (`nearShapes`) that take in one of them. */
  | { readonly type: 'shapes'; readonly rule: string; readonly combo: string; readonly corners: boolean; readonly shapes: Record<string, Shape>; readonly near: [string, string, number][] }
  | { readonly type: 'refs'; readonly rule: string; readonly combo: string; readonly corners: boolean; readonly refs: Record<string, ClosedRef> }
  | { readonly type: 'error'; readonly message: string };

type Scope = { onmessage: ((e: MessageEvent<ToWorker>) => void) | null; postMessage(m: FromWorker): void };
const scope = globalThis as unknown as Scope;
const pause = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

let choice: { rule: string; combo: string; corners: boolean; opts: ReduceOptions; mismatchAt: number; borders: Borders } | null = null;
let sent = -1;
let want = -1;
let building = false;

const byType = <X>(f: (T: HexType) => X): Record<HexType, X> => Object.fromEntries(HEX_TYPES.map((T) => [T, f(T)])) as Record<HexType, X>;

/** A copy with the first two crossings' mates swapped, for the test hook. */
function spoiled(b: Border): Border {
  const mate = Int32Array.from(b.mate);
  if (mate.length >= 4) { const a = mate[0], c = mate[2]; mate[0] = c; mate[c] = 0; mate[2] = a; mate[a] = 2; }
  return { ...b, mate };
}

async function build(): Promise<void> {
  if (building) return;
  building = true;
  try {
    while (choice && sent < want) {
      const c = choice, level = sent + 1, started = performance.now();
      const rule = [...c.rule].map(Number);
      let run: LevelRun, checked = false;
      if (rawCrossings(c.borders.state(0), `${c.rule}|${c.combo}`, level) <= RAW_BUDGET) {
        const raw = c.borders.state(level);
        const steps = byType((T) => depokeSteps(rule, c.combo, level, T, c.opts));
        run = { from: 'raw', raw: byType((T) => raw[T]), steps };
        // the stable metatiles from the full ones and from the depoked level below must agree
        const below: State = depokedState(rule, c.combo, level, c.opts);
        const last = (T: HexType): Border => (steps[T].length ? steps[T][steps[T].length - 1].state : raw[T]);
        const types = HEX_TYPES.flatMap((T) => {
          const other = level === c.mismatchAt ? spoiled(below[T]) : below[T];
          return sameBorder(last(T), other) ? [] : [{ type: T, fromRaw: last(T), fromBelow: other }];
        });
        checked = true;
        if (types.length) scope.postMessage({ type: 'mismatch', rule: c.rule, combo: c.combo, corners: c.corners, mismatch: { level, types, steps: steps[HEX_TYPES[0]].map((_, k) => HEX_TYPES.reduce((n, T) => n + (steps[T][k]?.removed.length ?? 0) + (steps[T][k]?.corners?.length ?? 0), 0)) } });
      } else {
        const whole = depokedBuild(rule, c.combo, level, c.opts);
        const composed = depokedLevels(rule, c.combo, c.opts).composed(level - 1).state;
        run = { from: 'below', raw: byType((T) => composed[T]), steps: byType((T) => whole.map((s) => s.types[T])) };
      }
      if (c !== choice) continue;
      scope.postMessage({ type: 'run', rule: c.rule, combo: c.combo, corners: c.corners, level, run, ms: performance.now() - started, checked });
      sent = level;
      await pause();
    }
  } catch (e) {
    scope.postMessage({ type: 'error', message: e instanceof Error ? e.message : String(e) });
  } finally { building = false; }
}

/** The circuits side of a combination: the depoked build, the renormalisation drawn from, and what has been drawn and looked for. */
let closed: { borders: Borders; cs: CircuitShapes | null; cat?: Catalogue | null; shapes: Record<string, Shape>; tried: Set<string>; refs: Set<string> } | null = null;

/**
 * Counts that can stand for circuit i of those closing at `level` in a
 * drawing, best first: its class's counts (`catalogue.ts`) at this level and
 * a period at a time below, from `DRAW_LEVEL` down. Empty if the levels do
 * not repeat or the circuit closes before they do.
 */
function classCounts(cl: NonNullable<typeof closed>, level: number, i: number): string[] {
  if (cl.cat === undefined) {
    for (let l = 0; !cl.borders.repeat() && l <= 40; l++) cl.borders.state(l);
    cl.cat = catalogue(cl.borders);
  }
  const cat = cl.cat;
  if (!cat || level <= cat.start) return [];
  const first = cat.start + 1 + ((level - cat.start - 1) % cat.period);
  const cls = cat.classes.filter((x) => x.first === first)[i];
  if (!cls) return [];
  const out: string[] = [];
  for (let j = Math.floor((Math.min(level, DRAW_LEVEL) - cls.first) / cat.period); j >= 0; j--) out.push(String(classCount(cat, cls, j)));
  return out;
}

function closedAt(level: number): void {
  const c = choice;
  if (!c) return;
  const at = { rule: c.rule, combo: c.combo, corners: c.corners };
  const cl = closed ??= { borders: new Borders([...c.rule].map(Number), c.combo, { depoked: true, ...c.opts }), cs: null, shapes: {}, tried: new Set(), refs: new Set() };
  const found = circuitsAt(cl.borders, level);
  const own = found.map((x) => String(x.tiles));
  /** Drawings of the counts not looked for yet; a circuit born in the type the circuit closes in is preferred. */
  const fresh: Record<string, Shape> = {};
  const draw = (counts: readonly string[], prefer: ReadonlyMap<string, { type: HexType; level: number }>): void => {
    const want = [...new Set(counts)].filter((n) => !cl.tried.has(n));
    if (!want.length) return;
    want.forEach((n) => cl.tried.add(n));
    Object.assign(fresh, drawCounts(cl.cs ??= shapesBuild(c.rule, c.combo), want, prefer, { maxLevel: DRAW_LEVEL }));
    Object.assign(cl.shapes, fresh);
  };
  if (level <= DRAW_LEVEL) draw(own, new Map(found.flatMap((x, i) => (x.kind === 'inside' ? [[own[i], { type: x.type, level }] as const] : []))));
  // a count not drawn is drawn as its class at a level below
  const stand = own.map((n, i) => (cl.shapes[n] ? [n] : classCounts(cl, level, i)));
  draw(stand.flat(), new Map());
  const circuits = own.map((tiles, i): ClosedCircuit => ({ tiles, drawn: stand[i].find((n) => cl.shapes[n]) ?? tiles }));
  scope.postMessage({ type: 'closed', ...at, level, circuits });
  if (Object.keys(fresh).length) scope.postMessage({ type: 'shapes', ...at, shapes: fresh, near: nearShapes(cl.shapes, undefined, new Set(Object.keys(fresh))) });
  if (level < 1) return;
  const refs: Record<string, ClosedRef> = {};
  for (const n of new Set(own)) {
    if (cl.refs.has(n)) continue;
    cl.refs.add(n);
    try {
      const ref = findRef(c.rule, c.combo, level, n, 400, c.corners);
      if (ref) refs[n] = ref;
    } catch {
      // no line found: the entry has no link
    }
  }
  if (Object.keys(refs).length) scope.postMessage({ type: 'refs', ...at, refs });
}

scope.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'closed') {
    try { closedAt(m.level); } catch (err) { scope.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) }); }
  } else if (m.type === 'combo') { closed = null; choice = { rule: m.rule, combo: m.combo, corners: m.corners, opts: m.corners ? { corners: 'circles' } : {}, mismatchAt: m.mismatchAt ?? -1, borders: new Borders([...m.rule].map(Number), m.combo) }; sent = -1; want = -1; }
  else { want = Math.max(want, m.upTo); void build(); }
};
