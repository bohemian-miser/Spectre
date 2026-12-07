/**
 * The page's side of the camera. Inside one level the module's `resolve` is
 * a line in t: the anchor's material point p goes to p + (q − p)·t, and the
 * view's centre is that less the anchor's offset on screen. The worker sends
 * p and q per level (`Track`); this is the same arithmetic as `scene.ts`, so
 * the result is the module's camera bit for bit.
 *
 * Each level has its own frame, and the frame one level up is turned
 * against the one below by the angle of `sim` (about 6°, plus sixths of a
 * turn). For the picture to stay still at a level switch the view is drawn
 * turned by the sum of those angles up to its level (`Track.turn`), and the
 * anchor's place on screen is given to the module in the frame's axes.
 */
import type { Camera, Pt } from '../scene';
import { SCALE } from '../shape';
import type { Track } from './engine';

/**
 * The anchor's place on screen (pixels from the centre, y up) as the module's
 * offset: pixels along the axes of a frame that is drawn turned by `turn`.
 */
export function frameOffset(turn: number, screen: Pt): Pt {
  const c = Math.cos(turn), s = Math.sin(turn);
  return { x: c * screen.x + s * screen.y, y: -s * screen.x + c * screen.y };
}

/** The module's camera at a level inside a track's morph, for the anchor at `screen`. */
export function resolveTrack(track: Track, level: number, screen: Pt, unit: number): Camera {
  const offset = frameOffset(track.turn, screen);
  const t = Math.max(0, level - track.level);
  const s = unit * Math.pow(SCALE, -t);
  const { p, q } = track;
  const x = t === 0 ? p.x : p.x + (q.x - p.x) * t, y = t === 0 ? p.y : p.y + (q.y - p.y) * t;
  return { level, x: x - offset.x / s, y: y - offset.y / s };
}

/** Level change for a wheel movement: the Explorer's zoom per pixel, in levels (a level is a zoom of SCALE). */
export const LEVELS_PER_WHEEL_PIXEL = Math.log(1.0015) / Math.log(SCALE);
