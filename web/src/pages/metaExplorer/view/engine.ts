/**
 * What the Meta Explorer page asks of the geometry, with no DOM and no
 * WebGL: it runs in a worker (`meta.worker.ts`) and in the unit tests.
 *
 *  - Meshes. One per (type, level): `localCluster` packed as line segments
 *    with both position sets (`packMesh`). `cached()` lists them, with which
 *    are the same as which (`same.ts`).
 *  - Instances. The supertiles placed round the camera, each as the two maps
 *    of `local.ts` and one colour per line of its mesh.
 *  - The camera. An `AnchoredCamera` of the module; the page gets, per
 *    level, the anchor's material point and where it is at t = 1
 *    (`Track`), which is all `resolve` needs inside one level.
 *  - Colour. A strand that closes has its circuit's colour, one that is
 *    known never to close is drawn as open, and one not worked out yet is
 *    drawn as that. A strand is first climbed (`strandId`: does a supertile
 *    hold it whole?) and, if none within the climb does, walked across
 *    supertiles (`next` of `follow.ts`) until it comes back to where it
 *    started. The walking goes on in slices (`resolveStrands`), as long as
 *    it takes; results are kept by a name for the strand that does not
 *    depend on the root.
 *  - No level is refused. Each child line is drawn with the segments its
 *    bend needs (`lineSamples`), so short lines cost little; where the
 *    borders above grow, strands are told apart over fewer levels
 *    (`climbAt`) and the page says up to which.
 */
import type { HexType } from '../../../core';
import { HEX_TYPES } from '../../../core';
import { across, chainOf, childOf, nodeKey, parentOf, seededChain, type Chain, type ChainSpec, type Node } from '../address';
import { Borders } from '../borders';
import { Fates } from '../../../lib/hierarchy/fates';
import type { MorphCluster, Samples } from '../cluster';
import { linePoint, type LineShape } from '../curves';
import type { Placed } from '../layout';
import { fx, fy } from '../lattice';
import { anchored, fromMaterial, reanchor, resolve, zoomAnchored, type AnchoredCamera, type Camera, type Pt } from '../scene';
import { SCALE } from '../shape';
import { down, next as nextLine, lineKey, seat, up, type Line, type Pos, type StrandSource } from '../follow';
import { strandId, type StrandId } from '../strandId';
import { MetaTiling, metatile, type Geometry } from '../tiling';
import { fromXf, localCluster, toXf } from './local';
import { likeness } from './metaSame';
import { depokeCluster, type DepokedCluster, type DepokedLine } from '../depokeCluster';
import { Depoked } from '../../../lib/hierarchy/depokedLevels';
import { STABLE, stepsAt, type DepokeStep } from '../depokeStep';
import { POINTS, tween, type Tween } from '../../depoke/model';
import { sideLine } from '../../../lib/hierarchy/metatileDrawing';
import type { Border } from '../../period/period';
import { motionAt, motionBack, renode, rerootAt, simPoint } from './reroot';
import { circuitName, cycleFrom } from './circuitName';
import { depokedLines, type ReduceOptions } from '../../../lib/hierarchy/depoke';
import { circuitTilesInTiling, type Tiling } from '../../../lib/hierarchy/tileCount';
import { frameOffset } from './track';

/**
 * The affine map taking the regular hexagon's corners 0, 1 and 2 (those of
 * `metatileDrawing.ts`, side 1 round the origin) to the three points given:
 * x' = a x + b y + c, y' = d x + e y + f.
 */
function affineFrom(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number): [number, number, number, number, number, number] {
  // corners (1, 0), (1/2, √3/2), (−1/2, √3/2)
  const h = Math.sqrt(3) / 2;
  const a = x1 - x2, d = y1 - y2;
  const b = (x1 - x0 + a / 2) / h, e = (y1 - y0 + d / 2) / h;
  return [a, b, x0 - a, d, e, y0 - d];
}

/** A metatile's lines as a tween that leaves them where they are. */
function still(b: Border): Tween {
  const from: number[][] = [];
  const o = offsetsOf(b.perEdge);
  const place = (p: number): [number, number] => { let j = 0; while (p >= o[j + 1]) j++; return [j, (p - o[j] + 1) / (b.perEdge[j] + 1)]; };
  const pt = [0, 0], lows: number[] = [];
  for (let p = 0; p < b.mate.length; p++) {
    const q = b.mate[p];
    if (!(q > p)) continue;
    const [ja, ua] = place(p), [jb, ub] = place(q), line = sideLine(ja, ua, jb, ub), xy: number[] = [];
    for (let k = 0; k < POINTS; k++) { linePoint(line, k / (POINTS - 1), pt, 0); xy.push(pt[0], pt[1]); }
    from.push(xy);
    lows.push(p);
  }
  return { from, to: from, moved: from.map(() => false), lows };
}

const offsetsOf = (perEdge: readonly number[]): number[] => {
  const o = [0];
  for (const m of perEdge) o.push(o[o.length - 1] + m);
  return o;
};

/** Floats per vertex: from A, from B, to A, to B (x, y each), end (0 | 1), side (−1 | 1), line index. */
export const VERTEX_FLOATS = 11;

/**
 * The circuit a depoked line is on, as `MetaEngine.climbCircuit` finds it:
 * closed at a level with its tiles fully expanded (a decimal string, as
 * the count is a BigInt), open (it closes on no chain), or still being climbed.
 */
export type CircuitStat =
  | { readonly kind: 'closed'; readonly closesAt: number; readonly lines: number; readonly tiles: string; readonly at: CircuitAt }
  | { readonly kind: 'open' }
  /** Still being climbed: not closed below level `above`. */
  | { readonly kind: 'climbing'; readonly above: number };
/** A line of a closed circuit, one level below the level it closes at: the chain, the slots of its supertile's links up to the chain (lowest first) and its border position. */
export interface CircuitAt { readonly chain: ChainSpec; readonly level: number; readonly node: readonly number[]; readonly a: number }
/** To tell circuits apart, borders are worked out one level past the first with more crossings than this. */
export const ID_BUDGET = 8000;
/** A drawn curve is within about this many pixels of the true one. */
export const CURVE_TOLERANCE = 0.2;

/**
 * Segments for a child line so that its polyline stays within
 * `CURVE_TOLERANCE` pixels of the curve, at t = 0 (the child line, `unit`
 * pixels to a child side) and at t = 1 (its share of the supertile's line,
 * `unit` pixels to the supertile's side). A cubic drawn with n even steps
 * is within 3/4 · M / n² of its chords, M being its largest second
 * difference of control points. Short lines get one or two segments, lines
 * across a hexagon about twenty-five, whatever the level.
 */
export function lineSamples(unit: number): Exclude<Samples, number> {
  const bend = (l: LineShape): number => Math.max(
    Math.hypot(l.px - 2 * l.c[0] + l.c[2], l.py - 2 * l.c[1] + l.c[3]),
    Math.hypot(l.c[0] - 2 * l.c[2] + l.qx, l.c[1] - 2 * l.c[3] + l.qy));
  const need = (l: LineShape): number => Math.sqrt((0.75 * bend(l) * unit) / CURVE_TOLERANCE);
  // less a millionth, so that two lines the same to the last few bits get the same count
  return (from, to, share) => Math.min(1024, Math.max(1, Math.ceil(need(from) - 1e-6), to ? Math.ceil(share * need(to) - 1e-6) : 1));
}

/** `tileUnder` goes down a level only while the point is within this many sides of the first supertile of that level. */
export const TILE_REACH = 4000;
/**
 * The size curves are sampled for when the picture is drawn at `unit`
 * pixels a side: `base`, or the next power of two times it (up to 1,024)
 * when a plain zoom has magnified the picture. Past that the curves are
 * drawn with the segments they had at 1,024 times.
 */
export function curveUnit(base: number, unit: number): number {
  let k = 1;
  while (k < 1024 && base * k < unit * 0.999) k *= 2;
  return base * k;
}

/** Levels climbed to find the circuit a strand is on, where the borders allow. */
export const CLIMB = 6;
/** The root moves under the camera once the view's centre is this far from it, in units of the level shown. */
export const REROOT_AT = 40;

/** Segments kept in the mesh cache; past this the levels furthest from the view are dropped. */
export const CACHE_SEGMENTS = 1_500_000;

export interface Range { readonly start: number; readonly count: number }

export interface PackedMesh {
  readonly key: string;
  readonly type: HexType;
  /** Four vertices per segment, `VERTEX_FLOATS` floats each, in each supertile's own frames. */
  readonly verts: Float32Array;
  /** Six per segment. */
  readonly index: Uint32Array;
  /** In segments, in drawing order: child edges inside, circuits closed inside, the supertile's edges, strands, and turns that end on a strand (`packDepoked`). */
  readonly inner: Range;
  readonly loops: Range;
  readonly outline: Range;
  readonly strands: Range;
  readonly turns: Range;
  /** Lines with a colour: strands first, then circuits closed inside. */
  readonly strandCount: number;
  readonly loopCount: number;
  /** Per segment: which child line of its strand or circuit it is on (0 for edges). Not sent to the GPU. */
  readonly piece: Uint32Array;
  /**
   * Drawn from the stable metatiles (`packDepoked`): per segment, where a
   * tap starts a trail, as 1 for a loop or 0, the line of `follow`, and the
   * points of that line at the segment's two ends. Not sent to the GPU.
   */
  readonly picks?: Float32Array;
  readonly buildMs: number;
}

