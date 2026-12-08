/**
 * Builds the full (raw) borders level by level, one type at a time, for the
 * Raw mode of the Meta (depoke) page's canvas when it is zoomed out past
 * what is built. It runs in a worker of its own, so the canvas stays usable,
 * and Cancel terminates it, so the work really stops.
 *
 * A level is built only if its crossings, worked out first from the
 * crossing counts alone (`rawCrossings`), are within `budget`.
 */
import { HEX_TYPES, type HexType } from '../../core';
import { baseState, stepType, type Border, type State } from '../period/period';
import { nextPerEdge } from './rawCounts';

export type ToRawBuild = { readonly type: 'build'; readonly rule: readonly number[]; readonly combo: string; readonly upTo: number; readonly budget: number };

export type FromRawBuild =
  /** Type `done` of 9 of `level` is built. */
  | { readonly type: 'progress'; readonly level: number; readonly done: number; readonly crossings: number }
  | { readonly type: 'level'; readonly level: number; readonly state: State }
  | { readonly type: 'done'; readonly upTo: number }
  /** Level `level` would have `crossings` crossings, more than the budget. */
  | { readonly type: 'too-large'; readonly level: number; readonly crossings: number }
  | { readonly type: 'error'; readonly message: string };

type Scope = { onmessage: ((e: MessageEvent<ToRawBuild>) => void) | null; postMessage(m: FromRawBuild): void };
const scope = globalThis as unknown as Scope;
const pause = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

scope.onmessage = async (e) => {
  const m = e.data;
  try {
    let state: State = baseState([...m.rule], [...m.combo].map(Number));
    scope.postMessage({ type: 'level', level: 0, state });
    for (let level = 1; level <= m.upTo; level++) {
      const per = nextPerEdge(state);
      const crossings = HEX_TYPES.reduce((n, T) => n + per[T].reduce((a, b) => a + b, 0), 0);
      if (crossings > m.budget) { scope.postMessage({ type: 'too-large', level, crossings }); return; }
      const next = {} as Record<HexType, Border>;
      for (let k = 0; k < HEX_TYPES.length; k++) {
        next[HEX_TYPES[k]] = stepType(state, HEX_TYPES[k]);
        scope.postMessage({ type: 'progress', level, done: k + 1, crossings });
        await pause();
      }
      state = next;
      scope.postMessage({ type: 'level', level, state });
    }
    scope.postMessage({ type: 'done', upTo: m.upTo });
  } catch (err) {
    scope.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
