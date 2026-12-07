/** Messages between the page and `meta.worker.ts`. */
import type { Pt } from '../scene';
import type { CachedMetatile, Instance, PackedMesh, Tracks } from './engine';

export type ToWorker =
  | { readonly type: 'init'; readonly rule: readonly number[]; readonly combo: string; readonly unit: number }
  /** The view: the level shown, the anchor's place on screen and the canvas size. Answered with meshes, instances and `ready` for that level and the ones either side. */
  | { readonly type: 'view'; readonly seq: number; readonly level: number; readonly offset: Pt; readonly width: number; readonly height: number; readonly unit: number; readonly straight: boolean }
  /** Anchor the camera on another point of the screen. */
  | { readonly type: 'anchor'; readonly id: number; readonly level: number; readonly offset: Pt; readonly next: Pt; readonly unit: number }
  | { readonly type: 'reset'; readonly id: number };

export type FromWorker =
  /** `anchor`: the last anchor or reset request answered; `ok` false if that point was out of reach and the anchor is unchanged. */
  | { readonly type: 'tracks'; readonly anchor: number; readonly ok: boolean; readonly tracks: Tracks }
  | { readonly type: 'mesh'; readonly level: number; readonly mesh: PackedMesh }
  /** The supertiles of a level: `keep` is every key to draw, `add` those the page does not have yet. */
  | { readonly type: 'instances'; readonly level: number; readonly keep: readonly string[]; readonly add: readonly Instance[]; readonly ms: number }
  | { readonly type: 'ready'; readonly level: number; readonly seq: number }
  | { readonly type: 'cache'; readonly items: readonly CachedMetatile[] }
  | { readonly type: 'idle'; readonly seq: number }
  | { readonly type: 'error'; readonly error: string };
