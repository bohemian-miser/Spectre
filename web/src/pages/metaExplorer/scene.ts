/**
 * The camera, and the picture as a function of it.
 *
 * A camera is a level (a real number) and a centre. The whole part of the
 * level, L, says which morph is showing and the fraction, t, how far along
 * it is; the centre is in the level-L frame. The picture is a function of
 * those three numbers and nothing else.
 *
 * Scale. A level-L hexagon has side `unit` pixels at t = 0. As t goes to 1
 * the scale falls to unit/SCALE pixels per level-L unit, at which the
 * level-(L + 1) hexagon, of side SCALE, is `unit` pixels: the same picture
 * as the camera (L + 1, 0), whose frame is the level-L one seen through
 * `morph(L).sim`.
 *
 * The point under the cursor. The mesh of `cluster.ts` maps the plane at
 * t = 0 one-to-one onto the plane at time t, so every point of the picture
 * at time t is some point of the level-L metatile view (its **material**
 * point). Zooming about an anchor keeps the anchor's material point under
 * it, carrying it from level to level through each morph's t = 1 picture.
 */
import type { Node } from './address';
import { carry, type MorphCell, type MorphCluster } from './cluster';
import { cellOf, fineKey } from './lattice';
import { SCALE } from './shape';
import type { MetaTiling, MorphLevel } from './tiling';

export interface Camera { readonly level: number; readonly x: number; readonly y: number }

/** The morph a level shows and how far along it is. */
export function split(level: number): { L: number; t: number } {
  const L = Math.max(0, Math.floor(level));
  return { L, t: Math.max(0, level - L) };
}

/** Pixels per unit of the level-L frame. */
export const scaleAt = (level: number, unit: number): number => unit * Math.pow(SCALE, -split(level).t);

/** How opaque the things that fade are: child edges inside a supertile and circuits closed inside it. */
export const fadeAt = (t: number): number => 1 - t;

export interface Pt { readonly x: number; readonly y: number }

/** Where the material point (x, y) of the level-L view is at time t; null outside what the tiling can reach. */
export function fromMaterial(m: MorphLevel, t: number, x: number, y: number): Pt | null {
  if (t === 0) return { x, y };
  const hit = m.childAt(fineKey(cellOf(x, y)), x, y);
  if (!hit) return null;
  const out = [0, 0];
  carry(hit.cluster.from, hit.cluster.to, hit.cell, x, y, out, 0);
  return { x: x + (out[0] - x) * t, y: y + (out[1] - y) * t };
}

function at(c: MorphCluster, t: number): Float64Array {
  const p = new Float64Array(c.from.length);
  for (let i = 0; i < p.length; i++) p[i] = c.from[i] + (c.to[i] - c.from[i]) * t;
  return p;
}

/** The material point that is at (x, y) at time t. */
export function toMaterial(m: MorphLevel, t: number, x: number, y: number): Pt | null {
  if (t === 0) return { x, y };
  let best = -Infinity, bc: MorphCluster | null = null, bcell: MorphCell | null = null, bpos: Float64Array | null = null;
  const out = [0, 0];
  for (const c of m.near(x, y, 3 * SCALE)) {
    // a cluster's vertices stay within its t = 0 and t = 1 extents; skip the far ones
    const o = c.cells[0].centre;
    if (Math.hypot(c.to[2 * o] - x, c.to[2 * o + 1] - y) > 3 * SCALE && Math.hypot(c.from[2 * o] - x, c.from[2 * o + 1] - y) > 3 * SCALE) continue;
    const pos = at(c, t);
    for (const cell of c.cells) {
      const inside = carry(pos, c.from, cell, x, y, out, 0);
      if (inside > best) { best = inside; bc = c; bcell = cell; bpos = pos; }
    }
    if (best >= 0) break;
  }
  if (!bc || !bcell || !bpos) return null;
  carry(bpos, bc.from, bcell, x, y, out, 0);
  return { x: out[0], y: out[1] };
}

/** A material point of level L as a material point of level L + 1. */
export function materialUp(tiling: MetaTiling, L: number, p: Pt): Pt | null {
  const m = tiling.morph(L);
  const q = fromMaterial(m, 1, p.x, p.y);
  if (!q) return null;
  const b = m.back;
  return { x: b.re * q.x - b.im * q.y + b.cx, y: b.im * q.x + b.re * q.y + b.cy };
}

