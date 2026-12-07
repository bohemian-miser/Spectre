/**
 * The page's side of the camera. Inside one level the module's `resolve` is
 * a line in t: the anchor's material point p goes to p + (q − p)·t, and the
 * view's centre is that less the anchor's offset on screen. The worker sends
 * p and q per level (`Track`); this is the same arithmetic as `scene.ts`, so
 * the result is the module's camera bit for bit.
 */
import type { Camera, Pt } from '../scene';
import { SCALE } from '../shape';
import type { Track } from './engine';

export function resolveTrack(track: Track, level: number, offset: Pt, unit: number): Camera {
  const t = Math.max(0, level - track.level);
  const s = unit * Math.pow(SCALE, -t);
  const { p, q } = track;
  const x = t === 0 ? p.x : p.x + (q.x - p.x) * t, y = t === 0 ? p.y : p.y + (q.y - p.y) * t;
  return { level, x: x - offset.x / s, y: y - offset.y / s };
}

/** Level change for a wheel movement: the Explorer's zoom per pixel, in levels (a level is a zoom of SCALE). */
export const LEVELS_PER_WHEEL_PIXEL = Math.log(1.0015) / Math.log(SCALE);