export interface Instance {
  readonly key: string;
  readonly mesh: string;
  /** re, im, tx, ty of the map for the t = 0 points and for the t = 1 points. */
  readonly from: readonly [number, number, number, number];
  readonly to: readonly [number, number, number, number];
  /** r, g, b, a per line of the mesh. a = 255: on a closed circuit, in its colour; a = 0: never closes; a = `UNKNOWN`: not worked out yet. */
  readonly colours: Uint8Array;
  /** Strands that never close, and strands not worked out yet. */
  readonly open: number;
  readonly unknown: number;
}

/** The alpha that marks a strand whose end is not worked out yet. */
export const UNKNOWN = 128;
/** A circuit is lifted or lowered, to be named, only through levels whose borders have at most this many crossings: their clusters are quick to build. */
const NAME_BUDGET = 500;
/** Most parts of a circuit walked across the sides at one level before it is named by the part it started from (`depokedLoopEnd`). */
const WALK_PARTS = 10_000;
/** Steps of walking given to one strand before the next has its turn. */
const SLICE = 512;

/** What is known of a strand: the circuit it is on, that it never closes, or how far the walk along it has got. */
type Strand =
  | { readonly kind: 'closed'; readonly id: string; readonly size: number }
  | { readonly kind: 'open' }
  | { readonly kind: 'walking'; readonly start: Line; at: Line; steps: number; low: string };

/** An instance whose colours changed, for the page. */
export interface Recoloured { readonly level: number; readonly key: string; readonly colours: Uint8Array; readonly open: number; readonly unknown: number }

export interface Track {
  readonly level: number;
  /** The anchor's material point at this level, and where it is at t = 1. */
  readonly p: Pt;
  readonly q: Pt;
  /** How far the level's frame is drawn turned, in radians, so that level switches do not turn the picture. */
  readonly turn: number;
}

export interface Tracks {
  readonly entries: readonly Track[];
  /** Strands still open at this level are drawn as open. */
  readonly openAt: number;
}

export interface EngineOptions {
  readonly rule: readonly number[];
  readonly combo: string;
  /** Side of a level-L hexagon in pixels at t = 0. */
  readonly unit: number;
  /** Segments per child line, the same for every line; left out, `lineSamples(unit)`, or one a line when straight. */
  readonly samples?: number;
  /** Lines as straight segments. */
  readonly straight?: boolean;
  /** Draw each supertile from the stable metatiles (`depoked.ts`) instead of the raw ones. */
  readonly depoke?: boolean;
  /** With `depoke`: the metatiles have the corner circles taken off as well (`corners.ts`). */
  readonly corners?: boolean;
  /** Segments kept in the mesh cache; left out, `CACHE_SEGMENTS`. */
  readonly cacheSegments?: number;
  /** The chain the tiling is built out from; left out, a seeded chain from a Delta tile (`seed`, or 7). */
  readonly chain?: ChainSpec;
  readonly seed?: number;
  /** Where the view starts and where Reset goes back to; left out, the tile at the origin, at level 0. */
  readonly focus?: Focus;
}

/**
 * A place to open the view at: the middle of line `low` (by its lower
 * border position) of the chain's level-`level` supertile, or that
 * supertile's centre with `low` null; shown at level `open`.
 */
export interface Focus { readonly level: number; readonly low: number | null; readonly open: number }

/** Segments of a cluster, packed for the vertex shader. */
export function packMesh(key: string, c: MorphCluster, buildMs = 0): PackedMesh {
  let segs = c.inner.length / 2;
  for (const s of c.sides) segs += s.length - 1;
  for (const l of c.strands) segs += l.from.length / 2 - 1;
  for (const l of c.loops) segs += l.from.length / 2 - 1;
  const verts = new Float32Array(segs * 4 * VERTEX_FLOATS);
  const index = new Uint32Array(segs * 6);
  const piece = new Uint32Array(segs);
  const lineSegs = (l: MorphCluster['strands'][number], line: number): void => {
    for (let k = 0; k + 1 < l.starts.length; k++) for (let i = l.starts[k]; i < l.starts[k + 1]; i++) { piece[n] = k; seg(l.from, l.to, i, i + 1, line); }
  };
  let n = 0;
  const seg = (f: ArrayLike<number>, t: ArrayLike<number>, a: number, b: number, line: number): void => {
    for (let k = 0; k < 4; k++) {
      const o = (n * 4 + k) * VERTEX_FLOATS;
      verts[o] = f[2 * a]; verts[o + 1] = f[2 * a + 1];
      verts[o + 2] = f[2 * b]; verts[o + 3] = f[2 * b + 1];
      verts[o + 4] = t[2 * a]; verts[o + 5] = t[2 * a + 1];
      verts[o + 6] = t[2 * b]; verts[o + 7] = t[2 * b + 1];
      verts[o + 8] = k >> 1; verts[o + 9] = k & 1 ? 1 : -1;
      verts[o + 10] = line;
    }
    const v = n * 4;
    index.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], n * 6);
    n++;
  };
  const range = (fill: () => void): Range => { const start = n; fill(); return { start, count: n - start }; };
  const inner = range(() => { for (let i = 0; i < c.inner.length; i += 2) seg(c.from, c.to, c.inner[i], c.inner[i + 1], -1); });
  const loops = range(() => c.loops.forEach((l, j) => lineSegs(l, c.strands.length + j)));
  const outline = range(() => { for (const s of c.sides) for (let i = 0; i + 1 < s.length; i++) seg(c.from, c.to, s[i], s[i + 1], -1); });
  const strands = range(() => c.strands.forEach((l, j) => lineSegs(l, j)));
  return { key, type: c.type, verts, index, inner, loops, outline, strands, turns: { start: n, count: 0 }, strandCount: c.strands.length, loopCount: c.loops.length, piece, buildMs };
}

/** Where a turn of a depoked cluster goes at t = 1 (`MetaEngine.turnTargets`): a point of the supertile's frame, and whether a depoked line is joined there. */
export interface TurnTarget { readonly x: number; readonly y: number; readonly line: boolean }

/**
 * Segments of a cluster drawn from the stable metatiles: its edges as
 * `packMesh` has them, and the lines of `depokeCluster`. A line's colour is
 * that of the line it is part of in `follow`, strands then loops; its piece
 * number is its own place in the list, one per stable child line.
 *
 * A turn with a target (by its index in `d.follow.loops`) shrinks to that
 * point by t = 1: one that ends where a depoked line across the side is
 * joined is part of that line and is drawn as a strand is (`turns`), the
 * others fade with the circuits.
 */
export function packDepoked(key: string, c: MorphCluster, d: DepokedCluster, buildMs = 0, targets: ReadonlyMap<number, TurnTarget> = new Map()): PackedMesh {
  let segs = c.inner.length / 2;
  for (const s of c.sides) segs += s.length - 1;
  for (const l of [...d.strands, ...d.loops]) segs += l.from.length / 2 - 1;
  const verts = new Float32Array(segs * 4 * VERTEX_FLOATS);
  const index = new Uint32Array(segs * 6);
  const piece = new Uint32Array(segs);
  const picks = new Float32Array(segs * 4);
  let n = 0;
  const seg = (f: ArrayLike<number>, t: ArrayLike<number>, a: number, b: number, line: number): void => {
    for (let k = 0; k < 4; k++) {
      const o = (n * 4 + k) * VERTEX_FLOATS;
      verts[o] = f[2 * a]; verts[o + 1] = f[2 * a + 1];
      verts[o + 2] = f[2 * b]; verts[o + 3] = f[2 * b + 1];
      verts[o + 4] = t[2 * a]; verts[o + 5] = t[2 * a + 1];
      verts[o + 6] = t[2 * b]; verts[o + 7] = t[2 * b + 1];
      verts[o + 8] = k >> 1; verts[o + 9] = k & 1 ? 1 : -1;
      verts[o + 10] = line;
    }
    const v = n * 4;
    index.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], n * 6);
    n++;
  };
  let ordinal = 0;
  const targetOf = (l: DepokedLine): TurnTarget | undefined => (l.pick.loop ? targets.get(l.pick.index) : undefined);
  const lines = (list: readonly DepokedLine[]): void => list.forEach((l) => {
    const m = l.from.length / 2 - 1, span = l.pick.f1 - l.pick.f0;
    const goal = targetOf(l);
    const to = goal ? l.to.map((_, k) => (k & 1 ? goal.y : goal.x)) : l.to;
    for (let k = 0; k + 1 < l.starts.length; k++, ordinal++) for (let i = l.starts[k]; i < l.starts[k + 1]; i++) {
      picks.set([l.pick.loop ? 1 : 0, l.pick.index, l.pick.f0 + (span * i) / m, l.pick.f0 + (span * (i + 1)) / m], 4 * n);
      piece[n] = ordinal;
      seg(l.from, to, i, i + 1, l.colour);
    }
  });
  const range = (fill: () => void): Range => { const start = n; fill(); return { start, count: n - start }; };
  const inner = range(() => { for (let i = 0; i < c.inner.length; i += 2) seg(c.from, c.to, c.inner[i], c.inner[i + 1], -1); });
  const loops = range(() => lines(d.loops.filter((l) => !targetOf(l)?.line)));
  const outline = range(() => { for (const s of c.sides) for (let i = 0; i + 1 < s.length; i++) seg(c.from, c.to, s[i], s[i + 1], -1); });
  const strands = range(() => lines(d.strands));
  const turns = range(() => lines(d.loops.filter((l) => targetOf(l)?.line)));
  return { key, type: c.type, verts, index, inner, loops, outline, strands, turns, strandCount: d.follow.strands.length, loopCount: d.follow.loops.length, piece, picks, buildMs };
}