/** A material point of level L + 1 as a material point of level L. */
export function materialDown(tiling: MetaTiling, L: number, p: Pt): Pt | null {
  const m = tiling.morph(L);
  const s = m.sim;
  return toMaterial(m, 1, s.re * p.x - s.im * p.y + s.cx, s.im * p.x + s.re * p.y + s.cy);
}

/**
 * The camera at another level with the point `anchor` pixels from the
 * centre of the view kept where it is. (Pixels along the frame's x and y.)
 */
export function zoomTo(tiling: MetaTiling, cam: Camera, level: number, unit: number, anchor: Pt = { x: 0, y: 0 }): Camera {
  const a = split(cam.level), b = split(Math.max(0, level));
  const s0 = scaleAt(cam.level, unit), s1 = scaleAt(level, unit);
  let p: Pt | null = toMaterial(tiling.morph(a.L), a.t, cam.x + anchor.x / s0, cam.y + anchor.y / s0);
  let L = a.L;
  while (p && L < b.L) p = materialUp(tiling, L++, p);
  while (p && L > b.L) p = materialDown(tiling, --L, p);
  const q = p && fromMaterial(tiling.morph(b.L), b.t, p.x, p.y);
  if (!q) throw new Error('the anchor is outside what the tiling can reach');
  return { level: Math.max(0, level), x: q.x - anchor.x / s1, y: q.y - anchor.y / s1 };
}

/** The camera moved so the picture shifts by (dx, dy) pixels. */
export function pan(cam: Camera, dx: number, dy: number, unit: number): Camera {
  const s = scaleAt(cam.level, unit);
  return { level: cam.level, x: cam.x - dx / s, y: cam.y - dy / s };
}

export interface FrameLine {
  /** x, y per point, relative to the camera's centre, in level-L units. */
  readonly xy: Float64Array;
  readonly opacity: number;
  /** The level-(L + 1) supertile the line is in. */
  readonly node: Node;
  readonly cluster: string;
  /** For a strand: the supertile's border positions it joins. For a circuit closed inside: null, and `circuit` is its index. */
  readonly ends: { readonly p: number; readonly q: number } | null;
  readonly circuit: number;
  /** How many child lines it is made of. */
  readonly pieces: number;
}

export interface Frame {
  readonly level: number;
  readonly t: number;
  /** Pixels per level-L unit. */
  readonly scale: number;
  /** The supertiles' edges, one polyline per edge per supertile. */
  readonly outline: readonly { readonly xy: Float64Array; readonly cluster: string; readonly edge: number }[];
  /** Child edges inside supertiles. */
  readonly inner: readonly { readonly xy: Float64Array; readonly opacity: number }[];
  readonly lines: readonly FrameLine[];
}

function mix(from: Float64Array, to: Float64Array, t: number, cx: number, cy: number): Float64Array {
  const out = new Float64Array(from.length);
  for (let i = 0; i < out.length; i += 2) {
    out[i] = from[i] + (to[i] - from[i]) * t - cx;
    out[i + 1] = from[i + 1] + (to[i + 1] - from[i + 1]) * t - cy;
  }
  return out;
}

/** Everything in a view `width` by `height` pixels, with positions worked out for the camera's t. */
export function frameAt(tiling: MetaTiling, cam: Camera, width: number, height: number, unit: number): Frame {
  const { L, t } = split(cam.level);
  const scale = scaleAt(cam.level, unit);
  const m = tiling.morph(L);
  const reach = Math.hypot(width, height) / 2 / scale + 2 * SCALE;
  const outline: Frame['outline'][number][] = [];
  const inner: Frame['inner'][number][] = [];
  const lines: FrameLine[] = [];
  const fade = fadeAt(t);
  for (const c of m.near(cam.x, cam.y, reach)) {
    c.sides.forEach((side, edge) => {
      const xy = new Float64Array(2 * side.length);
      side.forEach((v, i) => {
        xy[2 * i] = c.from[2 * v] + (c.to[2 * v] - c.from[2 * v]) * t - cam.x;
        xy[2 * i + 1] = c.from[2 * v + 1] + (c.to[2 * v + 1] - c.from[2 * v + 1]) * t - cam.y;
      });
      outline.push({ xy, cluster: c.key, edge });
    });
    if (fade > 0) {
      for (let i = 0; i < c.inner.length; i += 2) {
        const xy = new Float64Array(4);
        for (let k = 0; k < 2; k++) {
          const v = c.inner[i + k];
          xy[2 * k] = c.from[2 * v] + (c.to[2 * v] - c.from[2 * v]) * t - cam.x;
          xy[2 * k + 1] = c.from[2 * v + 1] + (c.to[2 * v + 1] - c.from[2 * v + 1]) * t - cam.y;
        }
        inner.push({ xy, opacity: fade });
      }
      c.loops.forEach((l, i) => lines.push({ xy: mix(l.from, l.to, t, cam.x, cam.y), opacity: fade, node: c.node, cluster: c.key, ends: null, circuit: i, pieces: l.pieces.length }));
    }
    for (const s of c.strands) lines.push({ xy: mix(s.from, s.to, t, cam.x, cam.y), opacity: 1, node: c.node, cluster: c.key, ends: s.ends, circuit: -1, pieces: s.pieces.length });
  }
  return { level: L, t, scale, outline, inner, lines };
}

