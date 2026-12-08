/** Messages between the Climb page and its worker (`climb.worker.ts`). */
import type { HexType } from '../../core';
import type { Fate } from '../../lib/hierarchy/fates';
import type { LineAt } from '../../lib/hierarchy/graph';
import type { Column, PathStep, Pick, Supertile, Tile } from './model';

/** The end of a path: a line of a level (its `low`) or a circuit closed there. */
export interface End { readonly level: number; readonly type: HexType; readonly closes: boolean; readonly index: number }

export type ToWorker =
  | { readonly type: 'combo'; readonly rule: readonly number[]; readonly combo: string }
  /** Send the metatiles of every level up to `upTo`. */
  | { readonly type: 'build'; readonly upTo: number }
  /** Climb from `start` to level `top`; a newer climb replaces it. */
  | { readonly type: 'climb'; readonly id: number; readonly start: LineAt; readonly pick: Pick; readonly top: number }
  /** Path number `index` (decimal) of the current climb to `end`. */
  | { readonly type: 'path'; readonly id: number; readonly end: End; readonly index: string }
  | { readonly type: 'supertile'; readonly id: number; readonly level: number; readonly parent: HexType; readonly end: { readonly closes: boolean; readonly index: number }; readonly from: { readonly slot: number; readonly low: number } | null; readonly unit: number };

export type FromWorker =
  | { readonly type: 'tiles'; readonly combo: string; readonly level: number; readonly tiles: readonly Tile[] }
  | { readonly type: 'column'; readonly id: number; readonly column: Column }
  /** The climb has reached `top`, or every path has closed (`done`). */
  | { readonly type: 'climbed'; readonly id: number; readonly top: number; readonly done: boolean; readonly fate: Fate | null }
  | { readonly type: 'path'; readonly id: number; readonly end: End; readonly index: string; readonly steps: readonly PathStep[] }
  | { readonly type: 'supertile'; readonly id: number; readonly supertile: Supertile }
  | { readonly type: 'error'; readonly message: string };
