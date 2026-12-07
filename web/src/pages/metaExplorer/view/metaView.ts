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
 */
import type { Camera, Pt } from '../scene';
import { SCALE } from '../shape';
import { curveUnit, type CachedMetatile, type Track } from './engine';
import { createMetaRenderer, type Look, type MetaRenderer } from './glRenderer';
import type { FromWorker, ToWorker } from './protocol';
import { KINDS, rangeOf, sampleSegment, type Kind, type SegmentSample } from './sample';
import { LEVELS_PER_WHEEL_PIXEL, resolveTrack } from './track';

/** The view's centre may be this far from the first tile, in units of the level shown. */
export const PAN_LIMIT = 3000;
/** From this many supertiles in view the page shows how many are drawn so far, and redraws a few times a second while they arrive. */
const COUNTED = 1000;
/** From this many it says that memory may run out. It still draws them. */
const MANY = 200_000;
/** How close to the next level a camera may come while that level is not entered. */
const BELOW = 1e-9;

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
  /** Set while a pan or zoom-in was refused for being too far from the first tile. */
  readonly far: boolean;
  /** Strands still open at this level are drawn as open. */
  readonly openAt: number;
  /** Whether the supertiles loaded for this level have open strands, and lines on closed circuits. */
  readonly open: boolean;
  readonly closed: boolean;
  readonly error: string | null;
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
  readonly far: boolean;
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
  stats(): { strands: number; open: number; closed: number; fading: number; minLineOpacity: number; edgeOpacity: number };
  /** `n` segments spread over what the last frame drew (all of them if n is Infinity), from the floats the GPU has. */
  sample(n: number, kind?: Kind): SegmentSample[];
}

const CLEAR: ViewState = { webgl: true, level: 0, L: 0, t: 0, busy: true, building: null, plain: false, drawing: null, many: false, far: false, openAt: 0, open: false, closed: false, error: null };

export class MetaView {
  private readonly renderer: MetaRenderer | null;
  private worker: Worker | null = null;
  private readonly unit: number;
  private rule: readonly number[] = [];
  private combo = '';
  private edges = true;
  private look: Look;

  private plain = false;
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
  private anchor = 0;
  private asked = 0;
  private pending: { id: number; next: Pt; pan: Pt; reset: boolean } | null = null;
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
  private far = false;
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

