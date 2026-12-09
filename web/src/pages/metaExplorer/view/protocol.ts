/** Messages between the page and `meta.worker.ts`. */
import type { Pt } from '../scene';
import type { HexType, WorldChain } from '../../../core';
import type { State } from '../../period/period';
import type { ChainSpec } from '../address';
import type { DepokeStep } from '../depokeStep';
import type { TrailStatus } from '../follow';
import type { CachedMetatile, CircuitStat, Focus, Instance, PackedMesh, Recoloured, Tracks } from './engine';
import type { TrailLevel } from './followEngine';

export type ToWorker =
  /** The next step of depoking from `at`, drawn on the level-`level` supertiles the page holds (`MetaEngine.stepOverlay`). Answered with `stepOverlay`. */
  | { readonly type: 'stepOverlay'; readonly id: number; readonly level: number; readonly at: DepokeStep; readonly waits?: boolean }
  /** The page has dropped these levels: the worker forgets what it sent of them. `n` counts the page's drops. */
  | { readonly type: 'dropped'; readonly levels: readonly number[]; readonly n: number }
  | { readonly type: 'init'; readonly rule: readonly number[]; readonly combo: string; readonly unit: number; readonly chain?: ChainSpec; readonly focus?: Focus; readonly depoke?: boolean; readonly corners?: boolean }
  /** Light a line of the chain and the lines it is made of (`ChainLine`), as the trail; null clears it. Answered with `trail`. */
  | { readonly type: 'light'; readonly line: ChainLine | null }
  /** The view: the level shown, the anchor's place on screen and the canvas size. Answered with meshes, instances and `ready` for that level and the ones either side. */
  | { readonly type: 'view'; readonly seq: number; readonly level: number; readonly offset: Pt; readonly width: number; readonly height: number; readonly unit: number; readonly plain: boolean; readonly straight: boolean; readonly depoke: boolean; readonly depokeStep?: DepokeStep; readonly corners?: boolean }
  /** Anchor the camera on another point of the screen. */
  | { readonly type: 'anchor'; readonly id: number; readonly level: number; readonly offset: Pt; readonly next: Pt; readonly unit: number }
  | { readonly type: 'reset'; readonly id: number }
  /** Start a trail at point index `f` of a strand or closed circuit of the supertile `key` of the morph of `level`. */
  | { readonly type: 'pick'; readonly level: number; readonly key: string; readonly loop: boolean; readonly index: number; readonly f: number }
  /** Walk the trail's head on by `amount` lines of a level, keeping `hold` lines behind it (null: all). Answered with `trail`. */
  | { readonly type: 'walk'; readonly seq: number; readonly level: number; readonly amount: number; readonly hold: number | null }
  | { readonly type: 'clearTrail' }
  /** Where the view is, for a link to the Explorer: the camera as in `view`. Answered with `where`. */
  | { readonly type: 'where'; readonly id: number; readonly level: number; readonly offset: Pt; readonly unit: number }
  /** What the worker holds of the borders. Answered with `held`. */
  | { readonly type: 'held'; readonly id: number }
  /** Full borders built elsewhere, level 0 on: the worker takes the levels it has not built. */
  | { readonly type: 'raw'; readonly states: readonly State[] }
  /** The lines of the cached metatiles the trail passes through. Answered with `lit`. */
  | { readonly type: 'lit'; readonly id: number };

/**
 * A line of the chain's level-`top` supertile (its lower border position
 * `index`), or circuit `index` of those closing inside it (`closes`), lit
 * down to its level-`from` lines; the chain's level-`from` line `mark` (by
 * its lower border position) is drawn wider.
 */
export interface ChainLine { readonly top: number; readonly closes: boolean; readonly index: number; readonly from: number; readonly mark: number }

/** The lines of the level-`level` metatile of a type that the trail passes through, each by its lower border position. */
export interface CacheLit { readonly level: number; readonly type: HexType; readonly lows: readonly number[] }

/** The trail as far as it has been walked, over the levels the page holds, in those levels' frames. */
export type TrailMessage = { readonly type: 'trail'; readonly id: number; readonly walk: number; readonly status: TrailStatus; readonly lines: number; readonly tau: readonly [number, number]; readonly mark: readonly [number, number] | null; readonly circuit: CircuitStat | null; readonly levels: readonly TrailLevel[] };

export type FromWorker =
  /** The step asked for, in the trail's form, in the level's frame. */
  | { readonly type: 'stepOverlay'; readonly id: number; readonly level: number; readonly verts: Float32Array }
  /** `anchor`: the last anchor or reset request answered; `ok` false if that point was out of reach and the anchor is unchanged. */
  | { readonly type: 'tracks'; readonly anchor: number; readonly ok: boolean; readonly tracks: Tracks }
  | { readonly type: 'mesh'; readonly level: number; readonly mesh: PackedMesh; readonly drops: number }
  /**
   * Supertiles of a level, sent a few hundred at a time, nearest the view's
   * centre first. `keep`, on the first message for a view, is every key to
   * go on drawing (null: all the page has); `add` are new ones; `total` is
   * how many the view takes in all.
   */
  | { readonly type: 'instances'; readonly level: number; readonly keep: readonly string[] | null; readonly add: readonly Instance[]; readonly total: number; readonly ms: number; readonly drops: number }
  /**
   * The root has moved: every coordinate the page holds is in an old frame.
   * The tracks and, for each level the page has, all its supertiles, to be
   * taken in together so that no frame mixes the two; with them the trail,
   * which is drawn in the same frames.
   */
  | { readonly type: 'rebase'; readonly anchor: number; readonly tracks: Tracks; readonly levels: readonly { readonly level: number; readonly keep: readonly string[]; readonly add: readonly Instance[] }[]; readonly trail: TrailMessage | null; readonly drops: number }
  /** Strands worked out since the last message: the supertiles whose colours changed, and how many strands are still being walked. */
  | { readonly type: 'colours'; readonly list: readonly Recoloured[]; readonly waiting: number }
  | { readonly type: 'ready'; readonly level: number; readonly seq: number; readonly drops: number }
  | { readonly type: 'cache'; readonly items: readonly CachedMetatile[] }
  | { readonly type: 'idle'; readonly seq: number }
  /** The trail over the supertiles the page holds, for the level shown and those either side; `walk` is the last walk answered. `id` 0: no trail. */
  | TrailMessage
  /**
   * `view`: a tile under the middle of the view as an Explorer world (`exact` false: a tile of the supertile there, not the one under the middle);
   * null if out of reach. `trace`: the tile the trail starts on as a world, and the Explorer's trace seed in it; null with no trail.
   */
  | { readonly type: 'where'; readonly id: number; readonly view: { readonly chain: WorldChain; readonly exact: boolean } | null; readonly trace: { readonly chain: WorldChain; readonly seed: readonly [number, number, number, number] } | null }
  /** `trail`: the id of the trail the lines are of, 0 with no trail. */
  | { readonly type: 'lit'; readonly id: number; readonly trail: number; readonly lines: readonly CacheLit[] }
  | { readonly type: 'error'; readonly error: string }
  /** `raw`: levels of full borders built and their crossings in all; `depoked`: levels of depoked borders built. */
  | { readonly type: 'held'; readonly id: number; readonly raw: number; readonly rawCrossings: number; readonly depoked: number };
