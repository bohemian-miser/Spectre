/**
 * The Meta Explorer's canvas: input, the camera, the worker and the frame
 * loop. No React.
 *
 * The camera is the module's anchored camera. The worker holds the anchor's
 * material points; this side holds the level and the anchor's place on
 * screen, and works out the view inside a level from the worker's tracks
 * (`track.ts`). Zooming changes the level, panning the anchor's place, and
 * neither touches a buffer: a frame sets uniforms and draws.
 *
 * A level is entered only once the worker has sent its track, meshes and
 * supertiles, so a fast zoom waits at a level boundary instead of drawing
 * a level that is not there yet.
 *
 * Following. A tap on a line starts a trail there (`follow.ts`, held by the
 * worker). While it walks, each frame asks the worker to move the head on
 * by the pace, in lines of the level shown, and with Follow on pans the
 * view so the head comes to the centre. The head is a point of the picture
 * at every level, so this goes on through level switches. Zooming stays
 * with the wheel; a pointer held down pauses both the walk and the pan.
 */
import { STABLE, stepsAt, type DepokeStep } from '../depokeStep';
import type { ChainSpec } from '../address';
import type { TrailStatus } from '../follow';
import type { Camera, Pt } from '../scene';
import { SCALE } from '../shape';
import { VERTEX_FLOATS, curveUnit, type CachedMetatile, type CircuitStat, type Focus, type Track } from './engine';
import { trailSegment, type TrailLevel } from './followEngine';
import { createMetaRenderer, type Look, type MetaRenderer } from './glRenderer';
import type { CacheLit, ChainLine, FromWorker, ToWorker, TrailMessage } from './protocol';
import type { State } from '../../period/period';
import { KINDS, rangeOf, sampleSegment, type Kind, type SegmentSample } from './sample';
import { LEVELS_PER_WHEEL_PIXEL, resolveTrack } from './track';

/** From this many supertiles in view the page shows how many are drawn so far, and redraws a few times a second while they arrive. */
const COUNTED = 1000;
/** From this many it says that memory may run out. It still draws them. */
const MANY = 200_000;
/** How close to the next level a camera may come while that level is not entered. */
const BELOW = 1e-9;
/** A tap picks the line within this many pixels, as in the Explorer. */
export const TAP_RADIUS = 16;
const TAP_MOVE = 4;
const TAP_MS = 700;
/** Lines a second, of the level shown: the Explorer's default pace and its range; full speed is the top of the range. */
export const DEFAULT_PACE = 24;
export const MIN_PACE = 1;
export const MAX_PACE = 1000;
/**
 * The view's time constant toward the head, in milliseconds at damping 1.
 * A frame of length s closes the share α = 1 − e^(−s/τ) of the gap to the
 * head, and then moves on by the head's own measured speed for the rest,
 * v·s·(1 − α): a head moving steadily stays in the middle, at any frame
 * rate, where closing the gap alone would trail it by v·τ.
 */
const FOLLOW_MS = 140;
/** The head's speed is averaged over about this long, in milliseconds. */
const SPEED_MS = 250;
/** A frame longer than this counts as this long: the walk and the pan do not leap after a stall. */
const LONGEST_FRAME = 250;
/** Below this many pixels from the centre the head is where it should be. */
const SETTLED = 0.4;

/** What the page shows of a trail. */
export interface TrailView {
  readonly status: TrailStatus;
  /** Lines the head has entered. */
  readonly lines: number;
  /** Whether the strand has a line at the level shown (a circuit has none above the level it closes in). */
  readonly here: boolean;
  /** The walk goes on only while its head is in view, and it is not. */
  readonly offscreen: boolean;
  /** In the Depoked mode, the circuit the line picked is on (`MetaEngine.climbCircuit`). */
  readonly circuit: CircuitStat | null;
}

export interface ViewState {
  readonly webgl: boolean;
  readonly level: number;
  /** The morph shown, and how far along it is. */
  readonly L: number;
  readonly t: number;
  /** Building, or waiting for the worker. */
  readonly busy: boolean;
  /** While the zoom waits for a level to be built: that level (the level of its hexagons). The picture stays on the last level meanwhile. */
  readonly building: number | null;
  /** Plain zoom: the level and morph are held, and the wheel only scales the picture. */
  readonly plain: boolean;
  /** While a view of a thousand supertiles or more is filling in: how many are drawn so far. */
  readonly drawing: number | null;
  /** The view takes in so many supertiles that the browser may run out of memory. */
  readonly many: boolean;
  /** Strands still open at this level are drawn as open. */
  readonly openAt: number;
  /** Whether the supertiles loaded for this level have open strands, and lines on closed circuits. */
  /** Whether the supertiles loaded for this level have strands that never close, lines on closed circuits, and strands not worked out yet. */
  readonly open: boolean;
  readonly closed: boolean;
  readonly unknown: boolean;
  /** Strands the worker is still walking, to find whether they close. */
  readonly working: number;
  readonly error: string | null;
  readonly trail: TrailView | null;
}

export interface BuildNote { mesh: number; segments: number; meshes: number; instances: number; placed: number }

export interface MetaHook {
  readonly rule: string;
  readonly combo: string;
  /** Pixels to a level-L side at t = 0: the page's own size times the plain zoom. */
  readonly unit: number;
  /** The size curves are sampled for. */
  readonly curveUnit: number;
  readonly plain: boolean;
  /** Lines are drawn as straight segments. */
  readonly straight: boolean;
  /** Each supertile is drawn from the depoked metatiles. */
  readonly depoke: boolean;
  /** With `depoke`: the corner circles are off too. */
  readonly corners: boolean;
  /** How far: `DepokeStep`. */
  readonly depokeStep: DepokeStep;
  /** The phase of every frame of a step of depoking drawn on the board so far. */
  readonly stepPhases: readonly number[];
  readonly camera: Camera | null;
  /** The angle, in radians, the camera's frame is drawn at: screen = turn · (point − camera) · scale. */
  readonly turn: number;
  readonly level: number;
  readonly t: number;
  /** Vertices sent to the GPU in the last frame. */
  readonly vertexCount: number;
  /** Supertiles drawn in the last frame, and meshes they share. */
  readonly instanceCount: number;
  readonly meshCount: number;
  readonly busy: boolean;
  readonly building: number | null;
  /** How many times the root has been moved under the camera. */
  readonly roots: number;
  readonly edges: boolean;
  /** Milliseconds between frames while the picture was moving; `clearFrames` empties it. */
  readonly frames: readonly number[];
  /** Milliseconds of this thread spent in each of those frames: camera, uniforms and draw calls. */
  readonly frameCpu: readonly number[];
  clearFrames(): void;
  /** Per level: milliseconds to build its meshes and to place its supertiles, and their sizes. */
  readonly builds: Readonly<Record<number, BuildNote>>;
  readonly cached: readonly CachedMetatile[];
  /** Lines in the last frame: how many, how many are drawn as open, and the least opacity among them. */
  stats(): { strands: number; open: number; closed: number; unknown: number; fading: number; minLineOpacity: number; edgeOpacity: number };
  /** Strands the worker is still walking. */
  readonly working: number;
  /** `n` segments spread over what the last frame drew (all of them if n is Infinity), from the floats the GPU has. */
  sample(n: number, kind?: Kind): SegmentSample[];
  /** What the worker holds of the borders (`MetaEngine.held`). */
  held(): Promise<Omit<Extract<FromWorker, { type: 'held' }>, 'type' | 'id'>>;
  /** The line a tap at a point of the canvas would pick (CSS pixels from its top left corner). */
  lineAt(x: number, y: number): Picked | null;
  /** A drawn point (level-L frame, at the camera's t) in CSS pixels from the canvas's top left corner. */
  toCanvas(x: number, y: number): Pt | null;
  readonly follow: boolean;
  /** `mark`: the part drawn wider, as trail coordinates. */
  readonly trail: (TrailView & { readonly id: number; readonly tau: readonly [number, number]; readonly mark: readonly [number, number] | null }) | null;
  /** The trail's head as the last frame drew it, in CSS pixels from the canvas's top left corner; null where the strand has no line at this level. */
  head(): Pt | null;
  /** The trail's segments at the level shown, from the floats the GPU has: both ends at the camera's t (level-L frame) and the trail coordinate at each. */
  trailSegments(): { at: [number, number, number, number]; tau: [number, number] }[];
}

