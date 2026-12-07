/** Messages between the page and `meta.worker.ts`. */
import type { Pt } from '../scene';
import type { CachedMetatile, Instance, PackedMesh, Tracks } from './engine';

export type ToWorker =
  | { readonly type: 'init'; readonly rule: readonly number[]; readonly combo: string; readonly unit: number }
  /** The view: the level shown, the anchor's place on screen and the canvas size. Answered with meshes, instances and `ready` for that level and the ones either side. */
  | { readonly type: 'view'; readonly seq: number; readonly level: number; readonly offset: Pt; readonly width: number; readonly height: number; readonly unit: number; readonly plain: boolean }
  /** Anchor the camera on another point of the screen. */
  | { readonly type: 'anchor'; readonly id: number; readonly level: number; readonly offset: Pt; readonly next: Pt; readonly unit: number }
  | { readonly type: 'reset'; readonly id: number };

export type FromWorker =
  /** `anchor`: the last anchor or reset request answered; `ok` false if that point was out of reach and the anchor is unchanged. */
  | { readonly type: 'tracks'; readonly anchor: number; readonly ok: boolean; readonly tracks: Tracks }
  | { readonly type: 'mesh'; readonly level: number; readonly mesh: PackedMesh }
  /**
   * Supertiles of a level, sent a few hundred at a time, nearest the view's
   * centre first. `keep`, on the first message for a view, is every key to
   * go on drawing (null: all the page has); `add` are new ones; `total` is
   * how many the view takes in all.
   */
  | { readonly type: 'instances'; readonly level: number; readonly keep: readonly string[] | null; readonly add: readonly Instance[]; readonly total: number; readonly ms: number }
  /**
   * The root has moved: every coordinate the page holds is in an old frame.
   * The tracks and, for each level the page has, all its supertiles, to be
   * taken in together so that no frame mixes the two.
   */
  | { readonly type: 'rebase'; readonly anchor: number; readonly tracks: Tracks; readonly levels: readonly { readonly level: number; readonly keep: readonly string[]; readonly add: readonly Instance[] }[] }
  | { readonly type: 'ready'; readonly level: number; readonly seq: number }
  | { readonly type: 'cache'; readonly items: readonly CachedMetatile[] }
  | { readonly type: 'idle'; readonly seq: number }
  | { readonly type: 'error'; readonly error: string };
