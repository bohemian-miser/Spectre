/**
 * circuit.html's worker: holds the circuit as a list of pieces, each a line
 * at its own level (`expandCircuit.ts`), and takes pieces one level down on
 * request: all of them, or those in view that are drawn large. Each step is
 * kept for Undo and sent drawn in page units, where the first step's lines
 * fit in [−1, 1].
 */
import { nodeKey } from '../metaExplorer/address';
import { CircuitExpansion, fullLinesUsed, linesUsed, strongAt, type CircuitRef, type Piece } from '../../lib/hierarchy/expandCircuit';
import { hausdorff, shapeOf } from '../../lib/hierarchy/shapeCompare';

/** One step, drawn. */
export interface StepView {
  /** The lowest and highest level of its pieces; −1 for the tiles' own lines. */
  readonly low: number;
  readonly high: number;
  readonly lines: number;
  /** Eight numbers per piece: start, two control points, end. */
  readonly curves: Float32Array;
  /** Where each piece starts its morph: its share of the piece above it, as a cubic along that piece. Null at the first step. */
  readonly from: Float32Array | null;
  /** Six corners per supertile the pieces pass through, each at its piece's level. */
  readonly hexagons: Float32Array;
  /** The drawing as points round it, normalised (`shapeOf`). */
  readonly shape: Float32Array;
  /** The shape's distance (`hausdorff`) to the step before and to the one before that. */
  readonly near: readonly [number | null, number | null];
  /** With every piece at one level: the strong-harmonic test on the lines it uses (`strongAt`, depoked metatiles); null otherwise and for the tiles. */
  readonly strong: boolean | null;
  /** Side of the largest supertile a piece above the tiles is in, in page units; 0 when all are tiles. */
  readonly side: number;
  /** Share of the circuit's tiles in pieces at level 0 or tiles, 0 to 1; null where the counts depend on a neighbour. */
  readonly resolved: number | null;
  readonly ms: number;
}

/** The part of the page in view, in page units, and pixels per page unit. */
export interface ViewBox { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number; readonly scale: number }

export type ToCircuitWorker =
  | { readonly type: 'open'; readonly ref: CircuitRef }
  /**
   * Take pieces one level down: every piece, or with `view` those whose
   * supertile is in view and more than `MIN_SIDE` pixels a side. Given up
   * if the circuit would have more than `budget` pieces.
   */
  | { readonly type: 'expand'; readonly id: number; readonly budget: number; readonly view?: ViewBox }
  | { readonly type: 'cancel' }
  /** Drop the last step. */
  | { readonly type: 'undo' };

export type FromCircuitWorker =
  | { readonly type: 'opened'; readonly closesAt: number; readonly tiles: string | null; readonly first: StepView }
  | { readonly type: 'progress'; readonly id: number; readonly walked: number }
  | { readonly type: 'step'; readonly id: number; readonly step: StepView }
  /** Nothing in view to take down. */
  | { readonly type: 'none'; readonly id: number }
  | { readonly type: 'stopped'; readonly id: number; readonly reason: 'cancelled' | 'budget'; readonly walked: number }
  /** Once every piece is a tile: by level from 0, the strong-harmonic test on the full metatiles' lines the circuit uses. */
  | { readonly type: 'full'; readonly levels: readonly boolean[] | null; readonly error?: string }
  | { readonly type: 'error'; readonly error: string };

/** A supertile this many pixels a side, in view, has its pieces taken down when zooming. */
export const MIN_SIDE = 120;

interface Step { readonly pieces: readonly Piece[]; readonly world: Float64Array; readonly shape: Float64Array }

let x: CircuitExpansion | null = null;
const steps: Step[] = [];
let centre = { x: 0, y: 0, r: 1 };
let total: bigint | null = null;
let cancelled = false;
let busy = false;
const sides = new Map<number, number>();

type Scope = { onmessage: ((e: MessageEvent<ToCircuitWorker>) => void) | null; postMessage(m: FromCircuitWorker, transfer: Transferable[]): void };
const scope = globalThis as unknown as Scope;
const post = (m: FromCircuitWorker, transfer: Transferable[] = []): void => scope.postMessage(m, transfer);

const toPage = (w: ArrayLike<number>): Float32Array => {
  const out = new Float32Array(w.length);
  for (let i = 0; i < w.length; i += 2) { out[i] = (w[i] - centre.x) / centre.r; out[i + 1] = (w[i + 1] - centre.y) / centre.r; }
  return out;
};

