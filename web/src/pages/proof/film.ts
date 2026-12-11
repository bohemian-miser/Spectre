/**
 * A film: what one looping animation on the Proof page draws, shot by shot.
 * Each shot is a set of polylines, each with its points at the start of the
 * shot and at its end; a point at time s is eased between the two. The
 * builders (`scenes.ts`) make every polyline from the library's own
 * pictures: metatiles (`metatileDrawing.ts`), depoke steps (`depoke/model.ts`,
 * `tween`) and the Meta Explorer's morph from children to parent
 * (`metaExplorer/cluster.ts`).
 *
 * Coordinates are y up, as the library draws them.
 */
import type { Motion } from '../metaExplorer/lattice';
import { fx, fy, mod6 } from '../metaExplorer/lattice';
import type { Sim } from '../metaExplorer/shape';

/** What a polyline is drawn as: a class of `proof.css`. */
export type Ink = 'hex' | 'hex-dim' | 'line' | 'dim' | 'lit' | 'lit2' | 'warn' | 'same' | 'cross';

export interface Item {
  readonly ink: Ink;
  /** Polylines at the start of the shot, x and y each. */
  readonly from: readonly (readonly number[])[];
  /** At its end; left out, the same as `from`. */
  readonly to?: readonly (readonly number[])[];
  /** Opacity at the start and the end; left out, 1 throughout. */
  readonly fade?: readonly [number, number];
  /** Close each polyline (hexagons). */
  readonly closed?: boolean;
  /** A fill colour, for a metatile's hexagon. */
  readonly fill?: string;
}

export type Box = readonly [number, number, number, number];

export interface Shot {
  readonly ms: number;
  readonly items: readonly Item[];
  /** x, y, width, height (y up: y is the bottom). */
  readonly box: Box;
  /** A few words drawn under the picture for this shot. */
  readonly note?: string;
  /** The part of the film the shot belongs to, for films told in named parts. */
  readonly stage?: string;
}

export interface Film {
  readonly shots: readonly Shot[];
  /** Drawn in the shape of its box; left out, square. */
  readonly wide?: boolean;
}

export type Map2 = (x: number, y: number) => [number, number];

export const ident: Map2 = (x, y) => [x, y];
export const after = (f: Map2, g: Map2): Map2 => (x, y) => f(...g(x, y));
export const shift = (dx: number, dy: number): Map2 => (x, y) => [x + dx, y + dy];
export const mapSim = (s: Sim): Map2 => (x, y) => [s.re * x - s.im * y + s.cx, s.im * x + s.re * y + s.cy];

const S = Math.sqrt(3) / 2;
const COS = [1, 0.5, -0.5, -1, -0.5, 0.5];
const SIN = [0, S, S, 0, -S, -S];

/**
 * Where a point of a metatile's own drawing (side j from corner j to corner
 * j + 1, anticlockwise) lies when its hexagon is placed on the lattice by a
 * motion and a hand (`lattice.ts`): turned for hand +1; mirrored, then
 * turned one more sixth, for hand −1, so that side j still runs from the
 * start of edge j to its end.
 */
export function placeMotion(m: Motion, hand: number): Map2 {
  const tx = fx(m), ty = fy(m);
  if (hand > 0) { const r = mod6(m.r), c = COS[r], s = SIN[r]; return (x, y) => [c * x - s * y + tx, s * x + c * y + ty]; }
  const r = mod6(m.r + 1), c = COS[r], s = SIN[r];
  return (x, y) => [c * x + s * y + tx, s * x - c * y + ty];
}

export function mapLine(xy: readonly number[], f: Map2): number[] {
  const out: number[] = [];
  for (let i = 0; i < xy.length; i += 2) out.push(...f(xy[i], xy[i + 1]));
  return out;
}

/** A hexagon's six corners under a map. */
export function hexagon(f: Map2): number[] {
  const out: number[] = [];
  for (let j = 0; j < 6; j++) out.push(...f(Math.cos((j * Math.PI) / 3), Math.sin((j * Math.PI) / 3)));
  return out;
}

/** The box round every point of some items, with a margin. */
export function boxOf(items: readonly Item[], margin = 0.12): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const it of items) for (const list of [it.from, it.to ?? []]) for (const xy of list) for (let i = 0; i < xy.length; i += 2) {
    x0 = Math.min(x0, xy[i]); x1 = Math.max(x1, xy[i]); y0 = Math.min(y0, xy[i + 1]); y1 = Math.max(y1, xy[i + 1]);
  }
  if (!Number.isFinite(x0)) return [-1, -1, 2, 2];
  const m = margin * Math.max(x1 - x0, y1 - y0);
  return [x0 - m, y0 - m, x1 - x0 + 2 * m, y1 - y0 + 2 * m];
}

/** The box round several boxes. */
export function unionBox(boxes: readonly Box[]): Box {
  const x0 = Math.min(...boxes.map((b) => b[0])), y0 = Math.min(...boxes.map((b) => b[1]));
  const x1 = Math.max(...boxes.map((b) => b[0] + b[2])), y1 = Math.max(...boxes.map((b) => b[1] + b[3]));
  return [x0, y0, x1 - x0, y1 - y0];
}

/** Shots that share one box: the box round all of them. */
export function framed(shots: readonly Omit<Shot, 'box'>[], margin?: number): Shot[] {
  const box = boxOf(shots.flatMap((s) => s.items), margin);
  return shots.map((s) => ({ ...s, box }));
}

/** A shot that holds the end of another for `ms`. */
export function hold(s: Pick<Shot, 'items' | 'box' | 'note' | 'stage'>, ms: number): Shot {
  return { ms, box: s.box, note: s.note, stage: s.stage, items: s.items.map((it) => ({ ink: it.ink, closed: it.closed, fill: it.fill, from: it.to ?? it.from, ...(it.fade ? { fade: [it.fade[1], it.fade[1]] as const } : {}) })) };
}

/** The film played `k` times slower. */
export const slowed = (f: Film, k: number): Film => ({ ...f, shots: f.shots.map((s) => ({ ...s, ms: s.ms * k })) });

/** Ease in and out. */
export const ease = (s: number): number => s * s * (3 - 2 * s);

/** SVG path data of an item at time s, y flipped for the screen. */
export function itemPath(it: Item, s: number): string {
  const e = ease(Math.min(1, Math.max(0, s)));
  let d = '';
  it.from.forEach((f, k) => {
    const t = it.to?.[k] ?? f;
    for (let i = 0; i < f.length; i += 2) {
      const x = f[i] + (t[i] - f[i]) * e, y = f[i + 1] + (t[i + 1] - f[i + 1]) * e;
      d += `${i ? 'L' : 'M'}${x.toFixed(4)} ${(-y).toFixed(4)}`;
    }
    if (it.closed) d += 'Z';
  });
  return d;
}

export function itemOpacity(it: Item, s: number): number {
  if (!it.fade) return 1;
  const e = ease(Math.min(1, Math.max(0, s)));
  return it.fade[0] + (it.fade[1] - it.fade[0]) * e;
}

/** Total length of a film in milliseconds. */
export const filmMs = (f: Film): number => f.shots.reduce((n, s) => n + s.ms, 0);