/** Where the view is, for a link to the Explorer (`explorerLink.ts`): the level and size of the view, and the worker's answer. */
export interface Place {
  readonly level: number;
  readonly width: number;
  readonly height: number;
  /** Pixels to a side of a hexagon at a whole level, as drawn: a plain zoom changes it. */
  readonly unit: number;
  readonly view: Extract<FromWorker, { type: 'where' }>['view'];
  readonly trace: Extract<FromWorker, { type: 'where' }>['trace'];
}
/** The least time between two requests for the place, in milliseconds. */
const PLACE_MS = 300;
/** The least time between two requests for the lit lines of the cached metatiles, in milliseconds. */
const LIT_MS = 250;

/** A tiling other than the Meta Explorer's own: the chain it is built out from, and where the view opens (`engine.ts`, `Focus`). */
export interface TilingPlace { readonly chain: ChainSpec; readonly focus: Focus }

/** A line under a tap: the supertile, which of its strands or closed circuits, and the point index along it. */
export interface Picked { readonly key: string; readonly loop: boolean; readonly index: number; readonly f: number; readonly distance: number }

const CLEAR: ViewState = { webgl: true, level: 0, L: 0, t: 0, busy: true, building: null, plain: false, drawing: null, many: false, openAt: 0, open: false, closed: false, unknown: false, working: 0, error: null, trail: null };

export class MetaView {
  private readonly renderer: MetaRenderer | null;
  private worker: Worker | null = null;
  private readonly unit: number;
  private rule: readonly number[] = [];
  private combo = '';
  private edges = true;
  private look: Look;

  private plain = false;
  private straight = false;
  private depoke = false;
  private corners = false;
  private depokeStep: DepokeStep = STABLE;
  /** A step of depoking being drawn on the board: asked for, then played from `start` once the view is on `level`. */
  private stepping: { id: number; level: number; back: boolean; ready: boolean; start: number } | null = null;
  private stepId = 0;
  /** Plain zoom: how much larger than its own size the picture is drawn, and what the wheel has asked for. */
  private zoom = 1;
  private zoomWant = 1;
  private level = 0;
  /** The level asked for: `wantBase` plus the wheel's travel, so that wheeling out and back is exact. */
  private wantBase = 0;
  private wheel = 0;
  private offset: Pt = { x: 0, y: 0 };
  private tracks = new Map<number, Track>();
  private openAt = 0;
  private working = 0;
  private anchor = 0;
  private asked = 0;
  private pending: { id: number; next: Pt; pan: Pt; reset: boolean } | null = null;
  /**
   * The tracks of an anchor the worker has moved to and the page has not
   * taken up yet. The worker may answer a request for a new anchor late (it
   * was building a level), and by then the view has gone on moving about
   * the old one; the new anchor is taken up once its tracks reach the level
   * shown, at the place on screen its point has by then.
   */
  /**
   * Levels dropped here, and the count of drops at which each last was. The
   * worker is told, and stamps what it sends with the last count it has
   * heard: anything about a level stamped before its drop was sent when the
   * worker still believed the page held that level, and is not taken.
   */
  private drops = 0;
  private readonly droppedAt = new Map<number, number>();
  private incoming: { tracks: Map<number, Track>; openAt: number; asked: number; at: Pt | null } | null = null;
  private readonly ready = new Set<number>();
  private glide: { from: number; to: number; start: number } | null = null;

  private seq = 0;
  private idleSeq = 0;
  private sent: { L: number; x: number; y: number; w: number; h: number; anchor: number; size: number } | null = null;
  /** How many supertiles the level shown takes in, by the worker's last count. */
  private total = 0;
  private later = 0;
  private width = 1;
  private height = 1;
  private raf = 0;
  private lastFrame = 0;
  private moving = false;
  private roots = 0;
  private error: string | null = null;
  private state: ViewState = CLEAR;
  private camera: Camera | null = null;
  private vertexCount = 0;
  private frames: number[] = [];
  private cpu: number[] = [];
  private builds: Record<number, BuildNote> = {};
  private cached: readonly CachedMetatile[] = [];
  private readonly pointers = new Map<number, Pt>();
  private pinch: { dist: number; want: number; mid: Pt } | null = null;

  private follow = true;
  private pace: number | null = DEFAULT_PACE;
  private hold = 0;
  private damping = 1;
  private trail: { id: number; status: TrailStatus; lines: number; tau: readonly [number, number]; mark: readonly [number, number] | null; circuit: CircuitStat | null; levels: Map<number, TrailLevel> } | null = null;
  /** The level the view opens at, and Reset goes back to. */
  private home = 0;
  /** The chain line lit, sent again to each new worker. */
  private line: ChainLine | null = null;
  /** Walks asked for and answered, and lines owed to the walk since the last one asked. */
  private walkSeq = 0;
  private walkDone = 0;
  private owed = 0;
  private lastFollow = 0;
  /** The view is still on its way to the head. Cleared when a finished walk's head is reached, or the view is grabbed. */
  private chasing = false;
  /** The head's speed over the picture, in pixels a second, averaged; and where the head was left on screen by the last frame. */
  private lead: Pt = { x: 0, y: 0 };
  private headLeft: Pt | null = null;
  private offscreen = false;
  /** The head's place in the last frame drawn, in pixels from the centre, y up. */
  private headShown: Pt | null = null;
  private tap: { id: number; x: number; y: number; at: number } | null = null;
  private onPlace: ((p: Place | null) => void) | null = null;
  /** The place last asked for, what was asked, and when. */
  private placeKey = '';
  private placeAsked: { id: number; level: number; width: number; height: number; unit: number } | null = null;
  private readonly heldAsked = new Map<number, (h: Omit<Extract<FromWorker, { type: 'held' }>, 'type' | 'id'>) => void>();
  private heldId = 0;
  private placeId = 0;
  private placeAt = 0;
  private placeTimer = 0;
  private onLit: ((lit: readonly CacheLit[] | null) => void) | null = null;
  /** The trail and cache the lit lines were last asked for, whether an answer is awaited, and when. */
  private litKey = '';
  private litAsked = false;
  private litId = 0;
  private litAt = 0;
  private litTimer = 0;
  private readonly observer: ResizeObserver;
  private readonly stop: (() => void)[] = [];