/** The side of a level's supertiles in page units. */
function sideAt(level: number, p: Piece): number {
  let s = sides.get(level);
  if (s === undefined) {
    const h = x!.hexagon(level, p.line.node);
    sides.set(level, (s = Math.hypot(h[2] - h[0], h[3] - h[1]) / centre.r));
  }
  return s;
}

/** A cubic's point at t. */
function at(c: ArrayLike<number>, o: number, t: number, out: Float64Array, k: number): void {
  const r = 1 - t, a = r * r * r, b = 3 * r * r * t, d = 3 * r * t * t, e = t * t * t;
  out[k] = a * c[o] + b * c[o + 2] + d * c[o + 4] + e * c[o + 6];
  out[k + 1] = a * c[o + 1] + b * c[o + 3] + d * c[o + 5] + e * c[o + 7];
}

/** Each piece's start of morph: a piece kept as it was starts where it is; a run that replaced a piece starts along it, each by its share of the run's length. */
function morphFrom(world: Float64Array, parent: Int32Array, kept: Uint8Array, above: Float64Array): Float64Array {
  const n = parent.length, out = new Float64Array(8 * n);
  for (let s = 0; s < n;) {
    let e = s;
    while (e < n && parent[e] === parent[s]) e++;
    if (kept[parent[s]]) { out.set(above.subarray(8 * parent[s], 8 * parent[s] + 8), 8 * s); s = e; continue; }
    const len: number[] = [];
    let sum = 0;
    for (let k = s; k < e; k++) { const l = Math.hypot(world[8 * k + 6] - world[8 * k], world[8 * k + 7] - world[8 * k + 1]) + 1e-12; len.push(l); sum += l; }
    let before = 0;
    for (let k = s; k < e; k++) {
      const t0 = before / sum, t1 = (before + len[k - s]) / sum;
      before += len[k - s];
      for (let i = 0; i < 4; i++) at(above, 8 * parent[s], t0 + ((t1 - t0) * i) / 3, out, 8 * k + 2 * i);
    }
    s = e;
  }
  return out;
}

function view(st: Step, from: Float64Array | null, ms: number): StepView {
  const x0 = x!;
  let low = Infinity, high = -Infinity, side = 0;
  const nodes = new Map<string, number[]>();
  let resolved: bigint | null = 0n;
  for (const p of st.pieces) {
    low = Math.min(low, p.level); high = Math.max(high, p.level);
    const hl = Math.max(0, p.level), k = `${hl}|${nodeKey(p.line.node)}`;
    if (!nodes.has(k)) nodes.set(k, x0.hexagon(hl, p.line.node));
    if (p.level >= 0) side = Math.max(side, sideAt(p.level, p));
    if (resolved !== null && p.level <= 0) { const t = x0.pieceTiles(p); resolved = t === null ? null : resolved + t; }
  }
  const corners = new Float64Array(12 * nodes.size);
  let o = 0;
  for (const c of nodes.values()) { corners.set(c, o); o += 12; }
  const i = steps.indexOf(st);
  const near: [number | null, number | null] = [i >= 1 ? hausdorff(st.shape, steps[i - 1].shape) : null, i >= 2 ? hausdorff(st.shape, steps[i - 2].shape) : null];
  const uniform = low === high && low >= 0;
  const strong = uniform ? strongAt((l) => x0.state(l), low, linesUsed({ level: low, lines: st.pieces.map((p) => p.line), parent: new Int32Array(0) })) : null;
  return {
    low, high, lines: st.pieces.length, curves: toPage(st.world), from: from ? toPage(from) : null, hexagons: toPage(corners),
    shape: Float32Array.from(st.shape), near, strong, side,
    resolved: resolved === null || !total ? null : Number((resolved * 1_000_000n) / total) / 1_000_000, ms,
  };
}

const transfers = (v: StepView): Transferable[] => [v.curves.buffer, v.hexagons.buffer, v.shape.buffer, ...(v.from ? [v.from.buffer] : [])];

