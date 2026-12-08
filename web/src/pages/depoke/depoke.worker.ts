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
 */
import { HEX_TYPES, type HexType } from '../../core';
import { Borders } from '../../lib/hierarchy/borders';
import { depokeSteps, depokedBuild, depokedLevels, depokedState, type ReduceOptions } from '../../lib/hierarchy/depoke';
import { sameBorder, type Border, type State } from '../period/period';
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

export type ToWorker =
  /** `mismatchAt`: a test hook; the check at that level is made against a spoiled copy. */
  | { readonly type: 'combo'; readonly rule: string; readonly combo: string; readonly corners: boolean; readonly mismatchAt?: number }
  /** Send the steps of every level up to `upTo`. */
  | { readonly type: 'build'; readonly upTo: number };

export type FromWorker =
  | { readonly type: 'run'; readonly rule: string; readonly combo: string; readonly corners: boolean; readonly level: number; readonly run: LevelRun; readonly ms: number; readonly checked: boolean }
  | { readonly type: 'mismatch'; readonly rule: string; readonly combo: string; readonly corners: boolean; readonly mismatch: Mismatch }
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

scope.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'combo') { choice = { rule: m.rule, combo: m.combo, corners: m.corners, opts: m.corners ? { corners: 'circles' } : {}, mismatchAt: m.mismatchAt ?? -1, borders: new Borders([...m.rule].map(Number), m.combo) }; sent = -1; want = -1; }
  else { want = Math.max(want, m.upTo); void build(); }
};
