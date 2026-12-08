/** Messages between the Climb page and its worker (`climb.worker.ts`). */
import type { HexType } from '../../core';
import type { Fate } from '../../lib/hierarchy/fates';
import type { EndKind, LineAt } from '../../lib/hierarchy/graph';
import type { Column, PathStep, Pick, Tile } from './model';

/** The end of a path: a line of a level (its `low`) or a circuit closed there. */
export interface End { readonly level: number; readonly type: HexType; readonly closes: boolean; readonly index: number }

export type ToWorker =
  /** The combination, on its full metatiles or its depoked ones, with the circles round corners taken off if `corners`. */
  | { readonly type: 'combo'; readonly rule: readonly number[]; readonly combo: string; readonly depoked: boolean; readonly corners: boolean }
  /** Send the metatiles of every level up to `upTo`. */
  | { readonly type: 'build'; readonly upTo: number }
  /** Climb from `start` to level `top`; a newer climb replaces it. */
  | { readonly type: 'climb'; readonly id: number; readonly start: LineAt; readonly pick: Pick; readonly top: number }
  /** Whole path number `index` (decimal) of those through `end` that end in `kind` (`Climb.wholePath`), counted as the last `onward` sent was. */
  | { readonly type: 'path'; readonly id: number; readonly end: End; readonly index: string; readonly kind: EndKind }
  /** What a line is made of at the levels below it (`piecesBelow`). */
  | { readonly type: 'pieces'; readonly id: number; readonly line: LineAt }
  /** How many lines of the full metatile a depoked line is made of. */
  | { readonly type: 'full'; readonly line: LineAt };

/** Ways on from each line to an end of a kind, as decimal text: by level, then [line key, count] pairs. */
export type OnwardText = readonly (readonly [number, readonly (readonly [string, string])[]])[];

export type FromWorker =
  | { readonly type: 'tiles'; readonly combo: string; readonly depoked: boolean; readonly corners: boolean; readonly level: number; readonly tiles: readonly Tile[] }
  | { readonly type: 'column'; readonly id: number; readonly column: Column }
  /** The climb has reached `top`, or every path has closed (`done`). */
  | { readonly type: 'climbed'; readonly id: number; readonly top: number; readonly done: boolean; readonly fate: Fate | null }
  /** Once a climb has reached its top: ways on from each line, per kind of end; `never` and `sofar` only where the fates of the lines are known. */
  | { readonly type: 'onward'; readonly id: number; readonly top: number; readonly kinds: Partial<Record<EndKind, OnwardText>> }
  /** `steps`: the lines from the start up to the level below `last`, the end of the whole path, and the link out of each. */
  | { readonly type: 'path'; readonly id: number; readonly end: End; readonly index: string; readonly kind: EndKind; readonly steps: readonly PathStep[]; readonly last: End }
  | { readonly type: 'pieces'; readonly id: number; readonly line: LineAt; readonly levels: readonly { readonly level: number; readonly lines: readonly { readonly type: HexType; readonly low: number; readonly count: string }[] }[] }
  | { readonly type: 'full'; readonly line: LineAt; readonly lines: number }
  | { readonly type: 'error'; readonly message: string };
