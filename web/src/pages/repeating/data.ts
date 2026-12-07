/**
 * The precomputed sweep behind `repeating.html`
 * (circuit-classes/repeating-sweep.ts): every hexagon combination on the
 * Classifications page, classified by `classify`.
 */

import { leafOrder } from '../../core';

export interface PeriodLevel {
  readonly level: number;
  /** One per type, in `HEX_TYPES` order: crossings per edge, and each strand's ends as edge, crossing, edge, crossing. */
  readonly types: readonly { readonly perEdge: readonly number[]; readonly lines: readonly (readonly number[])[] }[];
}

export interface SettledData {
  readonly p: number;
  /** The level the period starts from: every level from here matches the one p levels up. */
  readonly from: number;
  /** Per type, in `HEX_TYPES` order: the earliest level from which its metatile matches the one p levels up. */
  readonly entry: readonly number[];
  /** Per type: 0 when its level-0 tile is in the cycle, else the first level from `from` to `from + p − 1` that matches it; null if none. */
  readonly back: readonly (number | null)[];
  /** The borders at `from` equal those at `from + p`, so every later level repeats. */
  readonly proved: boolean;
}

export interface RepeatingRow {
  readonly combo: string;
  readonly checked: number;
  /** Most crossings on one type's border at the deepest level checked. */
  readonly crossings: number;
  /** The same pairs between the same crossings. */
  readonly same: SettledData | null;
  /** The same lines after one of the hexagon's six reflections, or as they are. */
  readonly mirror: SettledData | null;
  /** The metatiles of levels 0 to the last level of the first period. */
  levels?: readonly PeriodLevel[];
}

/** Every type's level-0 tile comes back in the repeating levels. */
export const backToTiles = (x: SettledData | null): boolean => !!x && x.back.every((b) => b !== null);
/** Some type's level-0 tile comes back in the repeating levels. */
export const someBack = (x: SettledData | null): boolean => !!x && x.back.some((b) => b !== null);

export interface RepeatingRule {
  readonly rule: string;
  readonly total: number;
  readonly rows: readonly RepeatingRow[];
}

export interface RepeatingData {
  /** Every combination is checked to at least this level, and to n + spans·p for one that repeats from level n. */
  readonly minDepth: number;
  /** A combination with no period by this level is reported as not repeating. */
  readonly maxDepth: number;
  readonly spans: number;
  readonly rules: readonly RepeatingRule[];
}

/** A combination's digits with the type each one sets: they run in `leafOrder('hex')`, Delta first and Gamma last. */
export const digitsByType = (combo: string): { type: string; digit: string }[] => {
  const order = leafOrder('hex');
  return [...combo].map((digit, i) => ({ type: order[i], digit }));
};

export const dataUrl = (base: string): string => `${base.endsWith('/') ? base : `${base}/`}data/repeating/repeating.json`;

export async function loadRepeating(base: string, signal?: AbortSignal): Promise<RepeatingData> {
  const res = await fetch(dataUrl(base), { signal });
  if (!res.ok) throw new Error(`repeating.json: the server answered ${res.status}`);
  return (await res.json()) as RepeatingData;
}