/**
 * A camera that can zoom through any number of levels and come back.
 *
 * `Camera` holds its centre in the frame of the level it is at, and one
 * unit there is SCALE^k units k levels down, so a centre carried up k
 * levels and back is only good to rounding × SCALE^k. An anchored camera
 * keeps instead the anchor's material point at the lowest level it has
 * been to (`base`), with that point carried up to every level between
 * there and the view (`anchor`), and where on screen the anchor sits
 * (`offset`, pixels from the centre). Zooming changes only `level` and
 * the length of `anchor`; panning changes only `offset`. So zooming out
 * and back in gives the same camera, bit for bit, and the same picture.
 */
export interface AnchoredCamera {
  readonly level: number;
  readonly base: number;
  /** anchor[i]: the anchor's material point at level base + i; the last is at the view's level. */
  readonly anchor: readonly Pt[];
  readonly offset: Pt;
}

/** An anchored camera showing what `cam` shows, anchored on the point `offset` pixels from the centre. */
export function anchored(tiling: MetaTiling, cam: Camera, unit: number, offset: Pt = { x: 0, y: 0 }): AnchoredCamera {
  const { L, t } = split(cam.level);
  const s = scaleAt(cam.level, unit);
  const p = toMaterial(tiling.morph(L), t, cam.x + offset.x / s, cam.y + offset.y / s);
  if (!p) throw new Error('the anchor is outside what the tiling can reach');
  return { level: cam.level, base: L, anchor: [p], offset };
}

/** The plain camera an anchored one stands for. */
export function resolve(tiling: MetaTiling, cam: AnchoredCamera, unit: number): Camera {
  const { L, t } = split(cam.level);
  const s = scaleAt(cam.level, unit);
  const m = cam.anchor[L - cam.base];
  const p = fromMaterial(tiling.morph(L), t, m.x, m.y);
  if (!p) throw new Error('the anchor is outside what the tiling can reach');
  return { level: cam.level, x: p.x - cam.offset.x / s, y: p.y - cam.offset.y / s };
}

/** The same anchor at another level. */
export function zoomAnchored(tiling: MetaTiling, cam: AnchoredCamera, level: number): AnchoredCamera {
  const to = split(Math.max(0, level)).L;
  let base = cam.base;
  let anchor = cam.anchor.slice(0, Math.max(1, to - base + 1));
  while (base + anchor.length - 1 < to) {
    const up = materialUp(tiling, base + anchor.length - 1, anchor[anchor.length - 1]);
    if (!up) throw new Error('the anchor is outside what the tiling can reach');
    anchor.push(up);
  }
  while (base > to) {
    const down = materialDown(tiling, base - 1, anchor[0]);
    if (!down) throw new Error('the anchor is outside what the tiling can reach');
    anchor = [down];
    base--;
  }
  return { level: Math.max(0, level), base, anchor, offset: cam.offset };
}

/** The picture shifted by (dx, dy) pixels: the anchor moves on screen with it. */
export const panAnchored = (cam: AnchoredCamera, dx: number, dy: number): AnchoredCamera =>
  ({ ...cam, offset: { x: cam.offset.x + dx, y: cam.offset.y + dy } });

/** The same view anchored on another point of the screen (the cursor, before a zoom about it). */
export function reanchor(tiling: MetaTiling, cam: AnchoredCamera, unit: number, offset: Pt): AnchoredCamera {
  return anchored(tiling, resolve(tiling, cam, unit), unit, offset);
}