/** Whether a piece is taken down: every piece above the tiles, or with a view those big enough in it. */
function wanted(p: Piece, k: number, world: Float64Array, v: ViewBox | undefined): boolean {
  if (p.level < 0) return false;
  if (!v) return true;
  const side = sideAt(p.level, p);
  if (side * v.scale < MIN_SIDE) return false;
  let lx = Infinity, ly = Infinity, hx = -Infinity, hy = -Infinity;
  for (let i = 0; i < 8; i += 2) {
    const px = (world[8 * k + i] - centre.x) / centre.r, py = (world[8 * k + i + 1] - centre.y) / centre.r;
    lx = Math.min(lx, px); hx = Math.max(hx, px); ly = Math.min(ly, py); hy = Math.max(hy, py);
  }
  return hx + side >= v.x0 && lx - side <= v.x1 && hy + side >= v.y0 && ly - side <= v.y1;
}

async function expand(id: number, budget: number, v: ViewBox | undefined): Promise<void> {
  if (!x || busy || steps.length === 0) return;
  const last = steps[steps.length - 1];
  const take = last.pieces.map((p, k) => wanted(p, k, last.world, v));
  if (!take.some(Boolean)) { post({ type: 'none', id }); return; }
  busy = true;
  cancelled = false;
  const started = performance.now();
  try {
    const pieces: Piece[] = [], parent: number[] = [];
    let mark = 4096;
    for (let i = 0; i < last.pieces.length; i++) {
      if (take[i]) for (const c of x.children(last.pieces[i])) { pieces.push(c); parent.push(i); }
      else { pieces.push(last.pieces[i]); parent.push(i); }
      if (pieces.length >= mark) {
        mark += 4096;
        post({ type: 'progress', id, walked: pieces.length });
        await new Promise((r) => setTimeout(r, 0));
        if (cancelled || pieces.length > budget) break;
      }
    }
    await new Promise((r) => setTimeout(r, 0));
    if (cancelled || pieces.length > budget) {
      post({ type: 'stopped', id, reason: cancelled ? 'cancelled' : 'budget', walked: pieces.length });
      return;
    }
    const world = x.pieceCurves(pieces);
    const st: Step = { pieces, world, shape: shapeOf(world) };
    steps.push(st);
    const kept = Uint8Array.from(take, (t) => (t ? 0 : 1));
    const sv = view(st, morphFrom(world, Int32Array.from(parent), kept, last.world), performance.now() - started);
    post({ type: 'step', id, step: sv }, transfers(sv));
    if (sv.high < 0) {
      try {
        const lines = pieces.map((p) => p.line);
        const full = fullLinesUsed(x, { level: -1, lines, parent: new Int32Array(0) });
        post({ type: 'full', levels: full.levels.slice(0, -1).map((u, k) => strongAt((l) => full.borders.state(l), k, u)) });
      } catch (e) {
        post({ type: 'full', levels: null, error: String(e) });
      }
    }
  } catch (e) {
    post({ type: 'error', error: String(e instanceof Error ? e.message : e) });
  } finally {
    busy = false;
  }
}

scope.onmessage = (ev: MessageEvent<ToCircuitWorker>): void => {
  const m = ev.data;
  try {
    if (m.type === 'open') {
      const started = performance.now();
      x = new CircuitExpansion(m.ref);
      steps.length = 0;
      sides.clear();
      const pieces = x.firstPieces();
      const world = x.pieceCurves(pieces);
      let lx = Infinity, ly = Infinity, hx = -Infinity, hy = -Infinity;
      for (let i = 0; i < world.length; i += 2) { lx = Math.min(lx, world[i]); hx = Math.max(hx, world[i]); ly = Math.min(ly, world[i + 1]); hy = Math.max(hy, world[i + 1]); }
      centre = { x: (lx + hx) / 2, y: (ly + hy) / 2, r: Math.max(hx - lx, hy - ly) / 2 || 1 };
      total = x.tiles();
      const st: Step = { pieces, world, shape: shapeOf(world) };
      steps.push(st);
      const sv = view(st, null, performance.now() - started);
      post({ type: 'opened', closesAt: m.ref.level + 1, tiles: total === null ? null : total.toString(), first: sv }, transfers(sv));
    } else if (m.type === 'expand') void expand(m.id, m.budget, m.view);
    else if (m.type === 'cancel') cancelled = true;
    else if (m.type === 'undo') { if (steps.length > 1) steps.pop(); }
  } catch (e) {
    post({ type: 'error', error: String(e instanceof Error ? e.message : e) });
  }
};