  setCombination(rule: readonly number[], combo: string): void {
    if (!this.renderer) return;
    this.worker?.terminate();
    this.rule = rule; this.combo = combo;
    this.renderer.clear();
    this.level = 0; this.wantBase = 0; this.wheel = 0; this.offset = { x: 0, y: 0 }; this.zoom = 1; this.zoomWant = 1;
    this.tracks.clear(); this.ready.clear(); this.pending = null; this.glide = null;
    this.anchor = 0; this.asked = 0; this.sent = null; this.far = false; this.error = null;
    this.builds = {}; this.cached = []; this.camera = null;
    this.onCache([]);
    const w = new Worker(new URL('./meta.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<FromWorker>) => { if (this.worker === w) this.onMessage(e.data); };
    w.onerror = (e) => { this.error = e.message || 'the worker failed'; this.invalidate(); };
    this.worker = w;
    this.send({ type: 'init', rule, combo, unit: this.unit });
    this.invalidate();
  }

  setEdges(on: boolean): void { this.edges = on; this.invalidate(); }

  /** Plain zoom on: the level and morph stay as they are and the wheel scales the picture. Off: the wheel morphs again, from the picture as it stands. */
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

  private send(m: ToWorker): void { this.worker?.postMessage(m); }

  private onMessage(m: FromWorker): void {
    const r = this.renderer!;
    if (m.type === 'tracks') {
      if (m.anchor < this.anchor) return;
      if (this.pending && m.anchor === this.pending.id) {
        const p = this.pending;
        this.pending = null;
        if (p.reset) {
          this.level = 0; this.wantBase = 0; this.wheel = 0; this.glide = null; this.zoom = 1; this.zoomWant = 1;
          this.offset = { x: 0, y: 0 };
        } else if (m.ok) {
          this.offset = { x: p.next.x + p.pan.x, y: p.next.y + p.pan.y };
        }
        this.sent = null;
      }
      this.anchor = m.anchor;
      this.tracks = new Map(m.tracks.entries.map((t) => [t.level, t]));
      this.openAt = m.tracks.openAt;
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
    } else if (m.type === 'ready') {
      this.ready.add(m.level);
    } else if (m.type === 'cache') {
      this.cached = m.items;
      this.onCache(m.items);
    } else if (m.type === 'idle') {
      this.idleSeq = m.seq;
    } else {
      this.error = m.error;
    }
    this.invalidate();
  }

  // ---- input ----------------------------------------------------------------

  private get want(): number { return this.wantBase + this.wheel * LEVELS_PER_WHEEL_PIXEL; }
  private setWant(level: number): void { this.wantBase = level; this.wheel = 0; }

  /** Where a point of the page is, in pixels from the centre of the view, y up. */
  private at(clientX: number, clientY: number): Pt {
    const b = this.canvas.getBoundingClientRect();
    return { x: clientX - b.left - b.width / 2, y: -(clientY - b.top - b.height / 2) };
  }

  /** Ask for the anchor to be the point at `next`; the view does not move. */
  private anchorAt(next: Pt): void {
    if (this.pending || !this.tracks.has(Math.floor(this.level))) return;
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
    this.far = false;
    this.invalidate();
  }

  private panBy(dx: number, dy: number): void {
    const next = { x: this.offset.x + dx, y: this.offset.y + dy };
    const track = this.tracks.get(Math.floor(this.level));
    if (track && this.camera) {
      const c = resolveTrack(track, this.level, next, this.size);
      if (Math.hypot(c.x, c.y) > PAN_LIMIT && Math.hypot(c.x, c.y) > Math.hypot(this.camera.x, this.camera.y)) {
        this.far = true;
        this.invalidate();
        return;
      }
    }
    this.far = false;
    this.offset = next;
    if (this.pending) this.pending.pan = { x: this.pending.pan.x + dx, y: this.pending.pan.y + dy };
    this.invalidate();
  }

  private onDown(e: PointerEvent): void {
    if (e.target !== this.canvas || (e.button !== 0 && e.pointerType === 'mouse')) return;
    this.host.setPointerCapture?.(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.glide = null;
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
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
  }

  /** Zoom by a number of levels about the centre of the view (negative zooms in). */
  zoomBy(levels: number): void {
    this.anchorAt({ x: 0, y: 0 });
    if (this.plain) { this.zoomWant *= Math.pow(SCALE, -levels); this.invalidate(); return; }
    const from = this.glide ? this.glide.to : this.want;
    this.glide = { from: this.want, to: from + levels, start: performance.now() };
    this.far = false;
    this.invalidate();
  }

  reset(): void {
    if (!this.worker) return;
    this.pending = { id: ++this.asked, next: { x: 0, y: 0 }, pan: { x: 0, y: 0 }, reset: true };
    this.send({ type: 'reset', id: this.pending.id });
    this.far = false;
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
    // plain zoom: the picture drawn larger or smaller, as far as is asked
    const zoomed = !this.pending && this.zoomWant !== this.zoom;
    if (zoomed) this.zoom = this.zoomWant;
    if (this.plain) this.setWant(this.level);
    let waiting = false;
    if (!this.pending && this.want !== this.level && this.tracks.has(Math.floor(this.level))) {
      const { lo, hi } = this.span();
      let to = Math.min(hi, Math.max(lo, this.want));
      waiting = to !== this.want;
      if (to < this.level) {
        // zooming in multiplies the distance from the first tile by SCALE a level
        const c = resolveTrack(this.tracks.get(Math.floor(to))!, to, this.offset, this.size);
        if (Math.hypot(c.x, c.y) > PAN_LIMIT) { to = this.level; this.setWant(this.level); this.far = true; this.glide = null; waiting = false; }
      }
      this.level = to;
    }
    const L = Math.floor(this.level), t = this.level - L;
    const track = this.tracks.get(L);
    if (L !== Math.floor(before)) {
      this.renderer.keepLevels(L - 1, L + 1);
      for (const l of [...this.ready]) if (l < L - 1 || l > L + 1) this.ready.delete(l);
    }
    this.camera = track ? resolveTrack(track, this.level, this.offset, this.size) : null;
    const scale = this.size * Math.pow(SCALE, -t);
    if (this.camera && !this.pending) this.view(L, this.camera);
    this.vertexCount = this.camera && this.ready.has(L)
      ? this.renderer.draw({ level: L, t, x: this.camera.x, y: this.camera.y, turn: track!.turn, scale, width: this.width, height: this.height, dpr: Math.min(2, window.devicePixelRatio || 1), edges: this.edges, look: this.look })
      : this.renderer.draw({ level: -1, t: 0, x: 0, y: 0, turn: 0, scale, width: this.width, height: this.height, dpr: Math.min(2, window.devicePixelRatio || 1), edges: false, look: this.look });
    const moved = this.level !== before || this.glide !== null || zoomed;
    if (moved && this.moving) { this.frames.push(now - this.lastFrame); if (this.frames.length > 2000) this.frames.shift(); }
    if (moved) { this.cpu.push(performance.now() - started); if (this.cpu.length > 2000) this.cpu.shift(); }
    this.moving = moved;
    this.lastFrame = now;
    this.emit(waiting);
    if (this.glide || (this.want !== this.level && !waiting && !this.pending) || (this.zoomWant !== this.zoom && !this.pending)) this.invalidate();
  }

  /** Tell the worker what is in view when the level, the size or the place has changed enough. */
  private view(L: number, c: Camera): void {
    const s = this.sent;
    if (s && s.L === L && s.w === this.width && s.h === this.height && s.anchor === this.anchor && Math.abs(Math.log(this.size / s.size)) < 0.05 && Math.hypot(c.x - s.x, c.y - s.y) < SCALE) return;
    this.sent = { L, x: c.x, y: c.y, w: this.width, h: this.height, anchor: this.anchor, size: this.size };
    this.send({ type: 'view', seq: ++this.seq, level: this.level, offset: this.offset, width: this.width, height: this.height, unit: this.size, plain: this.plain });
  }

  private emit(waiting = false): void {
    const L = Math.floor(this.level);
    let open = false, closed = false;
    const s = this.ready.has(L) ? this.renderer?.levels.get(L) : undefined;
    if (s) for (const i of s.instances.values()) {
      const m = s.meshes.get(i.mesh);
      if (!m) continue;
      if (i.open > 0) open = true;
      if (i.open < m.mesh.strandCount || m.mesh.loopCount > 0) closed = true;
      if (open && closed) break;
    }
    const next: ViewState = {
      webgl: this.renderer !== null,
      level: this.level, L, t: this.level - L,
      busy: this.renderer !== null && (waiting || this.pending !== null || !this.ready.has(L) || this.idleSeq !== this.seq),
      building: !this.ready.has(L) ? L + 1 : waiting ? (this.want > this.level ? L + 2 : L) : null,
      plain: this.plain,
      drawing: this.renderer !== null && this.total >= COUNTED && this.idleSeq !== this.seq ? this.renderer.levels.get(L)?.instances.size ?? 0 : null,
      many: this.total >= MANY,
      far: this.far,
      openAt: this.openAt,
      open, closed,
      error: this.error,
    };
    const a = this.state;
    if (a.webgl === next.webgl && a.level === next.level && a.busy === next.busy && a.building === next.building && a.plain === next.plain && a.drawing === next.drawing && a.many === next.many && a.far === next.far && a.openAt === next.openAt && a.open === next.open && a.closed === next.closed && a.error === next.error) return;
    this.state = next;
    this.onState(next);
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
      get camera() { return view.camera; },
      get turn() { return view.tracks.get(Math.floor(view.level))?.turn ?? 0; },
      get level() { return Math.floor(view.level); },
      get t() { return view.level - Math.floor(view.level); },
      get vertexCount() { return view.vertexCount; },
      get instanceCount() { const s = store(); let n = 0; if (s) for (const i of s.instances.values()) if (s.meshes.has(i.mesh)) n++; return n; },
      get meshCount() { return store()?.meshes.size ?? 0; },
      get busy() { return view.state.busy; },
      get building() { return view.state.building; },
      get far() { return view.far; },
      get edges() { return view.edges; },
      get frames() { return view.frames; },
      get frameCpu() { return view.cpu; },
      clearFrames() { view.frames = []; view.cpu = []; },
      get builds() { return view.builds; },
      get cached() { return view.cached; },
      stats() {
        const s = store();
        const t = view.level - Math.floor(view.level);
        let strands = 0, open = 0, fading = 0;
        if (s) for (const i of s.instances.values()) {
          const m = s.meshes.get(i.mesh);
          if (!m) continue;
          strands += m.mesh.strandCount; open += i.open; fading += m.mesh.loopCount;
        }
        return { strands, open, closed: strands - open, fading, minLineOpacity: fading > 0 ? 1 - t : 1, edgeOpacity: 1 - t };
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
    };
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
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
