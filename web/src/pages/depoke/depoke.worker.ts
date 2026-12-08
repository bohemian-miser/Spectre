/**
 * The Meta (depoke) page's worker: the steps of every level
 * (`lib/hierarchy/depoke.ts`), one level at a time, so the page's thread
 * only draws.
 */
import { HEX_TYPES, type HexType } from '../../core';
import { Borders } from '../../lib/hierarchy/borders';
import { depokeSteps, type DepokeIteration } from '../../lib/hierarchy/depoke';
import type { Border } from '../period/period';
import type { LevelRun } from './model';

export type ToWorker =
  | { readonly type: 'combo'; readonly rule: string; readonly combo: string }
  /** Send the steps of every level up to `upTo`. */
  | { readonly type: 'build'; readonly upTo: number };

export type FromWorker =
  | { readonly type: 'run'; readonly rule: string; readonly combo: string; readonly level: number; readonly run: LevelRun; readonly ms: number }
  | { readonly type: 'error'; readonly message: string };

type Scope = { onmessage: ((e: MessageEvent<ToWorker>) => void) | null; postMessage(m: FromWorker): void };
const scope = globalThis as unknown as Scope;
const pause = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

let choice: { rule: string; combo: string; borders: Borders } | null = null;
let sent = -1;
let want = -1;
let building = false;

async function build(): Promise<void> {
  if (building) return;
  building = true;
  try {
    while (choice && sent < want) {
      const c = choice, level = sent + 1, started = performance.now();
      const rule = [...c.rule].map(Number), raw = c.borders.state(level);
      const run: LevelRun = {
        raw: Object.fromEntries(HEX_TYPES.map((T) => [T, raw[T]])) as Record<HexType, Border>,
        steps: Object.fromEntries(HEX_TYPES.map((T) => [T, depokeSteps(rule, c.combo, level, T)])) as Record<HexType, DepokeIteration[]>,
      };
      if (c !== choice) continue;
      scope.postMessage({ type: 'run', rule: c.rule, combo: c.combo, level, run, ms: performance.now() - started });
      sent = level;
      await pause();
    }
  } catch (e) {
    scope.postMessage({ type: 'error', message: e instanceof Error ? e.message : String(e) });
  } finally { building = false; }
}

scope.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'combo') { choice = { rule: m.rule, combo: m.combo, borders: new Borders([...m.rule].map(Number), m.combo) }; sent = -1; want = -1; }
  else { want = Math.max(want, m.upTo); void build(); }
};