  constructor(
    private readonly host: HTMLElement,
    private readonly canvas: HTMLCanvasElement,
    look: Look,
    private readonly onState: (s: ViewState) => void,
    private readonly onCache: (items: readonly CachedMetatile[]) => void,
  ) {
    this.look = look;
    this.renderer = createMetaRenderer(canvas);
    const r = canvas.getBoundingClientRect();
    this.width = Math.max(1, r.width); this.height = Math.max(1, r.height);
    this.unit = Math.round(Math.min(150, Math.max(70, Math.min(this.width, this.height) / 4.5)));
    this.observer = new ResizeObserver(() => {
      const b = canvas.getBoundingClientRect();
      this.width = Math.max(1, b.width); this.height = Math.max(1, b.height);
      this.invalidate();
    });
    this.observer.observe(host);
    const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void, opts?: AddEventListenerOptions): void => {
      host.addEventListener(type, fn as EventListener, opts);
      this.stop.push(() => host.removeEventListener(type, fn as EventListener, opts));
    };
    on('wheel', (e) => this.onWheel(e), { passive: false });
    on('pointerdown', (e) => this.onDown(e));
    on('pointermove', (e) => this.onMove(e));
    on('pointerup', (e) => this.onUp(e));
    on('pointercancel', (e) => this.onUp(e));
    if (!this.renderer) this.emit();
    (window as unknown as { __metaExplorer?: MetaHook }).__metaExplorer = this.hook();
  }

  // ---- the combination ----------------------------------------------------

  /** Show a combination, on the Meta Explorer's own tiling or on `place`'s; `line`, if given, is lit in place of the line lit before. */
  setCombination(rule: readonly number[], combo: string, place: TilingPlace | null = null, line?: ChainLine | null): void {
    if (line !== undefined) this.line = line;
    if (!this.renderer) return;
    this.worker?.terminate();
    this.rule = rule; this.combo = combo;
    this.renderer.clear();
    this.home = place?.focus.open ?? 0;
    this.level = this.home; this.wantBase = this.home; this.wheel = 0; this.offset = { x: 0, y: 0 }; this.zoom = 1; this.zoomWant = 1;
    this.working = 0; this.tracks.clear(); this.ready.clear(); this.pending = null; this.incoming = null; this.glide = null; this.stepping = null;
    this.drops = 0; this.droppedAt.clear();
    this.anchor = 0; this.asked = 0; this.sent = null; this.roots = 0; this.error = null;
    this.builds = {}; this.cached = []; this.camera = null;
    this.trail = null; this.walkSeq = 0; this.walkDone = 0; this.owed = 0; this.chasing = false; this.offscreen = false;
    this.placeKey = ''; this.placeAsked = null;
    this.onPlace?.(null);
    this.litKey = ''; this.litAsked = false;
    this.onLit?.(null);
    this.onCache([]);
    const w = new Worker(new URL('./meta.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<FromWorker>) => { if (this.worker === w) this.onMessage(e.data); };
    w.onerror = (e) => { this.error = e.message || 'the worker failed'; this.invalidate(); };
    this.worker = w;
    this.send({ type: 'init', rule, combo, unit: this.unit, depoke: this.depoke, corners: this.corners, ...(place ? { chain: place.chain, focus: place.focus } : {}) });
    if (this.line) this.send({ type: 'light', line: this.line });
    this.invalidate();
  }

  setEdges(on: boolean): void { this.edges = on; this.invalidate(); }

  /** The level shown, with the morph's t as its fraction. */
  get shownLevel(): number { return this.level; }

  /** Full borders built elsewhere (level 0 on), for the Raw mode far out: the worker takes the levels it has not built. */
  adoptRaw(states: readonly State[]): void { this.send({ type: 'raw', states }); }

  /** What the worker holds of the borders (`MetaEngine.held`). */
  held(): Promise<Omit<Extract<FromWorker, { type: 'held' }>, 'type' | 'id'>> {
    return new Promise((done) => { const id = ++this.heldId; this.heldAsked.set(id, done); this.send({ type: 'held', id }); });
  }

  /** Plain zoom on: the level and morph stay as they are and the wheel scales the picture. Off: the wheel morphs again, from the picture as it stands. */
  /** Lines as straight segments, or as curves. The meshes are built again; the camera stays. */
  setStraight(on: boolean): void {
    this.straight = on;
    this.sent = null;
    this.invalidate();
  }

  /** Each supertile drawn from the depoked metatiles (`depoked.ts`: stable, or part way), or the raw ones. The meshes are built again; the camera stays. */
  setDepoke(on: boolean, at: DepokeStep = STABLE, corners = false): void {
    this.depoke = on;
    this.corners = corners;
    this.depokeStep = at;
    this.sent = null;
    this.invalidate();
  }

  /**
   * Go to another iteration of depoking, one step either way, drawn as the
   * step (`MetaEngine.stepOverlay`): the view glides to the nearest whole
   * level, then on its supertiles the lines at each pair taken off slide
   * together and join, and the turns given up shrink onto their side
   * (played backwards for a step back). Then the meshes of the new
   * iteration are drawn.
   */
  stepDepoke(to: DepokeStep, ms: number): void {
    const from = this.depokeStep;
    if (!this.depoke || !this.renderer || this.plain) { this.setDepoke(this.depoke, to, this.corners); return; }
    const back = to.iteration < from.iteration;
    const level = Math.round(this.glide ? this.glide.to : this.level);
    if (this.stepping) this.renderer.setStep(this.stepping.level, null);
    this.stepping = { id: ++this.stepId, level, back, ready: false, start: -1 };
    this.stepMs = ms;
    this.send({ type: 'stepOverlay', id: this.stepping.id, level, at: back ? to : from, waits: stepsAt(from, level) === stepsAt(to, level) });
    if (Math.abs(this.level - level) > 1e-9) this.zoomTo(level);
    this.setDepoke(true, to, this.corners);
  }
  private stepMs = 900;
  /** The phases of the steps drawn, for the tests (`MetaHook.stepPhases`). */
  private stepPhases: number[] = [];

  setPlain(on: boolean): void {
    this.plain = on;
    this.glide = null;
    this.setWant(this.level);
    this.sent = null;
    this.invalidate();
  }

  /** Pixels to a level-L side at t = 0. */
  private get size(): number { return this.unit * this.zoom; }
  setLook(look: Look): void { this.look = look; this.invalidate(); }

  setFollow(on: boolean): void { this.follow = on; this.chasing = on && this.trail !== null; this.lead = { x: 0, y: 0 }; this.headLeft = null; this.invalidate(); }
  /** Lines a second of the level shown; null for full speed. */
  setPace(pace: number | null): void { this.pace = pace === null ? null : Math.min(MAX_PACE, Math.max(MIN_PACE, pace)); this.invalidate(); }
  /** Most lines of trail kept behind the head while following; 0 keeps them all. */
  setHold(lines: number): void { this.hold = Math.max(0, Math.floor(lines)); this.invalidate(); }
  setDamping(damping: number): void { this.damping = Math.max(0.05, damping); }
  clearTrail(): void { this.line = null; this.send({ type: 'clearTrail' }); }
  /** Light a line of the chain and its lines below as the trail (`ChainLine`); null takes it away. A tap on a line starts a trail there instead. */
  light(line: ChainLine | null): void { this.line = line; this.send({ type: 'light', line }); }
  /** Hear where the view is, each time it has changed: null while it is not known. */
  setPlaceListener(fn: ((p: Place | null) => void) | null): void { this.onPlace = fn; }

  /** Hear which lines of the cached metatiles the trail passes through, each time that changes: null with no trail. */
  setLitListener(fn: ((lit: readonly CacheLit[] | null) => void) | null): void {
    this.onLit = fn;
    this.litKey = '';
    this.askLit();
  }

  /** Ask the worker for the lit lines, if the trail or the cache has changed since the last answer; not more often than `LIT_MS`. */
  private askLit(): void {
    if (!this.onLit || this.litAsked || !this.worker) return;
    const t = this.trail;
    const key = t ? `${t.id}|${t.status}|${t.lines}|${t.tau[0]}|${t.tau[1]}|${this.cached.length}` : '';
    if (key === this.litKey) return;
    const wait = this.litAt + LIT_MS - performance.now();
    if (wait > 0) {
      if (!this.litTimer) this.litTimer = window.setTimeout(() => { this.litTimer = 0; this.askLit(); }, wait);
      return;
    }
    this.litKey = key;
    this.litAt = performance.now();
    this.litAsked = true;
    this.send({ type: 'lit', id: ++this.litId });
  }

  /** Ask the worker where the view is, if it has changed since the last answer; not more often than `PLACE_MS`. */
  private askPlace(): void {
    if (!this.onPlace || !this.camera || this.pending || this.placeAsked) return;
    const key = `${this.level}|${this.offset.x}|${this.offset.y}|${this.anchor}|${this.width}|${this.height}|${this.size}|${this.trail?.id ?? 0}`;
    if (key === this.placeKey) return;
    const wait = this.placeAt + PLACE_MS - performance.now();
    if (wait > 0) {
      if (!this.placeTimer) this.placeTimer = window.setTimeout(() => { this.placeTimer = 0; this.askPlace(); }, wait);
      return;
    }
    this.placeKey = key;
    this.placeAt = performance.now();
    this.placeAsked = { id: ++this.placeId, level: this.level, width: this.width, height: this.height, unit: this.size };
    this.send({ type: 'where', id: this.placeId, level: this.level, offset: this.offset, unit: this.size });
  }

  private send(m: ToWorker): void { this.worker?.postMessage(m); }

  private onMessage(m: FromWorker): void {
    const r = this.renderer!;
    if (m.type === 'tracks') {
      if (m.anchor < this.anchor) return;
      const fresh = new Map(m.tracks.entries.map((t) => [t.level, t]));
      const answered = this.pending !== null && m.anchor === this.pending.id ? this.pending : null;
      if (answered) this.pending = null;
      if ((answered && !answered.reset && m.ok) || (this.incoming && !answered)) {
        // a new anchor: the view has been free to move meanwhile. Its point goes back where it was asked for
        // (and where drags since have carried it), so a zoom is about that point from the moment it was asked for,
        // whenever the answer comes: the camera reached does not depend on how long the worker took.
        this.anchor = m.anchor;
        const at = answered ? { x: answered.next.x + answered.pan.x, y: answered.next.y + answered.pan.y } : this.incoming?.at ?? null;
        this.incoming = { tracks: fresh, openAt: m.tracks.openAt, asked: this.incoming?.asked ?? -1, at };
        this.adopt();
      } else {
        if (answered?.reset) {
          this.level = this.home; this.wantBase = this.home; this.wheel = 0; this.glide = null; this.zoom = 1; this.zoomWant = 1;
          this.offset = { x: 0, y: 0 };
          this.incoming = null;
        }
        if (answered) this.sent = null;
        this.anchor = m.anchor;
        this.tracks = fresh;
        this.openAt = m.tracks.openAt;
      }
    } else if (m.type === 'rebase') {
      if (m.anchor < this.anchor) return;
      // an anchor waiting to be taken up is in the old frames: now or never
      if (this.incoming) { this.adopt(); this.incoming = null; }
      // the same picture in new frames: tracks and supertiles change together
      this.tracks = new Map(m.tracks.entries.map((t) => [t.level, t]));
      this.openAt = m.tracks.openAt;
      const sent = new Set(m.levels.map((l) => l.level));
      for (const l of m.levels) if (m.drops >= (this.droppedAt.get(l.level) ?? 0)) r.setInstances(l.level, l.keep, l.add);
      for (const l of [...r.levels.keys()]) if (!sent.has(l)) { r.setInstances(l, [], []); this.ready.delete(l); }
      // and the trail with them, in the same frames
      if (m.trail) this.takeTrail(m.trail);
      this.sent = null;
      this.roots++;
    } else if ((m.type === 'mesh' || m.type === 'instances' || m.type === 'ready') && m.drops < (this.droppedAt.get(m.level) ?? 0)) {
      // about a level dropped since: the worker has been told, and sends the level whole when it is wanted
      return;
    } else if (m.type === 'mesh') {
      r.setMesh(m.level, m.mesh);
      const b = (this.builds[m.level] ??= { mesh: 0, segments: 0, meshes: 0, instances: 0, placed: 0 });
      b.mesh += m.mesh.buildMs; b.segments += m.mesh.index.length / 6; b.meshes++;
    } else if (m.type === 'instances') {
      r.setInstances(m.level, m.keep, m.add);
      const b = (this.builds[m.level] ??= { mesh: 0, segments: 0, meshes: 0, instances: 0, placed: 0 });
      b.instances += m.ms; b.placed = m.total;
      if (m.level === Math.floor(this.level)) this.total = m.total;
      // a great many arrive a chunk at a time: the count is shown at once, the picture redrawn a few times a second
      if (m.total >= COUNTED && m.keep === null) {
        this.emit();
        if (!this.later) this.later = window.setTimeout(() => { this.later = 0; this.invalidate(); }, 300);
        return;
      }
    } else if (m.type === 'colours') {
      r.setColours(m.list);
      this.working = m.waiting;
    } else if (m.type === 'ready') {
      this.ready.add(m.level);
    } else if (m.type === 'cache') {
      this.cached = m.items;
      this.onCache(m.items);
    } else if (m.type === 'idle') {
      this.idleSeq = m.seq;
    } else if (m.type === 'held') {
      this.heldAsked.get(m.id)?.({ raw: m.raw, rawCrossings: m.rawCrossings, depoked: m.depoked });
      this.heldAsked.delete(m.id);
    } else if (m.type === 'where') {
      const asked = this.placeAsked;
      if (asked && asked.id === m.id) {
        this.placeAsked = null;
        this.onPlace?.({ level: asked.level, width: asked.width, height: asked.height, unit: asked.unit, view: m.view, trace: m.trace });
      }
    } else if (m.type === 'stepOverlay') {
      if (this.stepping && m.id === this.stepping.id && this.renderer) {
        this.renderer.setStep(m.level, m.verts);
        this.stepping.ready = true;
      }
    } else if (m.type === 'trail') {
      this.takeTrail(m);
    } else if (m.type === 'lit') {
      if (m.id === this.litId) {
        this.litAsked = false;
        this.onLit?.(m.trail === 0 ? null : m.lines);
      }
    } else {
      this.error = m.error;
    }
    this.askLit();
    this.invalidate();
  }

  /** The trail as the worker has it now: on its own, or with a rebase. */
  private takeTrail(m: TrailMessage): void {
    const r = this.renderer!;
    this.walkDone = Math.max(this.walkDone, m.walk);
    if (m.id === 0) {
      if (this.trail) for (const l of this.trail.levels.keys()) r.setTrail(l, null);
      this.trail = null; this.chasing = false; this.offscreen = false;
      return;
    }
    if (!this.trail || this.trail.id !== m.id) {
      if (this.trail) for (const l of this.trail.levels.keys()) r.setTrail(l, null);
      this.trail = { id: m.id, status: m.status, lines: m.lines, tau: m.tau, mark: m.mark, circuit: m.circuit, levels: new Map() };
      // a lit line that is not walked is not chased: the view stays where it opened
      this.chasing = this.follow && m.status === 'walking'; this.owed = 0; this.lastFollow = performance.now(); this.lead = { x: 0, y: 0 }; this.headLeft = null;
    }
    const t = this.trail;
    t.status = m.status; t.lines = m.lines; t.tau = m.tau; t.mark = m.mark;
    // the same circuit comes with every trail message: kept as the same object, so the view's state changes only when it does
    if (JSON.stringify(t.circuit) !== JSON.stringify(m.circuit)) t.circuit = m.circuit;
    for (const l of m.levels) { t.levels.set(l.level, l); r.setTrail(l.level, l.verts); }
  }

  // ---- input ----------------------------------------------------------------

  private get want(): number { return this.wantBase + this.wheel * LEVELS_PER_WHEEL_PIXEL; }
  private setWant(level: number): void { this.wantBase = level; this.wheel = 0; }

  /** Where a point of the page is, in pixels from the centre of the view, y up. */
  private at(clientX: number, clientY: number): Pt {
    const b = this.canvas.getBoundingClientRect();
    return { x: clientX - b.left - b.width / 2, y: -(clientY - b.top - b.height / 2) };
  }

  /**
   * Take up the anchor the worker has moved to: its point is put where it
   * was asked for, carried by any drag since.
   * If its tracks do not reach the level shown yet, the worker is asked for
   * that level and the old anchor goes on being used.
   */
  private adopt(): void {
    const inc = this.incoming;
    if (!inc) return;
    const L = Math.floor(this.level), t = this.level - L;
    const now = this.tracks.get(L), next = inc.tracks.get(L);
    if (now && !next) {
      if (inc.asked !== L) {
        inc.asked = L;
        this.send({ type: 'view', seq: ++this.seq, level: this.level, offset: this.offset, width: this.width, height: this.height, unit: this.size, plain: this.plain, straight: this.straight, depoke: this.depoke, depokeStep: this.depokeStep, corners: this.corners });
      }
      return;
    }
    if (now && next && inc.at) {
      this.offset = { x: inc.at.x, y: inc.at.y };
    } else if (now && next) {
      const cam = resolveTrack(now, this.level, this.offset, this.size);
      const scale = this.size * Math.pow(SCALE, -t);
      const dx = (next.p.x + (next.q.x - next.p.x) * t - cam.x) * scale, dy = (next.p.y + (next.q.y - next.p.y) * t - cam.y) * scale;
      const c = Math.cos(next.turn), s = Math.sin(next.turn);
      this.offset = { x: c * dx - s * dy, y: s * dx + c * dy };
    }
    this.tracks = inc.tracks;
    this.openAt = inc.openAt;
    this.incoming = null;
    this.sent = null;
  }

  /** Ask for the anchor to be the point at `next`; the view does not move, and goes on answering the wheel and the drag while the worker gets to it. */
  private anchorAt(next: Pt): void {
    if (this.pending || this.incoming || !this.tracks.has(Math.floor(this.level))) return;
    if (Math.hypot(next.x - this.offset.x, next.y - this.offset.y) < 0.5) return;
    this.pending = { id: ++this.asked, next, pan: { x: 0, y: 0 }, reset: false };
    this.send({ type: 'anchor', id: this.pending.id, level: this.level, offset: this.offset, next, unit: this.size });
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    this.glide = null;
    this.anchorAt(this.at(e.clientX, e.clientY));
    const turn = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
    if (this.plain) this.zoomWant *= Math.pow(1.0015, -turn);
    else this.wheel += turn;
    this.invalidate();
  }

  private panBy(dx: number, dy: number): void {
    this.offset = { x: this.offset.x + dx, y: this.offset.y + dy };
    if (this.pending) this.pending.pan = { x: this.pending.pan.x + dx, y: this.pending.pan.y + dy };
    if (this.incoming?.at) this.incoming.at = { x: this.incoming.at.x + dx, y: this.incoming.at.y + dy };
    this.invalidate();
  }

  private onDown(e: PointerEvent): void {
    if (e.target !== this.canvas || (e.button !== 0 && e.pointerType === 'mouse')) return;
    this.host.setPointerCapture?.(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.glide = null;
    this.tap = this.pointers.size === 1 ? { id: e.pointerId, x: e.clientX, y: e.clientY, at: performance.now() } : null;
    // a finished walk does not pull the view back once it has been grabbed
    if (this.trail && this.trail.status !== 'walking') this.chasing = false;
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      const mid = this.at((a.x + b.x) / 2, (a.y + b.y) / 2);
      this.anchorAt(mid);
      this.pinch = { dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), want: this.want, mid };
    }
  }

  private onMove(e: PointerEvent): void {
    const was = this.pointers.get(e.pointerId);
    if (!was) return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.tap && Math.hypot(e.clientX - this.tap.x, e.clientY - this.tap.y) > TAP_MOVE) this.tap = null;
    if (this.pointers.size === 1) {
      this.panBy(e.clientX - was.x, -(e.clientY - was.y));
    } else if (this.pointers.size === 2 && this.pinch) {
      const [a, b] = [...this.pointers.values()];
      const mid = this.at((a.x + b.x) / 2, (a.y + b.y) / 2);
      this.panBy(mid.x - this.pinch.mid.x, mid.y - this.pinch.mid.y);
      this.pinch.mid = mid;
      const spread = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) / this.pinch.dist;
      if (this.plain) { this.zoomWant *= spread; this.pinch.dist *= spread; }
      else this.setWant(this.pinch.want - Math.log(spread) / Math.log(SCALE));
      this.invalidate();
    }
  }

  private onUp(e: PointerEvent): void {
    const tap = this.tap;
    this.tap = null;
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    if (e.type === 'pointerup' && tap && tap.id === e.pointerId && performance.now() - tap.at < TAP_MS) this.pick(this.at(e.clientX, e.clientY));
    // the walk and the pan take up again from where they are
    this.lastFollow = performance.now();
    this.invalidate();
  }

  // ---- following ------------------------------------------------------------

  /** A point of the level-L frame, at the camera's t, in pixels from the centre of the view, y up. */
  private toScreen(x: number, y: number): Pt | null {
    const L = Math.floor(this.level), track = this.tracks.get(L);
    if (!track || !this.camera) return null;
    const scale = this.size * Math.pow(SCALE, -(this.level - L));
    const vx = (x - this.camera.x) * scale, vy = (y - this.camera.y) * scale;
    const c = Math.cos(track.turn), s = Math.sin(track.turn);
    return { x: c * vx - s * vy, y: s * vx + c * vy };
  }

  /** The strand or closed-circuit segment nearest a point of the screen (pixels from the centre, y up), within the tap radius. */
  private nearest(pt: Pt): Picked | null {
    const L = Math.floor(this.level), t = this.level - L, track = this.tracks.get(L);
    const store = this.ready.has(L) ? this.renderer?.levels.get(L) : undefined;
    if (!store || !track || !this.camera) return null;
    const scale = this.size * Math.pow(SCALE, -t), c = Math.cos(track.turn) * scale, s = Math.sin(track.turn) * scale;
    const cx = this.camera.x, cy = this.camera.y;
    let best: { key: string; kind: Kind; seg: number; u: number; d: number; start: number } | null = null;
    for (const inst of store.instances.values()) {
      const mesh = store.meshes.get(inst.mesh)?.mesh;
      if (!mesh) continue;
      const [fr, fi, fx, fy] = inst.from, [tr, ti, tx, ty] = inst.to;
      for (const kind of (t < 1 ? ['strand', 'turn', 'loop'] : ['strand', 'turn']) as Kind[]) {
        const r = rangeOf(mesh, kind), v = mesh.verts;
        for (let seg = r.start; seg < r.start + r.count; seg++) {
          const o = seg * 4 * VERTEX_FLOATS;
          let ax = 0, ay = 0, bx = 0, by = 0;
          for (let e = 0; e < 2; e++) {
            const x0 = v[o + 2 * e], y0 = v[o + 2 * e + 1], x1 = v[o + 4 + 2 * e], y1 = v[o + 5 + 2 * e];
            const x = (fr * x0 - fi * y0 + fx) * (1 - t) + (tr * x1 - ti * y1 + tx) * t - cx;
            const y = (fi * x0 + fr * y0 + fy) * (1 - t) + (ti * x1 + tr * y1 + ty) * t - cy;
            if (e === 0) { ax = c * x - s * y; ay = s * x + c * y; } else { bx = c * x - s * y; by = s * x + c * y; }
          }
          const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
          const u = len > 0 ? Math.max(0, Math.min(1, ((pt.x - ax) * dx + (pt.y - ay) * dy) / len)) : 0;
          const d = Math.hypot(pt.x - ax - u * dx, pt.y - ay - u * dy);
          if (d <= TAP_RADIUS && (!best || d < best.d)) best = { key: inst.key, kind, seg, u, d, start: r.start };
        }
      }
    }
    if (!best) return null;
    const mesh = store.meshes.get(store.instances.get(best.key)!.mesh)!.mesh;
    if (mesh.picks) {
      const p = mesh.picks, o = 4 * best.seg;
      return { key: best.key, loop: p[o] === 1, index: p[o + 1], f: p[o + 2] + (p[o + 3] - p[o + 2]) * best.u, distance: best.d };
    }
    const line = mesh.verts[best.seg * 4 * VERTEX_FLOATS + 10];
    // the line's segments are packed in order: its first is its point 0
    let first = best.seg;
    while (first > best.start && mesh.verts[(first - 1) * 4 * VERTEX_FLOATS + 10] === line) first--;
    const loop = best.kind === 'loop';
    return { key: best.key, loop, index: loop ? line - mesh.strandCount : line, f: best.seg - first + best.u, distance: best.d };
  }

  /** Start a trail at the line under a point of the screen, if there is one. */
  private pick(pt: Pt): void {
    const hit = this.nearest(pt);
    if (!hit) return;
    this.line = null;
    this.send({ type: 'pick', level: Math.floor(this.level), key: hit.key, loop: hit.loop, index: hit.index, f: hit.f });
  }

  /** The head on screen, in pixels from the centre, y up. */
  private headOnScreen(): Pt | null {
    const L = Math.floor(this.level), t = this.level - L;
    const h = this.trail?.levels.get(L)?.head;
    return h ? this.toScreen(h.from.x + (h.to.x - h.from.x) * t, h.from.y + (h.to.y - h.from.y) * t) : null;
  }

  /** One frame of the walk and of the pan toward the head. True while there is more to do. */
  private followStep(now: number): boolean {
    const tr = this.trail;
    if (!tr) return false;
    const dt = Math.min(LONGEST_FRAME, Math.max(0, now - this.lastFollow));
    this.lastFollow = now;
    if (this.pointers.size > 0) { this.lead = { x: 0, y: 0 }; this.headLeft = null; return false; }
    const L = Math.floor(this.level), t = this.level - L;
    const head = this.headOnScreen();
    const inView = head !== null && Math.abs(head.x) <= this.width / 2 && Math.abs(head.y) <= this.height / 2;
    const walking = tr.status === 'walking' && head !== null;
    this.offscreen = walking && !this.follow && !inView;
    let more = false;
    if (walking && (this.follow || inView)) {
      // a level-L line is a share of a level-(L + 1) line by t = 1: the pace keeps to what is on screen
      const rate = (this.pace ?? MAX_PACE) * Math.pow(SCALE, t);
      this.owed = Math.min(rate * 0.25, this.owed + (rate * dt) / 1000);
      if (this.walkDone === this.walkSeq && this.owed > 0.01 && !this.pending) {
        this.send({ type: 'walk', seq: ++this.walkSeq, level: L, amount: this.owed, hold: this.follow && this.hold > 0 ? this.hold : null });
        this.owed = 0;
      }
      more = true;
    }
    if (this.follow && this.chasing && head) {
      const s = dt / 1000;
      if (this.headLeft && s > 0) {
        // how far the head has gone over the picture since the last frame left it
        const mix = 1 - Math.exp(-dt / SPEED_MS);
        this.lead = { x: this.lead.x + ((head.x - this.headLeft.x) / s - this.lead.x) * mix, y: this.lead.y + ((head.y - this.headLeft.y) / s - this.lead.y) * mix };
      }
      const a = 1 - Math.exp(-dt / (FOLLOW_MS * this.damping));
      const dx = head.x * a + this.lead.x * s * (1 - a), dy = head.y * a + this.lead.y * s * (1 - a);
      if (Math.hypot(head.x, head.y) > SETTLED || Math.hypot(this.lead.x, this.lead.y) > 2) {
        this.panBy(-dx, -dy);
        this.headLeft = { x: head.x - dx, y: head.y - dy };
        more = true;
      } else {
        this.headLeft = head;
        if (tr.status !== 'walking') { this.chasing = false; this.lead = { x: 0, y: 0 }; }
      }
      // keep the anchor near the view: a zoom is about the anchor
      if (!this.pending && Math.hypot(this.offset.x, this.offset.y) > Math.max(this.width, this.height)) this.anchorAt({ x: 0, y: 0 });
    }
    return more;
  }

  /** Zoom by a number of levels about the centre of the view (negative zooms in). */
  zoomBy(levels: number): void {
    this.anchorAt({ x: 0, y: 0 });
    if (this.plain) { this.zoomWant *= Math.pow(SCALE, -levels); this.invalidate(); return; }
    const from = this.glide ? this.glide.to : this.want;
    this.glide = { from: this.want, to: from + levels, start: performance.now() };
    this.invalidate();
  }

  /** Glide to a level, about the centre of the view. */
  zoomTo(level: number): void { this.zoomBy(level - (this.glide ? this.glide.to : this.want)); }

  reset(): void {
    if (!this.worker) return;
    this.pending = { id: ++this.asked, next: { x: 0, y: 0 }, pan: { x: 0, y: 0 }, reset: true };
    this.send({ type: 'reset', id: this.pending.id });
    this.invalidate();
  }

  // ---- frames ---------------------------------------------------------------

  private invalidate(): void {
    if (this.raf) return;
    this.raf = requestAnimationFrame((now) => { this.raf = 0; this.frame(now); });
  }

  /** The levels the camera may be in now: those next to each other, from the one shown, that are loaded. */
  private span(): { lo: number; hi: number } {
    const L = Math.floor(this.level);
    const has = (l: number): boolean => this.tracks.has(l) && this.ready.has(l);
    let lo = L, hi = L;
    while (has(lo - 1)) lo--;
    while (has(hi + 1)) hi++;
    return { lo, hi: hi + 1 - BELOW };
  }

  private frame(now: number): void {
    if (!this.renderer) return;
    const started = performance.now();
    const before = this.level;
    if (this.glide) {
      const k = Math.min(1, Math.max(0, (now - this.glide.start) / 260));
      this.setWant(this.glide.from + (this.glide.to - this.glide.from) * (1 - (1 - k) * (1 - k)));
      if (k >= 1) this.glide = null;
    }
    // the one end of the zoom: level 0
    if (this.want < 0) { this.setWant(0); this.glide = null; }
    // a step of depoking plays once the glide to its level is over; a zoom away from that level ends it
    let stepPhase: number | null = null;
    const st = this.stepping;
    if (st) {
      if (!this.glide && Math.abs(this.want - st.level) < 1e-6) this.setWant(st.level);
      if (st.ready && !this.glide && this.level === st.level) {
        if (st.start < 0) st.start = now;
        const k = Math.min(1, (now - st.start) / this.stepMs);
        stepPhase = st.back ? 1 - k : k;
        this.stepPhases.push(stepPhase);
        if (k >= 1) { this.renderer.setStep(st.level, null); this.stepping = null; stepPhase = null; }
      } else if (st.start >= 0 || (!this.glide && Math.abs(this.want - st.level) > 1e-6)) {
        this.renderer.setStep(st.level, null);
        this.stepping = null;
      }
    }
    // only a reset holds the camera: an anchor asked for and not yet answered does not
    const held = this.pending?.reset === true;
    if (this.incoming) this.adopt();
    // plain zoom: the picture drawn larger or smaller, as far as is asked
    const zoomed = !held && this.zoomWant !== this.zoom;
    if (zoomed) this.zoom = this.zoomWant;
    if (this.plain) this.setWant(this.level);
    let waiting = false;
    if (!held && this.want !== this.level && this.tracks.has(Math.floor(this.level))) {
      const { lo, hi } = this.span();
      const to = Math.min(hi, Math.max(lo, this.want));
      waiting = to !== this.want;
      this.level = to;
    }
    const L = Math.floor(this.level), t = this.level - L;
    const track = this.tracks.get(L);
    if (L !== Math.floor(before)) {
      const gone = [...new Set([...this.renderer.levels.keys(), ...this.ready])].filter((l) => l < L - 1 || l > L + 1);
      if (gone.length > 0) {
        const n = ++this.drops;
        for (const l of gone) this.droppedAt.set(l, n);
        this.send({ type: 'dropped', levels: gone, n });
      }
      this.renderer.keepLevels(L - 1, L + 1);
      if (this.trail) for (const l of [...this.trail.levels.keys()]) if (l < L - 1 || l > L + 1) this.trail.levels.delete(l);
      for (const l of [...this.ready]) if (l < L - 1 || l > L + 1) this.ready.delete(l);
    }
    this.camera = track ? resolveTrack(track, this.level, this.offset, this.size) : null;
    // the walk and the pan toward the head come before the drawing, so a frame shows the head where the pan has put it
    const following = this.followStep(now);
    if (track) this.camera = resolveTrack(track, this.level, this.offset, this.size);
    this.headShown = this.headOnScreen();
    const scale = this.size * Math.pow(SCALE, -t);
    // the worker reads the view from its own anchor: none is sent while the two differ
    if (this.camera && !this.pending && !this.incoming) this.view(L, this.camera);
    this.vertexCount = this.camera && this.ready.has(L)
      ? this.renderer.draw({ level: L, t, x: this.camera.x, y: this.camera.y, turn: track!.turn, scale, width: this.width, height: this.height, dpr: Math.min(2, window.devicePixelRatio || 1), edges: this.edges, look: this.look, trail: this.trail ? { tau: this.trail.tau, closed: this.trail.status === 'closed', mark: this.trail.mark } : null, step: stepPhase })
      : this.renderer.draw({ level: -1, t: 0, x: 0, y: 0, turn: 0, scale, width: this.width, height: this.height, dpr: Math.min(2, window.devicePixelRatio || 1), edges: false, look: this.look });
    const moved = this.level !== before || this.glide !== null || zoomed;
    if (moved && this.moving) { this.frames.push(now - this.lastFrame); if (this.frames.length > 2000) this.frames.shift(); }
    if (moved) { this.cpu.push(performance.now() - started); if (this.cpu.length > 2000) this.cpu.shift(); }
    this.moving = moved;
    this.lastFrame = now;
    this.askPlace();
    this.emit(waiting);
    if (following || this.glide || this.stepping || (this.want !== this.level && !waiting && !held) || (this.zoomWant !== this.zoom && !held)) this.invalidate();
  }

  /** Tell the worker what is in view when the level, the size or the place has changed enough. */
  private view(L: number, c: Camera): void {
    const s = this.sent;
    if (s && s.L === L && s.w === this.width && s.h === this.height && s.anchor === this.anchor && Math.abs(Math.log(this.size / s.size)) < 0.05 && Math.hypot(c.x - s.x, c.y - s.y) < SCALE) return;
    this.sent = { L, x: c.x, y: c.y, w: this.width, h: this.height, anchor: this.anchor, size: this.size };
    this.send({ type: 'view', seq: ++this.seq, level: this.level, offset: this.offset, width: this.width, height: this.height, unit: this.size, plain: this.plain, straight: this.straight, depoke: this.depoke, depokeStep: this.depokeStep, corners: this.corners });
  }

  private emit(waiting = false): void {
    const L = Math.floor(this.level);
    let open = false, closed = false, unknown = false;
    const s = this.ready.has(L) ? this.renderer?.levels.get(L) : undefined;
    if (s) for (const i of s.instances.values()) {
      const m = s.meshes.get(i.mesh);
      if (!m) continue;
      if (i.open > 0) open = true;
      if (i.unknown > 0) unknown = true;
      if (i.open + i.unknown < m.mesh.strandCount || m.mesh.loopCount > 0) closed = true;
      if (open && closed && unknown) break;
    }
    const next: ViewState = {
      webgl: this.renderer !== null,
      level: this.level, L, t: this.level - L,
      busy: this.renderer !== null && (waiting || this.pending !== null || this.incoming !== null || !this.ready.has(L) || this.idleSeq !== this.seq),
      building: !this.ready.has(L) ? L + 1 : waiting ? (this.want > this.level ? L + 2 : L) : null,
      plain: this.plain,
      drawing: this.renderer !== null && this.total >= COUNTED && this.idleSeq !== this.seq ? this.renderer.levels.get(L)?.instances.size ?? 0 : null,
      many: this.total >= MANY,
      openAt: this.openAt,
      open, closed, unknown,
      working: this.working,
      error: this.error,
      trail: this.trailView(),
    };
    const a = this.state;
    if (a.webgl === next.webgl && a.level === next.level && a.busy === next.busy && a.building === next.building && a.plain === next.plain && a.drawing === next.drawing && a.many === next.many && a.openAt === next.openAt && a.open === next.open && a.closed === next.closed && a.unknown === next.unknown && a.working === next.working && a.error === next.error && a.trail?.status === next.trail?.status && a.trail?.lines === next.trail?.lines && a.trail?.here === next.trail?.here && a.trail?.offscreen === next.trail?.offscreen && a.trail?.circuit === next.trail?.circuit) return;
    this.state = next;
    this.onState(next);
  }

  private trailView(): TrailView | null {
    const tr = this.trail;
    if (!tr) return null;
    const lv = tr.levels.get(Math.floor(this.level));
    return { status: tr.status, lines: tr.lines, here: !lv || lv.head !== null, offscreen: this.offscreen, circuit: tr.circuit };
  }

  // ---- what the tests read --------------------------------------------------

  private hook(): MetaHook {
    const view = this;
    const drawn = (): { kind: Kind; opacity: number }[] => {
      const t = view.level - Math.floor(view.level);
      return KINDS.filter((k) => ((k === 'inner' || k === 'outline') ? view.edges : true) && ((k === 'inner' || k === 'loop') ? t < 1 : true)).map((kind) => ({ kind, opacity: kind === 'inner' || kind === 'loop' ? 1 - t : 1 }));
    };
    const store = () => (view.camera && view.ready.has(Math.floor(view.level)) ? view.renderer?.levels.get(Math.floor(view.level)) : undefined);
    return {
      get rule() { return view.rule.join(''); },
      get combo() { return view.combo; },
      get unit() { return view.size; },
      get curveUnit() { return curveUnit(view.unit, view.size); },
      get plain() { return view.plain; },
      get straight() { return view.straight; },
      get depoke() { return view.depoke; },
      get corners() { return view.corners; },
      get depokeStep() { return view.depokeStep; },
      get stepPhases() { return view.stepPhases; },
      get camera() { return view.camera; },
      get turn() { return view.tracks.get(Math.floor(view.level))?.turn ?? 0; },
      get level() { return Math.floor(view.level); },
      get t() { return view.level - Math.floor(view.level); },
      get vertexCount() { return view.vertexCount; },
      get instanceCount() { const s = store(); let n = 0; if (s) for (const i of s.instances.values()) if (s.meshes.has(i.mesh)) n++; return n; },
      get meshCount() { return store()?.meshes.size ?? 0; },
      get busy() { return view.state.busy; },
      get building() { return view.state.building; },
      get roots() { return view.roots; },
      get edges() { return view.edges; },
      get frames() { return view.frames; },
      get frameCpu() { return view.cpu; },
      clearFrames() { view.frames = []; view.cpu = []; },
      get builds() { return view.builds; },
      get cached() { return view.cached; },
      get working() { return view.working; },
      stats() {
        const s = store();
        const t = view.level - Math.floor(view.level);
        let strands = 0, open = 0, unknown = 0, fading = 0;
        if (s) for (const i of s.instances.values()) {
          const m = s.meshes.get(i.mesh);
          if (!m) continue;
          strands += m.mesh.strandCount; open += i.open; unknown += i.unknown; fading += m.mesh.loopCount;
        }
        return { strands, open, closed: strands - open - unknown, unknown, fading, minLineOpacity: fading > 0 ? 1 - t : 1, edgeOpacity: 1 - t };
      },
      sample(n: number, kind?: Kind) {
        const s = store();
        if (!s) return [];
        const t = view.level - Math.floor(view.level);
        const parts: { key: string; kind: Kind; start: number; count: number }[] = [];
        let total = 0;
        for (const d of drawn()) {
          if (kind && d.kind !== kind) continue;
          for (const i of s.instances.values()) {
            const m = s.meshes.get(i.mesh);
            if (!m) continue;
            const r = rangeOf(m.mesh, d.kind);
            if (r.count === 0) continue;
            parts.push({ key: i.key, kind: d.kind, start: r.start, count: r.count });
            total += r.count;
          }
        }
        const take = Math.min(total, n);
        const out: SegmentSample[] = [];
        let part = 0, before = 0;
        for (let k = 0; k < take; k++) {
          const at = take === total ? k : Math.floor(((k + 0.5) * total) / take);
          while (at >= before + parts[part].count) { before += parts[part].count; part++; }
          const p = parts[part], inst = s.instances.get(p.key)!;
          out.push(sampleSegment(s.meshes.get(inst.mesh)!.mesh, inst, p.kind, p.start + (at - before), t));
        }
        return out;
      },
      held() { return view.held(); },
      lineAt(x: number, y: number) { return view.nearest({ x: x - view.width / 2, y: -(y - view.height / 2) }); },
      toCanvas(x: number, y: number) { const p = view.toScreen(x, y); return p ? { x: p.x + view.width / 2, y: view.height / 2 - p.y } : null; },
      get follow() { return view.follow; },
      get trail() { const v = view.trailView(); return v && view.trail ? { ...v, id: view.trail.id, tau: view.trail.tau, mark: view.trail.mark } : null; },
      head() { const p = view.headShown; return p ? { x: p.x + view.width / 2, y: view.height / 2 - p.y } : null; },
      trailSegments() {
        const L = Math.floor(view.level), t = view.level - L;
        const drawn = view.camera && view.ready.has(L) ? view.renderer?.levels.get(L)?.trail : null;
        const out: { at: [number, number, number, number]; tau: [number, number] }[] = [];
        if (drawn) for (let i = 0; i < drawn.segments; i++) {
          const g = trailSegment(drawn.verts, i);
          out.push({ at: [0, 1, 2, 3].map((k) => g.from[k] * (1 - t) + g.to[k] * t) as [number, number, number, number], tau: g.tau });
        }
        return out;
      },
    };
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    window.clearTimeout(this.placeTimer);
    window.clearTimeout(this.litTimer);
    window.clearTimeout(this.later);
    this.observer.disconnect();
    for (const s of this.stop) s();
    this.worker?.terminate();
    this.worker = null;
    this.renderer?.dispose();
    const w = window as unknown as { __metaExplorer?: MetaHook };
    delete w.__metaExplorer;
  }
}