/** A colour for a closed circuit: the same for every line of it, different for most others. */
export function circuitColour(id: Extract<StrandId, { closed: true }>): [number, number, number] {
  return textColour(`${id.level}|${id.type}|${id.circuit}|${id.in}`);
}

/** Hues 30° apart, and lightnesses far enough apart to tell two of one hue apart: 36 colours, no two alike. */
const HUES = 12, LIGHTS = [0.4, 0.53, 0.66] as const;

/**
 * A colour for a name: the same for the same name, one of `HUES` × `LIGHTS`
 * picked by its hash. Two names share a colour one time in 36; any two
 * colours that differ are told apart at a glance.
 */
export function textColour(text: string): [number, number, number] {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h ^= h >>> 15; h = Math.imul(h, 2246822519); h ^= h >>> 13;
  const k = (h >>> 0) % (HUES * LIGHTS.length);
  const hue = ((k % HUES) * 360) / HUES / 60, light = LIGHTS[Math.floor(k / HUES)], sat = 0.8;
  const chroma = (1 - Math.abs(2 * light - 1)) * sat, x = chroma * (1 - Math.abs((hue % 2) - 1)), m = light - chroma / 2;
  const [r, g, b] = hue < 1 ? [chroma, x, 0] : hue < 2 ? [x, chroma, 0] : hue < 3 ? [0, chroma, x] : hue < 4 ? [0, x, chroma] : hue < 5 ? [x, 0, chroma] : [chroma, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

/** Points along each line of a metatile drawn in the panel. */
export const PATH_POINTS = 9;

/**
 * One metatile for the cache panel: the level-`level` supertile of a type,
 * as the crossings on its sides and the pairs joined. Level 0 is the tile
 * itself with its chords; the others are what a morph that was built ends
 * as. A record is small and is kept for every level ever built, whatever
 * becomes of the mesh.
 */
export interface CachedMetatile {
  readonly key: string;
  readonly type: HexType;
  readonly level: number;
  readonly perEdge: readonly number[];
  /** Per line: side and crossing of each end (j, i, j, i). */
  readonly lines: readonly number[];
  /** Circuits that close inside it. */
  readonly loops: number;
  readonly segments: number;
  readonly buildMs: number;
  /** Key of the earliest metatile with the same pairing; its own key if none. */
  readonly sameAs: string;
  /** For one that is the same as none earlier: the key of the earliest whose pairing is this one's read the other way round, or ''. */
  readonly mirrorOf: string;
}

type Record = Omit<CachedMetatile, 'sameAs' | 'mirrorOf'>;
interface Local {
  readonly L: number;
  readonly mesh: PackedMesh;
  readonly lines: Pick<MorphCluster, 'strands' | 'loops'>;
  readonly ends: Int32Array;
  readonly depoked: DepokedCluster | null;
  /** In the Depoked mode: the mesh again, with turns drawn to the given targets (`packDepoked`). */
  readonly repack: ((key: string, targets: ReadonlyMap<number, TurnTarget>) => PackedMesh) | null;
  /** The children's cells, for a step of depoking drawn on them (`stepOverlay`). */
  readonly cells: Pick<MorphCluster, 'from' | 'cells'>;
}

export class MetaEngine {
  /** The chain the layouts are built out from. It moves with the camera (`reroot`). */
  chain: Chain;
  readonly borders: Borders;
  /** Layouts and the camera's own clusters. One segment a child line: the camera reads only the mesh. */
  tiling: MetaTiling;
  /** The first chain. A node written against it means the same supertile wherever the root is (`toFirst`, `fromFirst`). */
  readonly firstChain: Chain;
  /** A level from which the chain is the first chain again. */
  private joins = 0;
  /** How many times the root has moved. */
  roots = 0;
  /** A level whose frame's angle on screen is known, and that angle. The others follow from it through the sims. */
  private turnFrom = { level: 0, angle: 0 };
  /** By the supertile a circuit closes in (its level, the supertile written against the first chain, which of its circuits): the circuit's name. */
  private readonly circuits = new Map<string, string>();
  cam: AnchoredCamera;
  private readonly locals = new Map<string, Local>();
  /** Meshes of the Depoked mode drawn for the supertiles round a placed one (`meshOf`), by key. */
  private readonly variants = new Map<string, PackedMesh>();
  /** By level and placed key: the key of the mesh it is drawn with. */
  private readonly meshKeys = new Map<number, Map<string, { key: string; targets: ReadonlyMap<number, TurnTarget> }>>();
  private readonly placed = new Map<number, Map<string, Instance>>();
  private readonly counts: number[] = [];
  private tracked: { cam: AnchoredCamera; out: Tracks } | null = null;
  private cacheChanged = false;
  /** By a strand's name (its level, its supertile written against the first chain, its lower border position). */
  private readonly strands = new Map<string, Strand>();
  /** The names of strands still being walked, in turn. */
  private walking: string[] = [];
  /** Per instance: the name of each of its strands that is not closed by the climb. */
  private readonly named = new WeakMap<Instance, (string | null)[]>();
  private never: boolean | null = null;
  /** One per metatile ever built, by mesh key: never dropped. */
  private readonly records = new Map<string, Record>();
  private level0: Record[] | null = null;
  private turns = new Map<number, number>();
  private samples: Samples;
  private straight: boolean;
  private depoke: boolean;
  private corners: boolean;
  /** Drawn from the depoked metatiles. */
  get depokeMode(): boolean { return this.depoke; }
  private depoked: Depoked | null = null;
  private depokeAt: DepokeStep = STABLE;
  private stepLevel = -1;
  private drawnFor: number;

  constructor(readonly options: EngineOptions) {
    this.chain = options.chain ? chainOf(options.chain) : seededChain('Delta', options.seed ?? 7);
    this.firstChain = this.chain;
    this.borders = new Borders(options.rule, options.combo);
    this.drawnFor = options.unit;
    this.straight = options.straight ?? false;
    this.depoke = options.depoke ?? false;
    this.corners = options.corners ?? false;
    this.samples = options.samples ?? (this.straight ? 1 : lineSamples(options.unit));
    this.tiling = new MetaTiling(this.chain, this.borders, 1, false, this.geometry());
    this.cam = this.home();
  }

  /** The camera at the focus, on the first chain's frames. */
  private home(): AnchoredCamera {
    const f = this.options.focus;
    if (!f) return anchored(this.tiling, { level: 0, x: 0, y: 0 }, this.options.unit);
    let at: Pt = { x: 0, y: 0 };
    if (f.low !== null) {
      // the chain's own supertile is the one with no links of its own: key ''
      const p = this.tiling.layout(f.level).byKey.get('');
      const line = p ? metatile(this.borders, f.level, p.key, p.node.type, p.at).lines.find((l) => l.p === f.low) : undefined;
      if (line) { const out = [0, 0]; linePoint(line.shape, 0.5, out, 0); at = { x: out[0], y: out[1] }; }
    }
    const cam = anchored(this.tiling, { level: f.level, x: at.x, y: at.y }, this.options.unit);
    return f.open === f.level ? cam : zoomAnchored(this.tiling, cam, f.open);
  }

  /** The level the view starts at. */
  get homeLevel(): number { return this.options.focus?.open ?? 0; }

  /** The angle the level-L frame is drawn at: each frame is turned against the one below by the angle of its `sim`. */
  turn(L: number): number {
    const level = Math.max(0, L);
    let angle = this.turns.get(level);
    if (angle === undefined) {
      angle = this.turnFrom.angle;
      const arg = (l: number): number => { const s = this.tiling.layout(l + 1).sim!; return Math.atan2(s.im, s.re); };
      for (let l = this.turnFrom.level; l < level; l++) angle += arg(l);
      for (let l = this.turnFrom.level - 1; l >= level; l--) angle -= arg(l);
      this.turns.set(level, angle);
    }
    return angle;
  }

  /**
   * Move the root to the supertile under the camera, one level below the
   * one shown (so that zooming in starts near it too). The frames are laid
   * over each other the same way whatever the root (`canonical.ts`), so
   * each is the old one moved by a lattice motion and what is drawn does
   * not move. False if the camera is already on the root.
   */
  reroot(L: number, cam: Camera): boolean {
    const level = Math.max(0, L - 1);
    const at = level === L ? { x: cam.x, y: cam.y } : simPoint(this.tiling.morph(level).sim, cam);
    let under: Placed | null = null, best = Infinity;
    for (const p of this.tiling.layout(level).within(at.x, at.y, 2.5)) {
      const d = Math.hypot(fx(p.at) - at.x, fy(p.at) - at.y);
      if (d < best) { best = d; under = p; }
    }
    if (!under || under.node.up.length === 0) return false;
    const angle = this.turn(level);
    const r = rerootAt(this.tiling, level, under);
    // the anchor's material points, in the new frames; those of levels below the new root's are let go
    const base = Math.max(this.cam.base, level);
    const anchor = this.cam.anchor.slice(base - this.cam.base).map((p, i) => simPoint(motionBack(motionAt(r, base + i)), p));
    this.cam = { ...this.cam, base, anchor };
    this.turnFrom = { level, angle: angle + (motionAt(r, level).r * Math.PI) / 3 };
    this.turns = new Map();
    this.chain = r.chain;
    this.joins = r.chain.top;
    this.tiling = new MetaTiling(r.chain, this.borders, 1, false, this.geometry());
    this.placed.clear();
    this.meshKeys.clear();
    this.tracked = null;
    this.roots++;
    return true;
  }

  /**
   * A level-`level` supertile in the layout of its level, laid out if it was
   * not: found by going up to the chain and down again a level at a time,
   * each child near where its parent's hexagon is. For a supertile well
   * outside the view, such as the one a trail's head has run on to.
   */
  locate(level: number, node: Node): Placed | null {
    const direct = this.tiling.layout(level).byKey.get(nodeKey(node));
    if (direct) return direct;
    const line: Node[] = [node];
    while (line[line.length - 1].up.length > 0) line.push(parentOf(this.chain, level + line.length - 1, line[line.length - 1]));
    let centre: Pt = { x: 0, y: 0 };
    let hit: Placed | null = null;
    for (let i = line.length - 2; i >= 0; i--) {
      const l = level + i;
      centre = simPoint(this.tiling.morph(l).sim, centre);
      const layout = this.tiling.layout(l);
      layout.ensure(centre.x, centre.y, 4.5);
      hit = layout.byKey.get(nodeKey(line[i])) ?? null;
      if (!hit) return null;
      centre = { x: fx(hit.at), y: fy(hit.at) };
    }
    return hit;
  }

  /** A level-`level` node of the layouts, written against the first chain. */
  toFirst(level: number, node: Node): Node {
    return this.chain === this.firstChain ? node : renode(level, node, this.chain, this.firstChain, this.joins);
  }

  /** A level-`level` node written against the first chain, as the layouts have it now. */
  fromFirst(level: number, node: Node): Node {
    return this.chain === this.firstChain ? node : renode(level, node, this.firstChain, this.chain, this.joins);
  }

  /**
   * The name of circuit j of those closing inside a level-`level` supertile
   * (written against the chain in use). The same name `circuitName` gives
   * the circuit however it is come upon, so it has one colour at every level.
   */
  private circuitId(level: number, node: Node, j: number): string {
    const first = this.toFirst(level, node);
    const key = `${level}|${nodeKey(first)}|${j}`;
    let id = this.circuits.get(key);
    if (id === undefined) {
      const entry = this.borders.composition(level - 1, first.type).circuits[j][0];
      const child = childOf(this.firstChain, level, first, entry.slot)!;
      const start: Line = { level: level - 1, node: child, a: entry.pos, b: this.borders.state(level - 1)[child.type].mate[entry.pos] };
      const src: StrandSource = { chain: this.firstChain, borders: this.borders, lines: (lv, type) => this.lines(lv, type) };
      id = circuitName(src, start, this.borders.composition(level - 1, first.type).circuits[j].length, (lv) => this.crossings(lv + 1) <= NAME_BUDGET, (lv) => this.crossings(lv) <= NAME_BUDGET).id;
      this.circuits.set(key, id);
    }
    return id;
  }

  /**
   * How many pixels a side the picture is drawn at. A plain zoom draws it
   * larger, and curves then need more segments. True if the meshes have to
   * be built again.
   */
  /** Lines as straight segments, or as curves. True if the meshes have to be built again. */
  setStraight(on: boolean): boolean {
    if (on === this.straight) return false;
    this.straight = on;
    this.samples = this.options.samples ?? (on ? 1 : lineSamples(this.drawnFor));
    this.locals.clear();
    this.variants.clear();
    this.meshKeys.clear();
    this.restyled();
    this.cacheChanged = true;
    return true;
  }

  /** Drawn from the depoked metatiles (stable, or part way: `DepokeStep`), with the corner circles off too if `corners`, or the raw ones. True if the meshes have to be built again. */
  setDepoke(on: boolean, at: DepokeStep = STABLE, level = 0, corners = false): boolean {
    // part way through, only the level in view is drawn part way (`depokedLevels.ts`), and only up to `at.top`
    const stepLevel = at.iteration < Infinity && level <= at.top ? level : -1;
    if (on === this.depoke && corners === this.corners && stepsAt(at, stepLevel) === stepsAt(this.depokeAt, this.stepLevel) && stepLevel === this.stepLevel) return false;
    // the records of the other reduction's metatiles are not these
    if (corners !== this.corners) this.records.clear();
    this.depoke = on;
    this.corners = corners;
    this.depokeAt = at;
    this.stepLevel = stepLevel;
    this.depoked = null;
    this.depokedBorders = null;
    this.depokedFates = null;
    this.depokedNames.clear();
    this.loopCrossings.clear();
    this.locals.clear();
    // the camera moves with the clusters drawn
    this.tiling.setGeometry(this.geometry());
    this.tracked = null;
    // the two modes colour different lines: every supertile is placed again
    this.placed.clear();
    this.variants.clear();
    this.meshKeys.clear();
    this.cacheChanged = true;
    return true;
  }

  /** In the Depoked mode a supertile's instance names its mesh, and the mesh's name says where its turns end, which the line style and the size move: the instances are made again. */
  private restyled(): void {
    if (this.depoke) this.placed.clear();
  }

  setSize(unit: number): boolean {
    const size = curveUnit(this.options.unit, unit);
    if (size === this.drawnFor) return false;
    this.drawnFor = size;
    this.samples = this.options.samples ?? (this.straight ? 1 : lineSamples(size));
    this.locals.clear();
    this.variants.clear();
    this.meshKeys.clear();
    this.restyled();
    this.cacheChanged = true;
    return true;
  }

  /** The most crossings on the border of a level-`level` supertile. */
  crossings(level: number): number {
    if (this.depoke) { const s = this.depokedLevels().state(level); return Math.max(...HEX_TYPES.map((T) => s[T].mate.length)); }
    for (let l = this.counts.length; l <= level; l++) {
      const s = this.borders.state(l);
      this.counts.push(Math.max(...HEX_TYPES.map((T) => s[T].mate.length)));
    }
    return this.counts[level];
  }

  /** Levels climbed above L + 1 to name a strand's circuit: fewer where the borders above are large, none where they are too large. */
  climbAt(L: number): number {
    let c = 0;
    while (c < CLIMB && this.crossings(L + 1 + c) <= ID_BUDGET) c++;
    return c;
  }

  meshKey(L: number, type: HexType): string { return `${L}.${type}`; }

  private local(L: number, type: HexType): Local {
    const key = this.meshKey(L, type);
    let l = this.locals.get(key);
    if (!l) {
      const started = performance.now();
      // in the Depoked mode nothing here reads the full metatiles: each level is built from the depoked level below
      let mesh: PackedMesh, depoked: DepokedCluster | null = null, repack: Local['repack'] = null, lines: Pick<MorphCluster, 'strands' | 'loops'>;
      let perEdge: readonly number[], end: (pos: number) => { j: number; i: number }, cells: Local['cells'];
      if (this.depoke) {
        const d = this.depokedLevels();
        const source = d.source(L);
        const dc = localCluster(source, L, type, this.samples, this.straight, d.spacing(L, type));
        depoked = depokeCluster(dc, d.above(L, type), this.straight, source.composition(L, type));
        const it = depoked;
        mesh = packDepoked(key, dc, it);
        repack = (k, targets) => packDepoked(k, dc, it, 0, targets);
        lines = depoked.follow;
        cells = dc;
        perEdge = d.above(L, type).depoked.perEdge;
        const o = offsetsOf(perEdge);
        end = (pos) => { let j = 0; while (pos >= o[j + 1]) j++; return { j, i: pos - o[j] }; };
      } else {
        const c = localCluster(this.borders, L, type, this.samples, this.straight);
        mesh = packMesh(key, c, 0);
        lines = c;
        cells = c;
        perEdge = this.borders.state(L + 1)[type].perEdge;
        end = (pos) => this.borders.end(L + 1, type, pos);
      }
      const buildMs = performance.now() - started;
      const ends: number[] = [];
      for (const st of lines.strands) {
        const x = end(st.ends!.p), y = end(st.ends!.q);
        ends.push(x.j, x.i, y.j, y.i);
      }
      l = { L, mesh: { ...mesh, buildMs }, lines: { strands: lines.strands, loops: lines.loops }, ends: Int32Array.from(lines.strands, (st) => st.ends!.p), depoked, repack, cells };
      this.records.set(key, { key, type, level: L + 1, perEdge: [...perEdge], lines: ends, loops: lines.loops.length, segments: mesh.index.length / 6, buildMs });
      this.locals.set(key, l);
      this.cacheChanged = true;
      // a level far from the one shown (the lit lines of the cache panel reach down to the tiles) does not push out the meshes in view
      this.trim(Math.floor(this.cam.level));
    }
    return l;
  }

  mesh(L: number, type: HexType): PackedMesh { return this.local(L, type).mesh; }

  /**
   * The mesh a placed level-(L + 1) supertile is drawn with: its type's, or
   * in the Depoked mode, where its turns end at t = 1 depends on the
   * supertiles round it (`turnTargets`), the type's mesh with those targets.
   */
  meshOf(L: number, p: Placed): PackedMesh {
    const { key, targets } = this.drawnAs(L, p), l = this.local(L, p.node.type);
    if (key === l.mesh.key) return l.mesh;
    let m = this.variants.get(key);
    if (!m) this.variants.set(key, (m = l.repack!(key, targets)));
    return m;
  }

  meshKeyOf(L: number, p: Placed): string { return this.drawnAs(L, p).key; }

  /** The turns of a placed supertile, by index in `followLines(L, type).loops`, that end elsewhere at t = 1 than its type's mesh has them, and where. */
  turnsOf(L: number, p: Placed): ReadonlyMap<number, TurnTarget> { return this.drawnAs(L, p).targets; }

  private drawnAs(L: number, p: Placed): { key: string; targets: ReadonlyMap<number, TurnTarget> } {
    let level = this.meshKeys.get(L);
    if (!level) this.meshKeys.set(L, (level = new Map()));
    let out = level.get(p.key);
    if (!out) {
      const base = this.meshKey(L, p.node.type);
      const targets = this.depoke ? this.turnTargets(L, p.node) : new Map<number, TurnTarget>();
      const key = targets.size === 0 ? base : `${base}|${[...targets].map(([i, g]) => `${i}:${g.x.toFixed(6)},${g.y.toFixed(6)},${g.line ? 1 : 0}`).join(';')}`;
      level.set(p.key, (out = { key, targets }));
    }
    return out;
  }

  /**
   * Where each turn of a level-(L + 1) supertile ends at t = 1, by its index
   * in `follow.loops`, in the supertile's frame. A turn given up at a pair
   * is a U-turn into the supertile across the pair's side; that one has
   * taken the pair in, joining two of its lines there. Where it joined
   * two parts of a depoked line, the turn shrinks to the point where the
   * two meet, so that the line stays one curve while its parts close up;
   * where the joined run is itself a turn given up later, to where that one
   * goes, and so on; where it is a crossing the supertile across keeps, to
   * that crossing, so a turn shrinks into the line it is joined to even when
   * the two supertiles keep different crossings of the side. Turns that end
   * on a run the joins close go to its point and fade with it. A turn whose
   * supertile across gave up a turn at the same pair (the two close on each
   * other) keeps its own place.
   */
  turnTargets(L: number, node: Node): Map<number, TurnTarget> {
    const out = new Map<number, TurnTarget>();
    const d = this.local(L, node.type).depoked;
    if (!d) return out;
    for (const [index, start] of d.turns) {
      const g = this.turnLanding(L, node, start, new Set());
      if (g) out.set(index, g);
    }
    return out;
  }

  /**
   * Where a turn given up at the pair of composed crossing s goes at t = 1: where either crossing of the pair lands across
   * its side, s's first. `seen` holds the turns already on the way, so that turns given up at overlapping pairs on the two
   * sides, which land in each other, go on to the line one of them is joined to, or keep their places if none is.
   */
  private turnLanding(L: number, node: Node, s: number, seen: Set<string>): TurnTarget | null {
    const key = `${nodeKey(node)}|${s}`;
    if (seen.has(key)) return null;
    seen.add(key);
    return this.landing(L, node, s, seen) ?? this.landing(L, node, this.depokedLevels().above(L, node.type).partner[s], seen);
  }

  /** Where the crossing taken off at composed position x of a placed supertile is at t = 1, as the supertile across draws it, in this one's frame. */
  private landing(L: number, node: Node, x: number, seen: Set<string>): TurnTarget | null {
    const composed = this.depokedLevels().composed(L);
    const here = composed[node.type].perEdge, o = offsetsOf(here);
    let j = 0;
    while (x >= o[j + 1]) j++;
    const nb = across(this.chain, L + 1, node, j);
    if (!nb) return null;
    const there = this.local(L, nb.node.type).depoked!;
    const y = offsetsOf(composed[nb.node.type].perEdge)[nb.edge] + here[j] - 1 - (x - o[j]);
    const m = there.meets.get(y);
    if (!m) return null;
    let g: TurnTarget | null;
    // that run was given up as a turn itself: it goes where that one does
    if (m.kind === 'turn') g = this.turnLanding(L, nb.node, there.turns.get(m.index)!, seen);
    else g = { x: m.x, y: m.y, line: m.kind === 'line' };
    if (!g) return null;
    // the supertile across, in this one's frame: its corner nb.edge + 1 is this one's corner j, its corner nb.edge this one's j + 1
    const a = this.local(L, node.type).depoked!.corners, b = there.corners;
    const a0 = 2 * j, a1 = 2 * ((j + 1) % 6), b0 = 2 * nb.edge, b1 = 2 * ((nb.edge + 1) % 6);
    // z ↦ k·(z − B1) + A0, k = (A1 − A0) / (B0 − B1)
    const nx = a[a1] - a[a0], ny = a[a1 + 1] - a[a0 + 1], dx = b[b0] - b[b1], dy = b[b0 + 1] - b[b1 + 1], den = dx * dx + dy * dy;
    const kr = (nx * dx + ny * dy) / den, ki = (ny * dx - nx * dy) / den;
    const px = g.x - b[b1], py = g.y - b[b1 + 1];
    return { x: kr * px - ki * py + a[a0], y: ki * px + kr * py + a[a0 + 1], line: g.line };
  }

  /** The strands and closed circuits the mesh of (L, type) was packed from, in the supertile's own frames. */
  lines(L: number, type: HexType): Pick<MorphCluster, 'strands' | 'loops'> { return this.local(L, type).lines; }

  /** In the Depoked mode, clusters are built from the depoked level below (`depokedLevels.ts`); otherwise from the full borders. */
  private geometry(): Geometry | null {
    if (!this.depoke) return null;
    const d = this.depokedLevels();
    return (level, type) => ({ source: d.source(level), spacing: d.spacing(level, type) });
  }

  /** The reduction the depoked levels are built with. */
  private reduce(): ReduceOptions { return this.corners ? { corners: 'circles' } : {}; }

  private depokedLevels(): Depoked { return (this.depoked ??= new Depoked(this.options.rule, this.options.combo, this.borders, stepsAt(this.depokeAt, this.stepLevel), this.stepLevel, this.reduce())); }

  /**
   * What a trail walks: in the Depoked mode the depoked lines, level by
   * level (`depokeCluster`'s `follow` and `comp`), otherwise the raw ones.
   * A turn given up at a level goes up to the point where the depoked line
   * across its side is joined.
   */
  followSource(): StrandSource {
    if (!this.depoke) return { chain: this.firstChain, borders: this.borders, lines: (level, type) => this.lines(level, type) };
    const d = this.depokedLevels();
    return {
      chain: this.firstChain,
      borders: { state: (level: number) => d.state(level), composition: (level: number, type: HexType) => this.local(level, type).depoked!.comp } as StrandSource['borders'],
      lines: (level, type) => this.followLines(level, type),
      turnUp: (level, parent, index) => {
        const at = this.local(level, parent.type).depoked!.turns.get(index);
        if (at === undefined) return null;
        const composed = d.composed(level), o = offsetsOf(composed[parent.type].perEdge);
        let j = 0;
        while (at >= o[j + 1]) j++;
        const nb = across(this.firstChain, level + 1, parent, j);
        if (!nb) return null;
        const ob = offsetsOf(composed[nb.node.type].perEdge);
        const join = this.local(level, nb.node.type).depoked!.joins.get(ob[nb.edge] + composed[parent.type].perEdge[j] - 1 - (at - o[j]));
        if (!join) return null;
        const line = this.followLines(level, nb.node.type).strands[join.index];
        return { level: level + 1, node: nb.node, a: line.ends!.p, b: line.ends!.q, u: join.u };
      },
    };
  }

  /** Levels of borders built: full ones (with their crossings in all) and depoked ones. */
  held(): { raw: number; rawCrossings: number; depoked: number } {
    let rawCrossings = 0;
    for (let l = 0; l < this.borders.built(); l++) { const s = this.borders.state(l); for (const T of HEX_TYPES) rawCrossings += s[T].mate.length; }
    return { raw: this.borders.built(), rawCrossings, depoked: this.depoked?.levels() ?? 0 };
  }

  /**
   * The next step of depoking from `at` drawn on the level-L supertiles of `placed`
   * (instances of level L), at t = 0, in the level's frame: four vertices
   * per segment as the meshes have them, the t = 0 ends where the line is
   * before the step and the t = 1 ends where it goes (`depoke/model.ts`,
   * `tween`). A supertile whose type takes no step there keeps its lines, as
   * does every one when the level `waits` (takes no step at this iteration).
   */
  stepOverlay(L: number, placed: readonly Placed[], at: DepokeStep, waits = false): Float32Array {
    const d = new Depoked(this.options.rule, this.options.combo, this.borders, stepsAt(at, L), L <= at.top ? L : -1, this.reduce()), state = d.state(L);
    const tweens = new Map<HexType, Tween>();
    const tweenOf = (T: HexType): Tween => {
      let tw = tweens.get(T);
      if (!tw) {
        const it = waits ? null : d.nextStep(L, T);
        tweens.set(T, (tw = it ? tween(state[T], it) : still(state[T])));
      }
      return tw;
    };
    const parts: Float32Array[] = [];
    let total = 0;
    for (const p of placed) {
      const inst = this.instance(L, p), m = inst.from, geo = this.local(L, p.node.type).cells;
      for (const cell of geo.cells) {
        const tw = tweenOf(cell.type), F = geo.from;
        // the regular hexagon of model.ts onto the child's hexagon at t = 0, by its corners 0, 1 and 2, then into the level's frame
        const c0 = cell.corners[0], c1 = cell.corners[1], c2 = cell.corners[2];
        const A = affineFrom(F[2 * c0], F[2 * c0 + 1], F[2 * c1], F[2 * c1 + 1], F[2 * c2], F[2 * c2 + 1]);
        const put = (x: number, y: number, out: Float32Array, at: number): void => {
          const px = A[0] * x + A[1] * y + A[2], py = A[3] * x + A[4] * y + A[5];
          out[at] = m[0] * px - m[1] * py + m[2];
          out[at + 1] = m[1] * px + m[0] * py + m[3];
        };
        let segs = 0;
        for (const f of tw.from) segs += f.length / 2 - 1;
        const verts = new Float32Array(segs * 4 * VERTEX_FLOATS);
        let n = 0;
        tw.from.forEach((f, li) => {
          const t = tw.to[li];
          for (let k = 0; k + 1 < f.length / 2; k++) {
            for (let v = 0; v < 4; v++) {
              const o = (n * 4 + v) * VERTEX_FLOATS;
              put(f[2 * k], f[2 * k + 1], verts, o); put(f[2 * k + 2], f[2 * k + 3], verts, o + 2);
              put(t[2 * k], t[2 * k + 1], verts, o + 4); put(t[2 * k + 2], t[2 * k + 3], verts, o + 6);
              verts[o + 8] = v >> 1; verts[o + 9] = v & 1 ? 1 : -1; verts[o + 10] = 0;
            }
            n++;
          }
        });
        parts.push(verts);
        total += verts.length;
      }
    }
    const out = new Float32Array(total);
    let off = 0;
    for (const v of parts) { out.set(v, off); off += v.length; }
    return out;
  }

  /** By `level|node|line`: the circuit a depoked line is on, or null if none is found within the climb. */
  private readonly depokedNames = new Map<string, string | null>();

  /** By (level, type): a composed crossing of each loop of `follow` that reaches the border (a turn, a corner arc, a run the joins close). */
  private readonly loopCrossings = new Map<string, Map<number, number>>();

  /**
   * Where loop `index` of a level-(level + 1) supertile in the Depoked mode
   * (node written against the first chain) goes on. A turn, a corner arc or
   * a run the joins close is made of composed lines that reach the border:
   * the circuit they are on is walked across the sides, composed line by
   * composed line, as `next` walks it. If it comes onto a depoked line of
   * a supertile across, the climb goes on from there (`pos`); if it comes
   * back round, it closes at this level and is named by the least of its
   * parts' names, so every part has the one name. A circuit closed inside
   * has its own name.
   */
  private depokedLoopEnd(level: number, parent: Node, index: number): { name: string } | { pos: Pos } {
    const own = `${level + 1}|${nodeKey(parent)}|${index}`;
    const start = this.loopCrossing(level, parent.type, index);
    if (start === undefined) return { name: own };
    const d = this.depokedLevels(), composed = d.composed(level);
    const home = nodeKey(parent);
    let node = parent, x = start, best = own;
    for (let k = 0; k < WALK_PARTS; k++) {
      // across the side of crossing x
      const o = offsetsOf(composed[node.type].perEdge);
      let j = 0;
      while (x >= o[j + 1]) j++;
      const nb = across(this.firstChain, level + 1, node, j);
      if (!nb) return { name: own };
      const z = offsetsOf(composed[nb.node.type].perEdge)[nb.edge] + composed[node.type].perEdge[j] - 1 - (x - o[j]);
      const m = this.local(level, nb.node.type).depoked!.meets.get(z);
      if (!m) return { name: own };
      if (m.kind === 'line') {
        const line = this.followLines(level, nb.node.type).strands[m.index];
        return { pos: { level: level + 1, node: nb.node, a: line.ends!.p, b: line.ends!.q, u: 0.5 } };
      }
      // along the composed line from z to its other end
      const y = d.above(level, nb.node.type).composed.mate[z];
      if (nodeKey(nb.node) === home && y === start) return { name: best };
      const name = `${level + 1}|${nodeKey(nb.node)}|${m.index}`;
      if (name < best) best = name;
      node = nb.node;
      x = y;
    }
    return { name: own };
  }

  private loopCrossing(level: number, type: HexType, index: number): number | undefined {
    const key = `${level}|${type}`;
    let m = this.loopCrossings.get(key);
    if (!m) {
      m = new Map();
      for (const [x, meet] of this.local(level, type).depoked!.meets) if (meet.kind !== 'line' && !m.has(meet.index)) m.set(meet.index, x);
      this.loopCrossings.set(key, m);
    }
    return m.get(index);
  }

  /**
   * A supertile in the Depoked mode, coloured by the depoked lines alone: a
   * line is climbed (`up`, a turn across to the line it joins) until it is
   * on a loop that closes inside an ancestor, and takes that loop's colour;
   * one that does not close within the climb is drawn as open.
   */
  private depokedInstance(L: number, p: Placed): Instance {
    const { lines } = this.local(L, p.node.type), mesh = this.meshOf(L, p);
    const src = this.followSource();
    const node = this.toFirst(L + 1, p.node);
    const colours = new Uint8Array(4 * (mesh.strandCount + mesh.loopCount));
    const climb = (start: Pos, key: string): string | null => {
      const hit = this.depokedNames.get(key);
      if (hit !== undefined) return hit;
      let at: Pos | null = start, name: string | null = null;
      for (let k = 0; k <= CLIMB && at && name === null; k++) {
        const s = seat(src, at);
        if (s.loop) {
          const r = this.depokedLoopEnd(at.level, s.parent, s.index);
          if ('pos' in r) at = r.pos; else name = r.name;
        } else at = up(src, at);
      }
      this.depokedNames.set(key, name);
      return name;
    };
    let open = 0;
    const paint = (i: number, name: string | null): void => {
      if (name === null) { open++; return; }
      colours.set([...textColour(name), 255], 4 * i);
    };
    lines.strands.forEach((l, i) => paint(i, climb({ level: L + 1, node, a: l.ends!.p, b: l.ends!.q, u: 0.5 }, `${L + 1}|${nodeKey(node)}|${l.ends!.p}`)));
    lines.loops.forEach((_, j) => {
      const r = this.depokedLoopEnd(L, node, j);
      paint(mesh.strandCount + j, 'pos' in r ? climb(r.pos, `${r.pos.level}|${nodeKey(r.pos.node)}|${Math.min(r.pos.a, r.pos.b)}`) : r.name);
    });
    const f = fromXf(p), t = toXf(this.tiling.morph(L).sim, p);
    return { key: p.key, mesh: mesh.key, from: [f.re, f.im, f.tx, f.ty], to: [t.re, t.im, t.tx, t.ty], colours, open, unknown: 0 };
  }

  /**
   * In the Depoked mode, `links` more links of the climb from a point of a
   * depoked line to the loop it closes on, as `depokedInstance` climbs (up,
   * and a turn given up across to the line it joins). The climb has no
   * end of its own: it stops when the line is on a loop, or when the
   * depoked borders have repeated and the line's fate (`Fates`) is that it
   * closes on no chain. Until then `stat` is null and `at` is where it has
   * got to.
   *
   * A closed circuit's tiles fully expanded are counted in this tiling
   * (`closedCircuit`).
   */
  climbCircuit(from: Pos, links: number): { at: Pos; stat: CircuitStat | null } {
    const src = this.followSource();
    let at = from;
    for (let k = 0; k < links; k++) {
      const s = seat(src, at);
      if (s.loop) {
        const t: Pos | null = src.turnUp?.(at.level, s.parent, s.index) ?? null;
        if (t) { at = t; continue; }
        return { at, stat: this.closedCircuit(src, { level: at.level, node: at.node, a: at.a, b: at.b }) };
      }
      if (this.closesOnNoChain(at)) return { at, stat: { kind: 'open' } };
      at = up(src, at)!;
    }
    return { at, stat: null };
  }

  /**
   * A closed circuit's tiles: its depoked lines one level below where it
   * closes, once round, counted in this tiling (`circuitTilesInTiling`):
   * every turn a line takes in is counted in the supertile that lies across
   * here, so the count is exact even where the neighbours that could lie
   * across hold turns of different counts.
   */
  private closedCircuit(src: StrandSource, line: Line): CircuitStat {
    const cycle = cycleFrom(src, line, Infinity)!;
    const chain = this.firstChain;
    const tiling: Tiling<Node> = {
      key: nodeKey,
      type: (n) => n.type,
      across: (level, n, j) => across(chain, level, n, j),
      child: (level, n, slot) => childOf(chain, level, n, slot)!,
    };
    const tiles = circuitTilesInTiling(this.options.rule, this.options.combo, tiling, cycle.map((l) => ({ level: l.level, node: l.node, pos: l.a })), this.reduce());
    const at: CircuitAt = { chain: this.options.chain ?? { leaf: 'Delta', links: [], seed: this.options.seed ?? 7 }, level: line.level, node: line.node.up.map((l) => l.slot), a: line.a };
    return { kind: 'closed', closesAt: line.level + 1, lines: cycle.length, tiles: tiles.toString(), at };
  }

  private depokedBorders: Borders | null = null;
  private depokedFates: Fates | null = null;

  /** Whether a depoked line closes on no chain: known once the depoked borders up to its level have repeated. */
  private closesOnNoChain(at: Pos): boolean {
    const b = (this.depokedBorders ??= new Borders(this.options.rule, this.options.combo, { depoked: true, ...this.reduce() }));
    b.id(at.level + 1);
    this.depokedFates ??= Fates.of(b);
    return this.depokedFates?.fate(at.level, at.node.type, at.a).kind === 'never';
  }

  /**
   * A tile on the strand through a point of a depoked line, found top down
   * along one branch: the depoked line below it at each level (`down`), then
   * at level 0 the full line of the tile that the depoked one starts with
   * (`depokedLines`). The line is that tile's, in its full border positions.
   */
  tileOn(start: Pos): Line {
    const src = this.followSource();
    let at = start;
    while (at.level > 0) at = down(src, { ...at, u: 0.5 });
    const full = depokedLines(this.options.rule, this.options.combo, 0, at.node.type, this.reduce()).at;
    const a = full[at.a], mate = this.borders.state(0)[at.node.type].mate;
    return { level: 0, node: at.node, a, b: mate[a] };
  }

  /** The lines a trail walks in a level-(L + 1) supertile of a type: the depoked ones in the Depoked mode. */
  followLines(L: number, type: HexType): Pick<MorphCluster, 'strands' | 'loops'> { return this.local(L, type).lines; }

  /** Drop the levels furthest from L, the level shown, while the cache is over its size. */
  private trim(L: number): void {
    let total = 0;
    for (const l of this.locals.values()) total += l.mesh.index.length / 6;
    while (total > (this.options.cacheSegments ?? CACHE_SEGMENTS)) {
      let far: Local | null = null;
      for (const l of this.locals.values()) if (Math.abs(l.L - L) > 1 && (!far || Math.abs(l.L - L) > Math.abs(far.L - L))) far = l;
      if (!far) return;
      this.locals.delete(far.mesh.key);
      for (const k of [...this.variants.keys()]) if (k.startsWith(`${far.mesh.key}|`)) this.variants.delete(k);
      total -= far.mesh.index.length / 6;
    }
  }

  /** The highest level of a metatile ever built; 0 if none has been. */
  highestCached(): number {
    let top = 0;
    for (const r of this.records.values()) top = Math.max(top, r.level);
    return top;
  }

  /** True once after the cache has changed. */
  takeCacheChange(): boolean { const c = this.cacheChanged; this.cacheChanged = false; return c; }

  /** The tiles themselves, as metatiles of level 0. */
  private tiles(): Record[] {
    if (!this.level0) {
      const state = this.borders.state(0);
      this.level0 = HEX_TYPES.map((type) => ({
        key: `tile.${type}`, type, level: 0, perEdge: [...state[type].perEdge],
        lines: this.borders.lines(0, type).flatMap((l) => [l.from.j, l.from.i, l.to.j, l.to.i]),
        loops: 0, segments: 0, buildMs: 0,
      }));
    }
    return this.level0;
  }

  /**
   * The tiles and every metatile ever built, lowest level first, each
   * compared with every one before it (`metaSame.ts`). Read from the kept
   * records, not from the mesh cache.
   */
  cached(): CachedMetatile[] {
    const built = [...this.records.values()].sort((a, b) => a.level - b.level || HEX_TYPES.indexOf(a.type) - HEX_TYPES.indexOf(b.type));
    const all = [...this.tiles(), ...built];
    const like = likeness(all.map((r) => ({ perEdge: r.perEdge, pairs: r.lines })));
    return all.map((r, i) => ({ ...r, sameAs: all[like[i].sameAs].key, mirrorOf: like[i].mirrorOf < 0 ? '' : all[like[i].mirrorOf].key }));
  }

  /** The supertiles to draw for a camera of level L (any t), for a view `width` by `height` pixels at `unit` pixels a side. */
  around(L: number, cam: Camera, width: number, height: number, unit = this.options.unit): Placed[] {
    const m = this.tiling.morph(L);
    const reach = Math.hypot(width, height) / 2 / (unit / SCALE) + 4 * SCALE;
    const b = m.back;
    return m.layout.within(b.re * cam.x - b.im * cam.y + b.cx, b.im * cam.x + b.re * cam.y + b.cy, reach / SCALE);
  }

  /** A camera of level L, in the frame of level L + 1: where the supertiles nearest the view's centre are. */
  centreAbove(L: number, cam: Camera): Pt {
    const b = this.tiling.morph(L).back;
    return { x: b.re * cam.x - b.im * cam.y + b.cx, y: b.im * cam.x + b.re * cam.y + b.cy };
  }

  /** r, g, b, a for a strand in the state given. */
  private paint(st: Strand): [number, number, number, number] {
    if (st.kind === 'closed') {
      let h = 2166136261;
      for (let i = 0; i < st.id.length; i++) h = Math.imul(h ^ st.id.charCodeAt(i), 16777619);
      return [...circuitColour({ closed: true, level: h & 0xffff, type: 'Gamma', circuit: h >>> 16, in: st.id }), 255];
    }
    return st.kind === 'open' ? [0, 0, 0, 0] : [0, 0, 0, UNKNOWN];
  }

  /**
   * True when no strand of this combination ever closes: the borders repeat
   * from some level on and no supertile of any level up to there has a
   * circuit closing inside it. Any closed circuit, wherever it lies, also
   * lies whole inside some supertile somewhere in the tiling, so there is
   * none. False when the borders grow or some circuit closes.
   */
  neverCloses(): boolean {
    if (this.never === null) {
      this.never = false;
      const seen = new Set<number>();
      for (let l = 0; l < 64; l++) {
        if (this.crossings(l) > ID_BUDGET) break;
        const id = this.borders.id(l);
        if (seen.has(id)) { this.never = true; break; }
        seen.add(id);
        if (Object.values(this.borders.circuits(l)).some((n) => n > 0)) break;
      }
    }
    return this.never;
  }

  /** Strands still being walked. */
  strandsWaiting(): number { return this.walking.length; }

  /**
   * Walk the strands not yet worked out, each in turn, for at most `steps`
   * steps in all (and `ms` milliseconds, if given). A strand that comes
   * back to its start is closed: every line of it is given the circuit's
   * name. Returns the instances whose colours changed.
   */
  resolveStrands(steps: number, ms = Infinity): Recoloured[] {
    const src: StrandSource = { chain: this.firstChain, borders: this.borders, lines: (level, type) => this.lines(level, type) };
    const nameOf = (l: Line): string => `${l.level}|${lineKey(l)}`;
    const started = performance.now();
    const done = new Set<string>();
    let left = steps;
    while (left > 0 && this.walking.length > 0 && performance.now() - started < ms) {
      const key = this.walking.shift()!;
      const st = this.strands.get(key);
      if (!st || st.kind !== 'walking') { done.add(key); continue; }
      const startName = nameOf(st.start);
      let closed = false, ended = false;
      for (let n = 0; n < SLICE && left > 0; n++, left--) {
        const to = nextLine(src, st.at);
        st.steps++;
        if (!to) { ended = true; break; }
        const name = nameOf(to);
        if (name === startName) { closed = true; break; }
        if (name < st.low) st.low = name;
        st.at = to;
      }
      if (closed) {
        // its name does not depend on the level it was walked at (`circuitName.ts`), so its colour is the same at every zoom
        const named = circuitName(src, st.start, st.steps, (lv) => this.crossings(lv + 1) <= NAME_BUDGET, (lv) => this.crossings(lv) <= NAME_BUDGET);
        // once more round, giving every line of the circuit that name
        const result: Strand = { kind: 'closed', id: named.id, size: st.steps };
        let line: Line = st.start;
        for (let n = 0; n < st.steps; n++) {
          const name = nameOf(line);
          this.strands.set(name, result);
          done.add(name);
          line = nextLine(src, line)!;
        }
        left -= st.steps;
      } else if (ended) {
        // the tiling has nothing across that edge: the strand stops there
        this.strands.set(key, { kind: 'open' });
        done.add(key);
      } else {
        this.walking.push(key);
      }
    }
    if (done.size === 0) return [];
    this.walking = this.walking.filter((k) => this.strands.get(k)?.kind === 'walking');
    const out: Recoloured[] = [];
    for (const [level, insts] of this.placed) {
      for (const inst of insts.values()) {
        const names = this.named.get(inst);
        if (!names) continue;
        let changed = false, open = 0, unknown = 0;
        names.forEach((name, i) => {
          if (name === null) { if (inst.colours[4 * i + 3] === 0) open++; return; }
          const st = this.strands.get(name)!;
          if (done.has(name)) { inst.colours.set(this.paint(st), 4 * i); changed = true; }
          const a = inst.colours[4 * i + 3];
          if (a === 0) open++; else if (a === UNKNOWN) unknown++;
        });
        if (changed) {
          (inst as { open: number; unknown: number }).open = open;
          (inst as { open: number; unknown: number }).unknown = unknown;
          out.push({ level, key: inst.key, colours: inst.colours.slice(), open, unknown });
        }
      }
    }
    return out;
  }

  /** Whether strand i of a placed level-(L + 1) supertile closes inside some supertile within the climb (`strandId`). */
  closesWithin(L: number, p: Placed, i: number): boolean {
    return strandId(this.chain, this.borders, L + 1, p.node, this.local(L, p.node.type).ends[i], this.climbAt(L)).closed;
  }

  instance(L: number, p: Placed): Instance {
    let level = this.placed.get(L);
    if (!level) this.placed.set(L, (level = new Map()));
    let inst = level.get(p.key);
    if (inst) return inst;
    if (this.depoke) {
      inst = this.depokedInstance(L, p);
      level.set(p.key, inst);
      return inst;
    }
    const { mesh, ends } = this.local(L, p.node.type);
    const colours = new Uint8Array(4 * (mesh.strandCount + mesh.loopCount));
    const climb = this.climbAt(L);
    let open = 0;
    // the supertile's ancestors, as far up as the climb goes
    const above: Node[] = [p.node];
    const ancestor = (level: number): Node => {
      while (above.length <= level - (L + 1)) above.push(parentOf(this.chain, L + above.length, above[above.length - 1]));
      return above[level - (L + 1)];
    };
    let unknown = 0;
    const names: (string | null)[] = [];
    ends.forEach((pos, i) => {
      const id = strandId(this.chain, this.borders, L + 1, p.node, pos, climb);
      if (id.closed) { colours.set(this.paint({ kind: 'closed', id: this.circuitId(id.level, ancestor(id.level), id.circuit), size: 0 }), 4 * i); names.push(null); return; }
      // no supertile within the climb holds it: it may still close across their borders
      if (this.neverCloses()) { open++; names.push(null); return; }
      const node = this.toFirst(id.level, ancestor(id.level));
      const key = `${id.level}|${nodeKey(node)}|${id.pos}`;
      names.push(key);
      let st = this.strands.get(key);
      if (!st) {
        const line: Line = { level: id.level, node, a: id.pos, b: this.borders.state(id.level)[node.type].mate[id.pos] };
        this.strands.set(key, (st = { kind: 'walking', start: line, at: line, steps: 0, low: key }));
        this.walking.push(key);
      }
      const c = this.paint(st);
      colours.set(c, 4 * i);
      if (c[3] === 0) open++; else if (c[3] === UNKNOWN) unknown++;
    });
    for (let j = 0; j < mesh.loopCount; j++) colours.set(this.paint({ kind: 'closed', id: this.circuitId(L + 1, p.node, j), size: 0 }), 4 * (mesh.strandCount + j));
    const f = fromXf(p), t = toXf(this.tiling.morph(L).sim, p);
    inst = { key: p.key, mesh: mesh.key, from: [f.re, f.im, f.tx, f.ty], to: [t.re, t.im, t.tx, t.ty], colours, open, unknown };
    this.named.set(inst, names);
    level.set(p.key, inst);
    return inst;
  }

  /** The module's camera for a level and the anchor's place on screen (pixels from the centre, y up). */
  camera(level: number, screen: Pt, unit = this.options.unit): Camera {
    const offset = frameOffset(this.turn(Math.floor(level)), screen);
    return resolve(this.tiling, { ...zoomAnchored(this.tiling, this.cam, level), offset }, unit);
  }

  /**
   * A tile under a point of the screen (pixels from the centre, y up) at a
   * level, and whether it is the tile under the point. Layouts are built out
   * from the first tile, a level's distances SCALE times the level above's;
   * past `TILE_REACH` the descent stops and the answer is a tile of the
   * lowest supertile found under the point. Null if the point is out of reach.
   */
  tileUnder(level: number, screen: Pt, unit = this.options.unit): { node: Node; exact: boolean } | null {
    try {
      const L = Math.floor(level);
      let at = anchored(this.tiling, this.camera(level, screen, unit), unit);
      let l = L;
      while (l > 0) {
        const p = at.anchor[0];
        if (Math.hypot(p.x, p.y) * SCALE > TILE_REACH) break;
        at = zoomAnchored(this.tiling, at, l - 1);
        l--;
      }
      const p = at.anchor[0];
      let best: Placed | null = null, d = Infinity;
      for (const q of this.tiling.layout(l).within(p.x, p.y, 1.05)) {
        const e = Math.hypot(fx(q.at) - p.x, fy(q.at) - p.y);
        if (e < d) { d = e; best = q; }
      }
      if (!best) return null;
      let node = best.node;
      for (let k = l; k > 0; k--) {
        let child: Node | null = null;
        for (let slot = 0; slot < 8 && !child; slot++) child = childOf(this.chain, k, node, slot);
        node = child!;
      }
      return { node, exact: l === 0 };
    } catch {
      return null;
    } finally {
      this.tiling.keep(Math.max(0, Math.floor(this.cam.level) - 2), Math.floor(this.cam.level) + 2);
    }
  }

  /** Move the camera's level; what is kept follows it. */
  setLevel(L: number): void {
    if (Math.floor(this.cam.level) === L) return;
    this.cam = zoomAnchored(this.tiling, this.cam, L);
    this.tiling.keep(Math.max(0, L - 2), L + 2);
    for (const k of [...this.placed.keys()]) if (k < L - 1 || k > L + 1) this.placed.delete(k);
    for (const k of [...this.meshKeys.keys()]) if (k < L - 1 || k > L + 1) this.meshKeys.delete(k);
  }

  /** Anchor on another point of the screen without moving the view. False if that point is out of reach. */
  reanchor(level: number, screen: Pt, next: Pt, unit = this.options.unit): boolean {
    this.setLevel(Math.floor(level));
    const turn = this.turn(Math.floor(level));
    try {
      this.cam = reanchor(this.tiling, { ...this.cam, level, offset: frameOffset(turn, screen) }, unit, frameOffset(turn, next));
      return true;
    } catch {
      return false;
    }
  }

  reset(): void {
    // back to the first tile: the first chain, and its frames
    this.chain = this.firstChain;
    this.joins = 0;
    this.tiling = new MetaTiling(this.chain, this.borders, 1, false, this.geometry());
    this.turnFrom = { level: 0, angle: 0 };
    this.turns = new Map();
    this.cam = this.home();
    const L = Math.floor(this.cam.level);
    this.tiling.keep(Math.max(0, L - 2), L + 2);
    this.placed.clear();
    this.meshKeys.clear();
  }

  /** The anchor at the camera's level and the levels either side, where they are drawn and in reach. */
  tracks(): Tracks {
    if (this.tracked && this.tracked.cam === this.cam) return this.tracked.out;
    const L = Math.floor(this.cam.level);
    const entries: Track[] = [];
    for (const l of [L - 1, L, L + 1]) {
      if (l < 0) continue;
      try {
        const at = zoomAnchored(this.tiling, this.cam, l);
        const p = at.anchor[l - at.base];
        const q = fromMaterial(this.tiling.morph(l), 1, p.x, p.y);
        if (q) entries.push({ level: l, p, q, turn: this.turn(l) });
      } catch {
        // out of reach at that level: no track, and the page does not go there
      }
    }
    const out: Tracks = { entries, openAt: L + 1 + this.climbAt(L) };
    this.tracked = { cam: this.cam, out };
    return out;
  }
}
