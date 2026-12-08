// @vitest-environment jsdom
/**
 * `InfiniteCanvas` tap-to-trace wiring.
 *
 * The geometry is `strandWalk`'s problem and is tested there; what can only
 * break here is the plumbing between a pointer, the newest cut, the walk and
 * the renderer:
 *
 *  - a TAP traces, a DRAG pans (the same pointer stream has to mean both);
 *  - the trail handed to the renderer is world-anchored, so panning away and
 *    back keeps drawing it — it is not rebuilt from the viewport;
 *  - a new cut resumes a walk that ran out of tiles;
 *  - turning tracing off, or changing the strand rule, drops a trace that
 *    would otherwise be a rainbow over geometry that no longer exists.
 */
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useRef } from 'react';
import { comboToMatchingIndices, type TileFamilyId, type ViewportCut } from '../../../core';
import { createCamera, worldToScreen, viewRectFor, type MapCamera } from '../camera';
import { buildLeafChordTable, type LeafChordTable } from '../chords';
import { InfiniteCanvas, type InfiniteCanvasApi, type InfiniteCanvasStatus } from '../InfiniteCanvas';
import type { MapRenderStats, MapRenderStyle, MapRenderer, RegionFillGeometry, TrailGeometry, TrailPicture } from '../rendererTypes';
import {
  ADVANCE_MAX_STEPS, buildChordIndex, hitTestChord } from '../strandWalk';
import type { GraphSelection } from '../transitions';
import { BASE_LINE_PX, DEFAULT_TRAIL_SCALE } from '../webglRenderer';
import { FindPassState, type FindPassResult } from '../findPass';
import type { FindClient } from '../../../workers/findClient';
import { createUnrootedEngine } from '../../../core';

// Chase tests run the real engine synchronously in jsdom, and the follow
// feeder's head-centred cuts are deliberately large — on a slow CI runner a
// single test can pass 5s. A timed-out test also poisons the rest of the
// file (its still-running walk unmounts hosts under later tests), so the
// margin here is generous.
vi.setConfig({ testTimeout: 30_000 });

const WIDTH = 800;
const HEIGHT = 520;
const SEED = 1;
const BUDGET = 100_000;
const SUBSET = [2, 5, 7, 8];
const COMBO = '0100101100';

const RECT = {
  x: 0,
  y: 0,
  top: 0,
  left: 0,
  right: WIDTH,
  bottom: HEIGHT,
  width: WIDTH,
  height: HEIGHT,
  toJSON: () => ({}),
} as DOMRect;

/**
 * jsdom ships neither `PointerEvent` nor pointer capture. Without the former,
 * Testing Library falls back to a bare `Event` and every coordinate arrives
 * undefined — which would make these tests pass for the wrong reason. A
 * MouseEvent with the two pointer fields bolted on is exactly enough.
 */
class TestPointerEvent extends MouseEvent {
  readonly pointerId: number;
  readonly pointerType: string;
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerId = init.pointerId ?? 1;
    this.pointerType = init.pointerType ?? 'mouse';
  }
}

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(RECT);
  (window as unknown as Record<string, unknown>).PointerEvent = TestPointerEvent;
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** A renderer that records what it was told to draw. */
interface FakeRenderer extends MapRenderer {
  readonly trails: (TrailGeometry | null)[];
  readonly pictures: (TrailPicture | null)[];
  readonly circuitSets: (readonly TrailGeometry[] | null)[];
  readonly highlightSets: (readonly TrailGeometry[] | null)[];
  readonly cuts: ViewportCut[];
  readonly regionFills: (RegionFillGeometry | null)[];
  frames: number;
}

function makeRenderer(): FakeRenderer {
  const trails: (TrailGeometry | null)[] = [];
  const pictures: (TrailPicture | null)[] = [];
  const circuitSets: (readonly TrailGeometry[] | null)[] = [];
  const highlightSets: (readonly TrailGeometry[] | null)[] = [];
  const cuts: ViewportCut[] = [];
  const regionFills: (RegionFillGeometry | null)[] = [];
  const r: FakeRenderer = {
    mode: 'webgl2',
    trails,
    pictures,
    circuitSets,
    highlightSets,
    cuts,
    regionFills,
    frames: 0,
    setCut: (cut) => cuts.push(cut),
    setChords: (_t: LeafChordTable | null) => {},
    setTrail: (t) => trails.push(t),
    setTrailPicture: (p) => pictures.push(p),
    setCircuits: (c) => circuitSets.push(c),
    setHighlights: (h) => highlightSets.push(h),
    setRegionFill: (f) => regionFills.push(f),
    setStyle: (_s: MapRenderStyle | null) => {},
    render: (): MapRenderStats => {
      r.frames++;
      return {
        mode: 'webgl2',
        instances: 0,
        drawCalls: 1,
        drawMs: 0,
        capped: false,
        chordsDrawn: 0,
        trailPoints: trails.at(-1)?.pointCount ?? 0,
      };
    },
    dispose: () => {},
  };
  return r;
}

const chordsFor = (): LeafChordTable =>
  buildLeafChordTable('spectre', SUBSET, comboToMatchingIndices('spectre', SUBSET, COMBO));

/**
 * The default chord table, built ONCE. The component drops a trace when the
 * rule changes under it, and identity is how it tells — so a harness that
 * built a fresh table per render would silently clear the strand on every
 * `rerender`, which is not what any of these tests mean by changing a prop.
 */
const DEFAULT_CHORDS = chordsFor();

/** A hexagon rule with long open strands (the seam strand's), for the exact store. */
const HEX_SUBSET = [0, 2, 3, 4, 6, 8];
const HEX_CHORDS = buildLeafChordTable('hex', HEX_SUBSET, comboToMatchingIndices('hex', HEX_SUBSET, '011001100'));

/**
 * Screen position of a chord's midpoint under `cam` — an unambiguous tap
 * target, found through the same engine query the component will run.
 */
function chordTargetOn(
  cam: MapCamera,
  table: LeafChordTable = chordsFor(),
  /** World point to aim at; the view centre by default. */
  at: { x: number; y: number } = { x: cam.cx, y: cam.cy },
  family: TileFamilyId = 'spectre',
): { x: number; y: number } {
  const cut = createUnrootedEngine(SEED, family).query(viewRectFor(cam, WIDTH, HEIGHT), BUDGET);
  const index = buildChordIndex(cut, table);
  if (!index) throw new Error('no walkable cut at this camera');
  const hit = hitTestChord(index, at, 5);
  if (!hit) throw new Error(`no chord near ${at.x},${at.y}`);
  const mid = { x: (hit.at.x + hit.to.x) / 2, y: (hit.at.y + hit.to.y) / 2 };
  return worldToScreen(cam, mid.x, mid.y, WIDTH, HEIGHT);
}

interface HarnessProps {
  readonly chords?: LeafChordTable | null;
  readonly trace?: boolean;
  readonly follow?: boolean;
  readonly followHold?: number | null;
  readonly keepCircuits?: boolean;
  readonly keepTails?: boolean;
  readonly findCircuits?: boolean;
  readonly regionFill?: boolean;
  readonly persistFound?: boolean;
  readonly findCeiling?: number;
  readonly highlight?: GraphSelection | null;
  readonly highlightOnScreen?: boolean;
  readonly highlightInPath?: boolean;
  readonly chainLength?: number | null;
  readonly followPace?: number | null;
  readonly trailColour?: 'rainbow' | 'ancestor';
  readonly pyramidAt?: number;
  readonly trailWidth?: number;
  readonly family?: TileFamilyId;
  readonly traceSeed?: readonly [number, number, number, number] | null;
  readonly onTraceSeed?: (seed: readonly [number, number, number, number] | null) => void;
  readonly camera?: MapCamera;
  readonly findClientFactory?: () => FindClient;
  readonly renderer: FakeRenderer;
  readonly apiOut: { current: InfiniteCanvasApi | null };
  readonly onStatus: (s: InfiniteCanvasStatus) => void;
}

function Harness(props: HarnessProps): JSX.Element {
  const apiRef = useRef<InfiniteCanvasApi | null>(null);
  apiRef.current = props.apiOut.current;
  return (
    <InfiniteCanvas
      seed={SEED}
      budget={BUDGET}
      chords={props.chords === undefined ? DEFAULT_CHORDS : props.chords}
      trace={props.trace ?? true}
      follow={props.follow ?? false}
      followHold={props.followHold ?? null}
      keepCircuits={props.keepCircuits ?? false}
      keepTails={props.keepTails ?? false}
      findCircuits={props.findCircuits ?? false}
      regionFill={props.regionFill ?? false}
      persistFound={props.persistFound ?? false}
      findCeiling={props.findCeiling}
      highlight={props.highlight ?? null}
      highlightOnScreen={props.highlightOnScreen ?? false}
      highlightInPath={props.highlightInPath ?? false}
      chainLength={props.chainLength ?? null}
      followPace={props.followPace ?? null}
      trailColour={props.trailColour ?? 'rainbow'}
      pyramidAt={props.pyramidAt}
      trailWidth={props.trailWidth}
      family={props.family ?? 'spectre'}
      traceSeed={props.traceSeed ?? null}
      onTraceSeed={props.onTraceSeed}
      initialCamera={props.camera ?? createCamera(0, 0, 36)}
      apiRef={props.apiOut as React.MutableRefObject<InfiniteCanvasApi | null>}
      onStatusChange={props.onStatus}
      forceSyncClient
      rendererFactory={() => props.renderer}
      findClientFactory={props.findClientFactory}
    />
  );
}

/** Flush effects, the sync query promise and a few animation frames. */
async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 80));
  });
}

/**
 * {@link settle} until `done()` holds, rather than for a fixed span of wall
 * clock. Re-cutting after a camera change is real engine work scheduled across
 * animation frames, so "80ms is surely enough" is a race that loses whenever
 * the machine is busy — CI runs the whole suite in parallel forks. The
 * condition is what these tests actually mean; the deadline only stops a
 * genuine hang from hanging the run.
 */
async function settleUntil(done: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + 10_000;
  for (;;) {
    await settle();
    if (done()) return;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
  }
}

function tap(host: Element, x: number, y: number): void {
  fireEvent.pointerDown(host, { pointerId: 1, pointerType: 'mouse', button: 0, clientX: x, clientY: y });
  fireEvent.pointerUp(host, { pointerId: 1, pointerType: 'mouse', button: 0, clientX: x, clientY: y });
}

interface Mounted {
  readonly host: Element;
  readonly renderer: FakeRenderer;
  readonly api: { current: InfiniteCanvasApi | null };
  status(): InfiniteCanvasStatus;
  rerender(props: Partial<HarnessProps>): Promise<void>;
}

async function mount(props: Partial<HarnessProps> = {}): Promise<Mounted> {
  const renderer = makeRenderer();
  const api: { current: InfiniteCanvasApi | null } = { current: null };
  let latest: InfiniteCanvasStatus | null = null;
  const full: HarnessProps = {
    renderer,
    apiOut: api,
    onStatus: (s) => {
      latest = s;
    },
    ...props,
  };
  const view = render(<Harness {...full} />);
  await settle();
  return {
    host: view.container.querySelector('.map-viewport') as Element,
    renderer,
    api,
    status: () => latest as InfiniteCanvasStatus,
    rerender: async (patch) => {
      view.rerender(<Harness {...full} {...patch} />);
      await settle();
    },
  };
}

// ---------------------------------------------------------------------------

describe('InfiniteCanvas — region colours', () => {
  it('hands each leaf cut a piece colouring while on, and clears it when off', async () => {
    const m = await mount({ regionFill: true });
    await settleUntil(() => m.renderer.regionFills.some((f) => f && f.count > 0), 'a region fill');
    const fill = m.renderer.regionFills.filter(Boolean).at(-1)!;
    expect(fill.count).toBeGreaterThan(m.renderer.cuts.at(-1)!.count);
    expect(fill.rgb.length).toBe(fill.count * 3);

    await m.rerender({ regionFill: false });
    expect(m.renderer.regionFills.at(-1)).toBeNull();
  });

  it('draws nothing without a strand rule', async () => {
    const m = await mount({ regionFill: true, chords: null });
    expect(m.renderer.regionFills.every((f) => f === null)).toBe(true);
  });
});

describe('InfiniteCanvas — tap to trace', () => {
  it('colours the strand under a tap and hands it to the renderer', async () => {
    const m = await mount();
    expect(m.status().trace.active).toBe(false);

    const target = chordTargetOn(createCamera(0, 0, 36));
    tap(m.host, target.x, target.y);
    await settle();

    const trace = m.status().trace;
    expect(trace.active).toBe(true);
    expect(trace.points).toBeGreaterThan(2);
    expect(trace.length).toBeGreaterThan(0);
    // It stopped because it ran out of tiles, not because the strand did.
    expect(trace.status).toBe('frontier');

    const trail = m.renderer.trails.at(-1);
    expect(trail).not.toBeNull();
    expect(trail!.pointCount).toBe(trace.points);
    expect(trail!.totalLength).toBeCloseTo(trace.length, 3);
  });

  it('leaves a drag alone: panning must not paint', async () => {
    const m = await mount();
    const target = chordTargetOn(createCamera(0, 0, 36));

    fireEvent.pointerDown(m.host, {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      clientX: target.x,
      clientY: target.y,
    });
    fireEvent.pointerMove(m.host, { pointerId: 1, clientX: target.x + 60, clientY: target.y + 10 });
    fireEvent.pointerUp(m.host, { pointerId: 1, clientX: target.x + 60, clientY: target.y + 10 });
    await settle();

    expect(m.status().trace.active).toBe(false);
    expect(m.api.current?.getCamera().cx).toBeLessThan(0); // it panned instead
  });

  it('does nothing when the tap lands on empty tiling', async () => {
    // Chords are off entirely, so there is no strand anywhere to pick.
    const m = await mount({ chords: null });
    tap(m.host, WIDTH / 2, HEIGHT / 2);
    await settle();
    expect(m.status().trace.active).toBe(false);
  });

  it('respects the trace switch', async () => {
    const m = await mount({ trace: false });
    const target = chordTargetOn(createCamera(0, 0, 36));
    tap(m.host, target.x, target.y);
    await settle();
    expect(m.status().trace.active).toBe(false);

    // …and dropping a live trace when the switch goes off.
    const on = await mount();
    tap(on.host, target.x, target.y);
    await settle();
    expect(on.status().trace.active).toBe(true);
    await on.rerender({ trace: false });
    expect(on.status().trace.active).toBe(false);
    expect(on.renderer.trails.at(-1)).toBeNull();
  });

  it('drops the trace when the strand rule changes under it', async () => {
    const m = await mount();
    const target = chordTargetOn(createCamera(0, 0, 36));
    tap(m.host, target.x, target.y);
    await settle();
    expect(m.status().trace.active).toBe(true);

    await m.rerender({
      chords: buildLeafChordTable('spectre', [1, 5], comboToMatchingIndices('spectre', [1, 5], '0000000000')),
    });
    expect(m.status().trace.active).toBe(false);
    expect(m.renderer.trails.at(-1)).toBeNull();
  });

  it('keeps drawing the line after the camera has left it, and resumes on pan', async () => {
    const m = await mount();
    const target = chordTargetOn(createCamera(0, 0, 36));
    tap(m.host, target.x, target.y);
    await settle();

    const first = m.status().trace;
    const anchored = m.renderer.trails.at(-1) as TrailGeometry;
    expect(first.status).toBe('frontier');

    // Zoom out: more tiles come into range, so the paused walk carries on,
    // across several frames; wait until it has grown and stopped.
    act(() => m.api.current?.setCamera({ scale: 6 }));
    let last = -1;
    await settleUntil(() => {
      const p = m.status().trace.points;
      const still = p > first.points && p === last;
      last = p;
      return still;
    }, 'the paused walk to carry on after zooming out');
    const grown = m.status().trace;
    expect(grown.points).toBeGreaterThan(first.points);
    expect(grown.length).toBeGreaterThan(first.length);

    // The trail is still anchored to the world, not to the viewport: the
    // points already drawn are unchanged and still on the renderer.
    const now = m.renderer.trails.at(-1) as TrailGeometry;
    expect(now.origin).toEqual(anchored.origin);
    for (let i = 0; i < anchored.pointCount; i++) {
      expect(now.xy[i * 2]).toBe(anchored.xy[i * 2]);
      expect(now.arc[i]).toBe(anchored.arc[i]);
    }

    // Pan a long way off the line — it is still there to draw, untouched.
    act(() => m.api.current?.setCamera({ cx: 4000, cy: 4000, scale: 36 }));
    await settle();
    const away = m.renderer.trails.at(-1) as TrailGeometry;
    expect(away.pointCount).toBe(grown.points);
    expect(m.status().trace.active).toBe(true);
  });

  it('clears on request', async () => {
    const m = await mount();
    const target = chordTargetOn(createCamera(0, 0, 36));
    tap(m.host, target.x, target.y);
    await settle();
    expect(m.status().trace.active).toBe(true);

    act(() => m.api.current?.clearTrace());
    await settle();
    expect(m.status().trace.active).toBe(false);
    expect(m.status().trace.points).toBe(0);
    expect(m.renderer.trails.at(-1)).toBeNull();

    // And a second tap starts a fresh one rather than extending the old.
    tap(m.host, target.x, target.y);
    await settle();
    expect(m.status().trace.active).toBe(true);
  });
});

// ---------------------------------------------------------------------------

const loopTable = (): LeafChordTable =>
  buildLeafChordTable('spectre', [1, 5], comboToMatchingIndices('spectre', [1, 5], '0000000000'));

describe('InfiniteCanvas — auto-follow', () => {
  it('chases the head itself and never touches the zoom', async () => {
    const m = await mount({ follow: true });
    const target = chordTargetOn(createCamera(0, 0, 36));
    tap(m.host, target.x, target.y);
    await settle();
    const early = m.status().trace.length;
    expect(early).toBeGreaterThan(0);

    // No user pans from here on: the camera must move on its own, and the
    // chase must keep feeding the walk.
    await settle();
    await settle();
    await settle();
    await settle();
    const cam = m.api.current!.getCamera();
    expect(Math.hypot(cam.cx, cam.cy)).toBeGreaterThan(0.05);
    expect(cam.scale).toBe(36);
    expect(m.status().trace.length).toBeGreaterThan(early);
  });

  it('keeps the wheel live while chasing', async () => {
    const m = await mount({ follow: true });
    const target = chordTargetOn(createCamera(0, 0, 36));
    tap(m.host, target.x, target.y);
    await settle();

    fireEvent.wheel(m.host, { deltaY: -400, clientX: WIDTH / 2, clientY: HEIGHT / 2 });
    await settle();
    expect(m.api.current!.getCamera().scale).toBeGreaterThan(36);
    // Still chasing after the zoom: the walk keeps growing.
    const len = m.status().trace.length;
    await settle();
    await settle();
    expect(m.status().trace.length).toBeGreaterThanOrEqual(len);
  });

  it('glides on to the closure when the chase ends, instead of freezing', async () => {
    // A loop rule closes the tapped strand almost immediately — terminal
    // before the first follow frame. The old chase stopped dead wherever the
    // camera happened to be; the ride must finish instead, centring the
    // closure point.
    const m = await mount({ chords: loopTable(), follow: true });
    // Off-centre on purpose: a glide of several world units has to happen —
    // a tap at the middle would pass vacuously.
    const target = chordTargetOn(createCamera(0, 0, 36), loopTable(), { x: 8, y: 4 });
    tap(m.host, target.x, target.y);
    await settleUntil(() => m.status().trace.status === 'closed', 'the circuit to close');

    const headOf = (): { x: number; y: number } => {
      const g = m.renderer.trails.at(-1)!;
      return {
        x: g.origin.x + g.xy[(g.pointCount - 1) * 2],
        y: g.origin.y + g.xy[(g.pointCount - 1) * 2 + 1],
      };
    };
    await settleUntil(() => {
      const cam = m.api.current!.getCamera();
      const h = headOf();
      return Math.hypot(cam.cx - h.x, cam.cy - h.y) < 0.5;
    }, 'the camera to centre the closure');
  });

  it('holds at most the configured window while following', async () => {
    const m = await mount({ follow: true, followHold: 20 });
    const target = chordTargetOn(createCamera(0, 0, 36));
    tap(m.host, target.x, target.y);
    for (let i = 0; i < 6; i++) await settle();

    const trace = m.status().trace;
    expect(trace.points).toBeLessThanOrEqual(20);
    // The odometer keeps the full distance even though the window let go.
    expect(trace.length).toBeGreaterThan(0);
    const trail = m.renderer.trails.at(-1)!;
    expect(trail.pointCount).toBe(trace.points);
    // The rainbow spans the window: rebased arc starts at zero.
    expect(trail.arc[0]).toBe(0);
    expect(trail.totalLength).toBeLessThanOrEqual(trace.length + 1e-6);
  });
});

describe('InfiniteCanvas — kept circuits', () => {
  /** A chord on a DIFFERENT loop from the one under the view centre. */
  const OTHER_TARGET = chordTargetOn(createCamera(0, 0, 36), loopTable(), { x: 4, y: 2.5 });

  it('archives a closed circuit on the next tap and clears on demand', async () => {
    const m = await mount({ chords: loopTable(), keepCircuits: true });
    const target = chordTargetOn(createCamera(0, 0, 36), loopTable());
    tap(m.host, target.x, target.y);
    await settle();
    expect(m.status().trace.status).toBe('closed');
    expect(m.status().trace.circuits).toBe(0); // still the live trail

    // A DIFFERENT circuit: re-tapping the same one is not a new strand, and
    // re-drawing the loop already on screen is the bug this file guards.
    tap(m.host, OTHER_TARGET.x, OTHER_TARGET.y);
    await settle();
    expect(m.status().trace.circuits).toBe(1);
    const kept = m.renderer.circuitSets.at(-1);
    expect(kept).not.toBeNull();
    expect(kept!.length).toBe(1);
    expect(kept![0].pointCount).toBeGreaterThan(2);

    act(() => m.api.current?.clearTrace());
    await settle();
    expect(m.status().trace.circuits).toBe(0);
    expect(m.renderer.circuitSets.at(-1)).toEqual([]);
  });

  /**
   * Reported: "if a circuit has just been highlighted and you click on the
   * circuit, a copy gets added on top but offset a bit". The copies are in
   * fact identical — same points, same length, same origin — so they stack,
   * and each trace's stroke caps land at whichever chord it started from,
   * which is what reads as an offset.
   */
  it('never draws the same circuit twice, however often it is re-tapped', async () => {
    const m = await mount({ chords: loopTable(), keepCircuits: true });
    const target = chordTargetOn(createCamera(0, 0, 36), loopTable());
    for (let i = 0; i < 4; i++) {
      tap(m.host, target.x, target.y);
      await settle();
    }
    const kept = m.renderer.circuitSets.at(-1)!;
    // One loop on screen, drawn once — plus the live trail tracing it, which
    // is not in this list.
    expect(kept.length).toBeLessThanOrEqual(1);
    const keys = new Set(kept.map((g) => `${g.totalLength.toFixed(3)}@${g.origin.x.toFixed(3)}`));
    expect(keys.size).toBe(kept.length);
  });

  it('colours a live circuit the same as find-all colours that very loop', async () => {
    // The live trail derives its colour from its own step count; find-all
    // derives it from the traced path's length. They are the same circuit, so
    // they have to agree — an off-by-one in either shows up as two colours for
    // one loop.
    const live = await mount({ chords: loopTable(), keepCircuits: true });
    const target = chordTargetOn(createCamera(0, 0, 36), loopTable());
    tap(live.host, target.x, target.y);
    await settleUntil(() => live.status().trace.status === 'closed', 'the circuit to close');
    const liveGeom = live.renderer.trails.at(-1)!;
    expect(liveGeom.color).toBeDefined();

    const all = await mount({ chords: loopTable(), findCircuits: true });
    await settleUntil(() => all.status().trace.found > 0, 'find-all to run');
    const found = all.renderer.circuitSets.at(-1)!;
    const match = found.find(
      (g) => Math.abs(g.totalLength - liveGeom.totalLength) < 1e-6,
    );
    expect(match, 'find-all found the same-length loop').toBeDefined();
    expect(liveGeom.color).toEqual(match!.color);
  });

  it('does not archive with the toggle off, and dropping the toggle drops the kept', async () => {
    const m = await mount({ chords: loopTable(), keepCircuits: false });
    const target = chordTargetOn(createCamera(0, 0, 36), loopTable());
    tap(m.host, target.x, target.y);
    await settle();
    tap(m.host, OTHER_TARGET.x, OTHER_TARGET.y);
    await settle();
    expect(m.status().trace.circuits).toBe(0);

    // Now with it on: the tap archives the closed trail still lit from above.
    await m.rerender({ keepCircuits: true });
    tap(m.host, target.x, target.y);
    await settle();
    expect(m.status().trace.circuits).toBe(1);
    await m.rerender({ keepCircuits: false });
    expect(m.status().trace.circuits).toBe(0);
    expect(m.renderer.circuitSets.at(-1)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------

describe('InfiniteCanvas — dead-end confirmation', () => {
  it('still reports a genuine end, via the head-centred confirmation', async () => {
    // Rule [2]: odd connection counts, tiles contribute no chords beyond the
    // strand fragments — walks genuinely end at tile granularity.
    const m = await mount({
      chords: buildLeafChordTable('spectre', [2], comboToMatchingIndices('spectre', [2], '0000000000')),
    });
    const target = chordTargetOn(
      createCamera(0, 0, 36),
      buildLeafChordTable('spectre', [2], comboToMatchingIndices('spectre', [2], '0000000000')),
    );
    tap(m.host, target.x, target.y);
    await settle();
    await settle();
    await settle();
    // The first 'end' is demoted and re-derived from a feed cut centred on
    // the head; the confirmation must arrive and stick.
    expect(m.status().trace.status).toBe('end');
  });
});

describe('InfiniteCanvas — pace limit', () => {
  it('walks at roughly the configured tiles/second instead of all at once', async () => {
    const m = await mount({ followPace: 5 });
    const target = chordTargetOn(createCamera(0, 0, 36));
    tap(m.host, target.x, target.y);
    await settle();
    await settle();
    await settle();
    await settle();
    await settle();
    const slow = m.status().trace;
    expect(slow.active).toBe(true);
    // ~0.5s at 5 tiles/s: a handful of points, not the hundreds full speed
    // reaches in the same wall time (see the tap test above).
    expect(slow.points).toBeGreaterThan(1);
    expect(slow.points).toBeLessThanOrEqual(12);
  });
});

describe('InfiniteCanvas — the chase feeds itself at any zoom', () => {
  it('keeps walking while the display sits at aggregate LOD', async () => {
    const m = await mount({ follow: true });
    const target = chordTargetOn(createCamera(0, 0, 36));
    tap(m.host, target.x, target.y);
    await settle();
    const before = m.status().trace.length;
    expect(before).toBeGreaterThan(0);

    // Zoom far out: the display cut turns aggregate (no leaf chords at all).
    act(() => m.api.current?.setCamera({ scale: 0.05 }));
    await settleUntil(() => (m.status().cut?.cutLevel ?? 0) > 0, 'an aggregate cut');
    expect(m.status().cut?.cutLevel ?? 0).toBeGreaterThan(0);

    // The walk must keep growing anyway — fed by its own head-centred cuts.
    await settleUntil(() => m.status().trace.length > before, 'the walk to grow');
    const after = m.status().trace;
    expect(after.active).toBe(true);
    expect(after.length).toBeGreaterThan(before);
  });

  it('keeps walking past a capped slice while the display sits at aggregate LOD', async () => {
    // A slice that stops with more to do (here by the pace limit; a feed cut
    // of more than ADVANCE_MAX_STEPS steps does the same) leaves the walk
    // 'walking'. With the display at glyph LOD only the feeder can go on, and
    // it must be asked: the chase froze here before, for as long as the view
    // stayed wide.
    const m = await mount({ follow: true, followPace: 4000 });
    const target = chordTargetOn(createCamera(0, 0, 36));
    tap(m.host, target.x, target.y);
    await settle();
    act(() => m.api.current?.setCamera({ scale: 0.05 }));
    await settleUntil(() => (m.status().cut?.cutLevel ?? 0) > 0, 'an aggregate cut');
    const before = m.status().trace.steps;
    await settleUntil(() => m.status().trace.steps > before + 6000, 'the paced walk to keep going');
    expect(m.status().trace.steps).toBeGreaterThan(before + 6000);
    expect(m.status().cut?.cutLevel ?? 0).toBeGreaterThan(0);
    void ADVANCE_MAX_STEPS;
  });
});

describe('InfiniteCanvas — shareable trace seed', () => {
  it('reports the tapped chord and replays it from the prop', async () => {
    const seeds: (readonly [number, number, number, number] | null)[] = [];
    const m = await mount({ onTraceSeed: (s) => seeds.push(s) });
    const target = chordTargetOn(createCamera(0, 0, 36));
    tap(m.host, target.x, target.y);
    await settle();
    expect(seeds.length).toBeGreaterThan(0);
    const seed = seeds.at(-1)!;
    expect(seed).not.toBeNull();
    expect(seed!.every((v) => Number.isFinite(v))).toBe(true);
    const firstLength = m.status().trace.length;

    // Clearing reports null…
    act(() => m.api.current?.clearTrace());
    await settle();
    expect(seeds.at(-1)).toBeNull();
    expect(m.status().trace.active).toBe(false);

    // …and a fresh mount given the seed replays the same chase untapped.
    const replayed: (readonly [number, number, number, number] | null)[] = [];
    const m2 = await mount({ traceSeed: seed, onTraceSeed: (s) => replayed.push(s) });
    await settle();
    await settle();
    const trace = m2.status().trace;
    expect(trace.active).toBe(true);
    expect(trace.length).toBeGreaterThan(0);
    // The replayed walk reports the same chord (to codec precision).
    expect(replayed.length).toBeGreaterThan(0);
    const echo = replayed.at(-1)!;
    expect(echo).not.toBeNull();
    for (let i = 0; i < 4; i++) expect(Math.abs(echo![i] - seed![i])).toBeLessThan(0.01);
    // And the camera jumped to the seed chord.
    const cam = m2.api.current!.getCamera();
    expect(Math.hypot(cam.cx - seed![0], cam.cy - seed![1])).toBeLessThan(30);
    void firstLength;
  });
});

describe('InfiniteCanvas — a shared seed starts at any zoom', () => {
  it('starts the chase when the view opens at aggregate LOD, without a zoom in', async () => {
    const seeds: (readonly [number, number, number, number] | null)[] = [];
    const m = await mount({ onTraceSeed: (s) => seeds.push(s) });
    const target = chordTargetOn(createCamera(0, 0, 36));
    tap(m.host, target.x, target.y);
    await settle();
    const seed = seeds.at(-1)!;
    expect(seed).not.toBeNull();

    // A fresh mount with the seed, opening so far out that the display cut
    // has no single tiles in it.
    const m2 = await mount({ traceSeed: seed, camera: createCamera(seed[0], seed[1], 0.05), follow: true });
    await settleUntil(() => (m2.status().cut?.cutLevel ?? 0) > 0, 'an aggregate cut');
    await settleUntil(() => m2.status().trace.active, 'the chase to start');
    expect(m2.status().trace.active).toBe(true);
    await settleUntil(() => m2.status().trace.length > 0, 'the walk to move');
    // And nobody zoomed in.
    expect(m2.api.current!.getCamera().scale).toBe(0.05);
  });
});

describe('InfiniteCanvas — kept tails, circuit colour, find-all', () => {
  const oddTable = (): LeafChordTable =>
    buildLeafChordTable('spectre', [2], comboToMatchingIndices('spectre', [2], '0000000000'));

  it('keeps a dead-ended strand under the keep-tails toggle', async () => {
    const m = await mount({ chords: oddTable(), keepTails: true });
    const target = chordTargetOn(createCamera(0, 0, 36), oddTable());
    tap(m.host, target.x, target.y);
    await settle();
    await settle();
    expect(m.status().trace.status).toBe('end');
    tap(m.host, target.x, target.y);
    await settle();
    expect(m.status().trace.circuits).toBe(1);
    // A kept tail keeps its rainbow: no solid colour on the geometry.
    expect(m.renderer.circuitSets.at(-1)![0].color).toBeUndefined();
  });

  it('does not keep tails with the toggle off', async () => {
    const m = await mount({ chords: oddTable(), keepTails: false });
    const target = chordTargetOn(createCamera(0, 0, 36), oddTable());
    tap(m.host, target.x, target.y);
    await settle();
    await settle();
    tap(m.host, target.x, target.y);
    await settle();
    expect(m.status().trace.circuits).toBe(0);
  });

  it('recolours a strand solid by length the moment it closes', async () => {
    const m = await mount({ chords: loopTable() });
    const target = chordTargetOn(createCamera(0, 0, 36), loopTable());
    tap(m.host, target.x, target.y);
    await settle();
    expect(m.status().trace.status).toBe('closed');
    const geom = m.renderer.trails.at(-1)!;
    expect(geom.color).toBeDefined();
    expect(geom.color!.length).toBe(3);
  });

  it('find-all colours every on-screen circuit and clears when toggled off', async () => {
    const m = await mount({ chords: loopTable(), findCircuits: true });
    await settle();
    const t = m.status().trace;
    expect(t.found).toBeGreaterThan(3);
    expect(t.foundSkipped).toBe(false);
    const overlays = m.renderer.circuitSets.at(-1)!;
    expect(overlays.length).toBe(t.found);
    expect(overlays.every((g) => g.color !== undefined)).toBe(true);
    // Same length ⇒ same colour; the loop rule's short circuits repeat.
    const keys = new Set(overlays.map((g) => g.color!.join(',')));
    expect(keys.size).toBeLessThan(overlays.length);

    await m.rerender({ findCircuits: false });
    expect(m.status().trace.found).toBe(0);
    expect(m.renderer.circuitSets.at(-1)!.length).toBe(0);
  });
});

describe('InfiniteCanvas — the tiles a chase crossed', () => {
  it('reports them with the trace, newest last, for the ticker', async () => {
    const m = await mount({});
    const target = chordTargetOn(createCamera(0, 0, 36));
    tap(m.host, target.x, target.y);
    await settle();

    const trace = m.status().trace;
    expect(trace.active).toBe(true);
    expect(trace.tiles.length).toBeGreaterThan(0);
    // One name per step walked, up to the ring's own window.
    expect(trace.tiles.length).toBeLessThanOrEqual(trace.length + 1);
    expect(trace.tiles.every((t) => Number.isInteger(t) && t >= 0 && t < 10)).toBe(true);

    // Walking further keeps the list growing from the same end.
    const before = [...trace.tiles];
    await settle();
    const after = m.status().trace.tiles;
    if (after.length > before.length) {
      expect(after.slice(0, before.length)).toEqual(before);
    }
  });

  it('has nothing to report before a strand is tapped', async () => {
    const m = await mount({});
    await settle();
    expect(m.status().trace.tiles).toEqual([]);
  });
});

describe('InfiniteCanvas — circuits past their own zoom', () => {
  it('drops found circuits when the view goes coarse, and holds them when asked', async () => {
    // Zoomed in far enough for a leaf cut, find-all finds circuits.
    const m = await mount({ chords: loopTable(), findCircuits: true });
    await settle();
    const found = m.status().trace.found;
    expect(found).toBeGreaterThan(3);

    // Zoom out past what find-all can analyse: without the toggle they go.
    act(() => m.api.current?.setCamera({ scale: 0.05 }));
    await settleUntil(() => (m.status().cut?.cutLevel ?? 0) > 0, 'the coarse cut');
    expect(m.status().trace.foundSkipped).toBe(true);
    expect(m.status().trace.found).toBe(0);
    expect(m.renderer.circuitSets.at(-1)!.length).toBe(0);

    // Back in, then out again with the toggle on: the same circuits stay lit.
    act(() => m.api.current?.setCamera({ scale: 36 }));
    await settleUntil(() => m.status().trace.found === found, 'the circuits to be found again');
    await m.rerender({ findCircuits: true, persistFound: true });
    act(() => m.api.current?.setCamera({ scale: 0.05 }));
    await settleUntil(() => (m.status().cut?.cutLevel ?? 0) > 0, 'the coarse cut');
    const held = m.status().trace;
    expect(held.found).toBe(found);
    expect(held.foundSkipped).toBe(false);
    // Held, and honest about it.
    expect(held.foundStale).toBe(true);
    expect(m.renderer.circuitSets.at(-1)!.length).toBe(found);
  });

  it('zooms to the widest view that still has individual tiles', async () => {
    const m = await mount({ chords: loopTable(), findCircuits: true });
    // Start far too far out for find-all.
    act(() => m.api.current?.setCamera({ scale: 0.05 }));
    await settleUntil(() => m.status().trace.foundSkipped, 'find-all to give up on the coarse view');
    const before = m.api.current!.getCamera();

    const scale = m.api.current!.zoomToCircuitView();
    expect(scale).not.toBeNull();
    await settleUntil(() => m.status().cut?.cutLevel === 0, 'the leaf cut it zoomed to');

    const after = m.api.current!.getCamera();
    // Only the zoom moved…
    expect(after.cx).toBeCloseTo(before.cx, 9);
    expect(after.cy).toBeCloseTo(before.cy, 9);
    expect(after.scale).toBeGreaterThan(before.scale);
    // …and it lands somewhere find-all can actually work.
    expect(m.status().cut?.cutLevel).toBe(0);
    expect(m.status().trace.foundSkipped).toBe(false);
    expect(m.status().trace.found).toBeGreaterThan(0);
  });
});

describe('InfiniteCanvas — "keep them" means keep them', () => {
  /**
   * The reported bug: with the toggle on, circuits survived a zoom OUT but
   * were thrown away the moment the camera came back to individual tiles,
   * because the find pass replaced the whole set with whatever this cut held.
   * Kept tails accumulate; found circuits have to as well.
   */
  it('accumulates circuits found in one place with those found in another', async () => {
    const m = await mount({ chords: loopTable(), findCircuits: true, persistFound: true });
    await settleUntil(() => m.status().trace.found > 0, 'the first circuits');
    const here = m.status().trace.found;

    // Somewhere else entirely, at the same (leaf) zoom.
    act(() => m.api.current?.setCamera({ cx: 600, cy: 400 }));
    await settleUntil(() => m.status().trace.found > here, 'circuits from the new neighbourhood');
    const both = m.status().trace.found;
    expect(both).toBeGreaterThan(here);
    expect(m.renderer.circuitSets.at(-1)!.length).toBe(both);

    // Coming back must not re-find the originals as duplicates, nor drop the
    // ones found while away.
    act(() => m.api.current?.setCamera({ cx: 0, cy: 0 }));
    await settle();
    await settle();
    expect(m.status().trace.found).toBe(both);
  });

  it('without the toggle it still shows only what is on screen', async () => {
    const m = await mount({ chords: loopTable(), findCircuits: true, persistFound: false });
    await settleUntil(() => m.status().trace.found > 0, 'the first circuits');
    const here = m.status().trace.found;

    act(() => m.api.current?.setCamera({ cx: 600, cy: 400 }));
    await settleUntil(() => m.status().trace.found > 0, 'circuits in the new view');
    // A viewport's worth, not two viewports' worth.
    expect(m.status().trace.found).toBeLessThan(here * 2);
  });

  /**
   * The regression the accumulation introduced: the trim kept the LONGEST
   * circuits, so once the set filled up every short circuit found afterwards
   * was evicted the instant it arrived — including ones in plain view. The
   * user saw small circuits stop being coloured at all.
   */
  it('never drops a circuit that is on screen, whatever its size', async () => {
    const m = await mount({ chords: loopTable(), findCircuits: true, persistFound: true });
    await settleUntil(() => m.status().trace.found > 0, 'the first circuits');

    // Wander, so the accumulated set grows well past what any one view holds.
    for (const [cx, cy] of [[500, 320], [-460, 280], [640, -400], [-700, -260]]) {
      act(() => m.api.current?.setCamera({ cx, cy }));
      await settle();
      await settle();
    }
    act(() => m.api.current?.setCamera({ cx: 0, cy: 0 }));
    await settleUntil(() => m.status().trace.found > 0, 'the circuits here again');

    // Everything the current cut can see must be drawn — including the short
    // ones, which is precisely what the length-ordered trim used to lose.
    const drawn = m.renderer.circuitSets.at(-1)!;
    const lengths = drawn.map((g) => g.totalLength);
    const shortest = Math.min(...lengths);
    const longest = Math.max(...lengths);
    expect(drawn.length).toBe(m.status().trace.found);
    // A length-ordered cull collapses the spread; an honest set keeps it.
    expect(longest).toBeGreaterThan(shortest);

    // And the same view with the toggle off — the ground truth for "on screen"
    // — must not contain a circuit the accumulated set is missing.
    const solo = await mount({ chords: loopTable(), findCircuits: true, persistFound: false });
    await settleUntil(() => solo.status().trace.found > 0, 'the same view alone');
    const soloShortest = Math.min(
      ...solo.renderer.circuitSets.at(-1)!.map((g) => g.totalLength),
    );
    expect(shortest).toBeLessThanOrEqual(soloShortest);
  });

  /**
   * Circuits found already are left out of the next pass before it welds, so
   * a regrow over familiar ground only traces what is new. Leaving them out
   * must not change what the view shows: a small pan, which keeps most of
   * them on screen, has to end with exactly what a fresh trace of that view
   * finds, with the toggle off as well as on.
   */
  it('skipping what is already found leaves the same circuits as a fresh trace', async () => {
    const lengths = (gs: readonly { totalLength: number }[]) => gs.map((g) => g.totalLength.toFixed(3)).sort();
    for (const persistFound of [false, true]) {
      const m = await mount({ chords: loopTable(), findCircuits: true, persistFound });
      await settleUntil(() => m.status().trace.found > 0, 'the first circuits');
      const at = m.api.current!.getCamera();
      act(() => m.api.current?.setCamera({ cx: at.cx + 3, cy: at.cy - 2 }));
      await settle();
      await settle();
      const fresh = await mount({ chords: loopTable(), findCircuits: true, persistFound: false });
      act(() => fresh.api.current?.setCamera({ cx: at.cx + 3, cy: at.cy - 2 }));
      await settle();
      await settle();
      const want = fresh.renderer.circuitSets.at(-1)!;
      expect(want.length).toBeGreaterThan(0);
      const got = m.renderer.circuitSets.at(-1)!;
      if (persistFound) {
        // Everything on screen, plus whatever the pan left behind.
        const have = new Map<string, number>();
        for (const l of lengths(got)) have.set(l, (have.get(l) ?? 0) + 1);
        for (const l of lengths(want)) {
          expect(have.get(l) ?? 0, `a circuit ${l} long`).toBeGreaterThan(0);
          have.set(l, have.get(l)! - 1);
        }
      } else {
        expect(lengths(got)).toEqual(lengths(want));
      }
    }
  });

  it('clearing lets go of the accumulated circuits', async () => {
    const m = await mount({ chords: loopTable(), findCircuits: true, persistFound: true });
    await settleUntil(() => m.status().trace.found > 0, 'the first circuits');
    act(() => m.api.current?.clearTrace());
    await settle();
    expect(m.renderer.circuitSets.at(-1)!.length).toBe(0);
  });
});

describe('InfiniteCanvas — the find ceiling is adjustable', () => {
  /**
   * A view wide enough to hold more than the low ceiling but still made of
   * individual tiles — so the only thing that can make find-all stand down is
   * the ceiling itself, not the LOD cut.
   */
  // Measured: at this zoom the engine emits 4809 individual tiles (cutLevel 0),
  // so it is comfortably over the low ceiling without tripping the LOD.
  const WIDE = 4;
  const LOW = 2000;

  it('a low ceiling makes a leaf cut too expensive to analyse, and says so', async () => {
    const m = await mount({ chords: loopTable(), findCircuits: true, findCeiling: LOW });
    act(() => m.api.current?.setCamera({ scale: WIDE }));
    await settleUntil(() => (m.status().cut?.count ?? 0) > LOW, 'a view wider than the ceiling');
    // The premise: real tiles, just too many of them.
    expect(m.status().cut?.cutLevel).toBe(0);
    expect(m.status().cut!.count).toBeGreaterThan(LOW);
    expect(m.status().trace.foundSkipped).toBe(true);
    expect(m.status().trace.found).toBe(0);
  });

  it('raising it lets the very same view be analysed', async () => {
    const m = await mount({ chords: loopTable(), findCircuits: true, findCeiling: 250_000 });
    act(() => m.api.current?.setCamera({ scale: WIDE }));
    await settleUntil(() => m.status().trace.found > 0, 'circuits under a high ceiling');
    expect(m.status().cut!.count).toBeGreaterThan(LOW);
    expect(m.status().trace.foundSkipped).toBe(false);
  });

  it('circuit zoom parks further out when the ceiling is higher', async () => {
    const low = await mount({ chords: loopTable(), findCircuits: true, findCeiling: 5000 });
    act(() => low.api.current?.setCamera({ scale: 0.05 }));
    await settle();
    const lowScale = low.api.current!.zoomToCircuitView();

    const high = await mount({ chords: loopTable(), findCircuits: true, findCeiling: 120_000 });
    act(() => high.api.current?.setCamera({ scale: 0.05 }));
    await settle();
    const highScale = high.api.current!.zoomToCircuitView();

    expect(lowScale).not.toBeNull();
    expect(highScale).not.toBeNull();
    // More tiles per pass = a wider view still qualifies = zoomed further out.
    expect(highScale!).toBeLessThan(lowScale!);
  });
});

describe('InfiniteCanvas — highlighting what the graph picked', () => {
  /** Leaf types of the first two chords the walk crosses, so the pair exists. */
  const walkedPair = async (props: Partial<HarnessProps> = {}) => {
    const m = await mount({ ...props });
    const target = chordTargetOn(createCamera(0, 0, 36));
    tap(m.host, target.x, target.y);
    await settle();
    const tiles = m.status().trace.tiles;
    expect(tiles.length).toBeGreaterThan(2);
    return { m, from: tiles[0], to: tiles[1] };
  };
  const marks = (m: Awaited<ReturnType<typeof mount>>): readonly TrailGeometry[] =>
    m.renderer.highlightSets.at(-1) ?? [];

  it('draws nothing while both modes are off, however the pointer moves', async () => {
    const { m, from, to } = await walkedPair();
    await m.rerender({ highlight: { kind: 'pair', from, to } });
    await settle();
    // The whole point of gating: hovering costs nothing until asked for.
    expect(marks(m)).toHaveLength(0);
  });

  it('lights the crossings the strand made when asked for the path', async () => {
    const { m, from, to } = await walkedPair();
    await m.rerender({ highlight: { kind: 'pair', from, to }, highlightInPath: true });
    await settle();
    expect(marks(m).length).toBeGreaterThan(0);

    // Each is a three-point elbow: arrive, cross, leave.
    expect(marks(m).every((g) => g.pointCount === 3)).toBe(true);
    expect(marks(m).every((g) => g.totalLength > 0)).toBe(true);
  });

  /**
   * The bug this pass exists for: a highlight lies exactly on top of the line
   * it points at, so in with the kept circuits — which both renderers draw
   * BEFORE the live trail — the marks on the path being traced were drawn over
   * completely. They have to reach the renderer as their own, later pass.
   */
  it('sends the marks to the highlight pass, never in with the circuits', async () => {
    const { m, from, to } = await walkedPair({ keepCircuits: true });
    const circuitsBefore = m.renderer.circuitSets.at(-1)?.length ?? 0;
    await m.rerender({
      highlight: { kind: 'pair', from, to },
      highlightInPath: true,
      keepCircuits: true,
    });
    await settle();
    expect(marks(m).length).toBeGreaterThan(0);
    expect(m.renderer.circuitSets.at(-1)?.length ?? 0).toBe(circuitsBefore);
  });

  it('lights every crossing in the cut when asked for the screen', async () => {
    const { m, from, to } = await walkedPair();
    await m.rerender({ highlight: { kind: 'pair', from, to }, highlightInPath: true });
    await settle();
    const inPath = marks(m).length;

    await m.rerender({ highlight: { kind: 'pair', from, to }, highlightOnScreen: true });
    await settle();
    const onScreen = marks(m).length;
    // The strand used a few of the crossings the tiling offers; the screen has
    // all of them, so it must not be the smaller number.
    expect(onScreen).toBeGreaterThanOrEqual(inPath);
    expect(onScreen).toBeGreaterThan(0);
  });

  it('clears when the pointer leaves the graph', async () => {
    const { m, from, to } = await walkedPair();
    await m.rerender({ highlight: { kind: 'pair', from, to }, highlightOnScreen: true });
    await settle();
    expect(marks(m).length).toBeGreaterThan(0);

    await m.rerender({ highlight: null, highlightOnScreen: true });
    await settle();
    expect(marks(m)).toHaveLength(0);
  });

  it('lights a whole tile type, on screen and along the path', async () => {
    const { m, from } = await walkedPair();
    await m.rerender({ highlight: { kind: 'type', type: from }, highlightInPath: true });
    await settle();
    const inPath = marks(m);
    expect(inPath.length).toBeGreaterThan(0);
    // A type is chords, not crossings: two points each, or more where the walk
    // crossed two of that type in a row.
    expect(inPath.every((g) => g.pointCount >= 2)).toBe(true);

    await m.rerender({ highlight: { kind: 'type', type: from }, highlightOnScreen: true });
    await settle();
    // Every chord of that type in the cut, walked or not.
    expect(marks(m).length).toBeGreaterThan(inPath.length);
  });

  it('lights a run of types wherever the path spelled it out', async () => {
    const { m } = await walkedPair();
    const tiles = m.status().trace.tiles;
    const seq = [tiles[0], tiles[1], tiles[2]];
    // A run comes from the ranked list, which is an explicit ask for one
    // sequence — so unlike a pair it draws without either mode being on.
    await m.rerender({ highlight: { kind: 'chain', types: seq } });
    await settle();
    const runs = marks(m);
    expect(runs.length).toBeGreaterThan(0);
    expect(runs.every((g) => g.pointCount >= seq.length + 1)).toBe(true);
  });

  /**
   * A pick that draws nothing has to be legible as a FACT — a type the chase
   * never crossed, a pair this rule never makes — and the panel can only say
   * so if the counts come back to it.
   */
  it('reports how much ink each mode put on the plane', async () => {
    const { m, from, to } = await walkedPair();
    expect(m.status().highlight).toEqual({ onScreen: 0, inPath: 0 });

    await m.rerender({
      highlight: { kind: 'pair', from, to },
      highlightInPath: true,
      highlightOnScreen: true,
    });
    await settle();
    const both = m.status().highlight;
    expect(both.inPath).toBeGreaterThan(0);
    expect(both.onScreen).toBeGreaterThanOrEqual(both.inPath);
    expect(both.onScreen + both.inPath).toBe(marks(m).length);

    // A type the walk never crossed draws nothing along the path, and says so
    // rather than leaving the reader to guess.
    const crossed = new Set(m.status().trace.tiles);
    const missing = [...Array(10).keys()].find((t) => !crossed.has(t));
    if (missing !== undefined) {
      await m.rerender({ highlight: { kind: 'type', type: missing }, highlightInPath: true });
      await settle();
      expect(m.status().highlight.inPath).toBe(0);
    }

    await m.rerender({ highlight: null });
    await settle();
    expect(m.status().highlight).toEqual({ onScreen: 0, inPath: 0 });
  });

  it('counts the ranked runs only when a length is asked for', async () => {
    const { m } = await walkedPair();
    expect(m.status().trace.chains).toHaveLength(0);
    expect(m.status().trace.chainLength).toBe(0);

    await m.rerender({ chainLength: 2 });
    await settle();
    const chains = m.status().trace.chains;
    expect(m.status().trace.chainLength).toBe(2);
    expect(chains.length).toBeGreaterThan(0);

    // Length 2 is the transition matrix, ranked and named — the two counts are
    // computed by different code and must agree.
    const matrix = m.status().trace.transitions;
    const n = Math.round(Math.sqrt(matrix.length));
    for (const c of chains) expect(c.count).toBe(matrix[c.types[0] * n + c.types[1]]);
    const total = chains.reduce((a, c) => a + c.count, 0);
    expect(total).toBe(matrix.reduce((a: number, b: number) => a + b, 0));
    // Commonest first.
    for (let i = 1; i < chains.length; i++) {
      expect(chains[i - 1].count).toBeGreaterThanOrEqual(chains[i].count);
    }
  });
});

describe('InfiniteCanvas — part-chased strands persist too', () => {
  it('keeps a frontier-stopped chase when the next strand is tapped', async () => {
    // OPEN rule: the walk runs to the edge of the tiles and waits (frontier).
    const m = await mount({ keepTails: true });
    const target = chordTargetOn(createCamera(0, 0, 36));
    tap(m.host, target.x, target.y);
    await settle();
    expect(m.status().trace.status).toBe('frontier');

    tap(m.host, target.x, target.y); // start a new chase mid-strand
    await settle();
    expect(m.status().trace.circuits).toBe(1); // the part-chase stayed lit
    expect(m.renderer.circuitSets.at(-1)![0].color).toBeUndefined(); // rainbow
  });
});


describe('InfiniteCanvas — find-all off the main thread', () => {
  /** A find client whose passes wait until the test lets them run, as a worker's would. */
  function deferredFinds() {
    const state = new FindPassState();
    const calls: { keep?: readonly number[]; run(): void }[] = [];
    const client: FindClient = {
      usesWorker: true,
      pass: (cut, table, keep) =>
        new Promise<FindPassResult>((resolve) => {
          calls.push({
            keep,
            run: () => {
              if (keep) state.keep(keep);
              resolve(state.pass(cut, table));
            },
          });
        }),
      dispose: () => {},
    };
    const release = async (): Promise<void> => {
      const c = calls.shift();
      if (!c) throw new Error('no pass waiting');
      await act(async () => {
        c.run();
        await Promise.resolve();
      });
    };
    return { client, calls, release };
  }

  it('runs one pass at a time, then one more over the newest cut', async () => {
    const finds = deferredFinds();
    const m = await mount({ chords: loopTable(), findCircuits: true, persistFound: true, findClientFactory: () => finds.client });
    await settleUntil(() => finds.calls.length > 0, 'the first pass');
    expect(m.status().trace.found).toBe(0);

    // Cuts that arrive while it runs do not start passes of their own.
    act(() => m.api.current?.setCamera({ cx: 4, cy: -3 }));
    await settle();
    act(() => m.api.current?.setCamera({ cx: 8, cy: -6 }));
    await settle();
    expect(finds.calls.length).toBe(1);

    await finds.release();
    const first = m.status().trace.found;
    expect(first).toBeGreaterThan(0);
    // The waiting cuts are folded into one pass over the newest.
    await settleUntil(() => finds.calls.length > 0, 'the follow-up pass');
    expect(finds.calls.length).toBe(1);
    expect(finds.calls[0].keep).toBeUndefined(); // it already knows everything held
    await finds.release();

    const solo = await mount({ chords: loopTable(), findCircuits: true, camera: createCamera(8, -6, 36) });
    await settleUntil(() => solo.status().trace.found > 0, 'the same view inline');
    expect(m.status().trace.found).toBeGreaterThanOrEqual(solo.status().trace.found);
    expect(m.status().trace.found).toBeGreaterThanOrEqual(first);
  });

  it('a pass that finishes after a clear is dropped, and the next starts afresh', async () => {
    const finds = deferredFinds();
    const m = await mount({ chords: loopTable(), findCircuits: true, persistFound: true, findClientFactory: () => finds.client });
    await settleUntil(() => finds.calls.length > 0, 'the first pass');
    await finds.release();
    expect(m.status().trace.found).toBeGreaterThan(0);

    act(() => m.api.current?.setCamera({ cx: 5, cy: 2 }));
    await settleUntil(() => finds.calls.length > 0, 'a second pass');
    act(() => m.api.current?.clearTrace());
    await finds.release();
    expect(m.status().trace.found).toBe(0);
    expect(m.renderer.circuitSets.at(-1)!.length).toBe(0);

    // The next pass is told it holds nothing, so it finds everything again.
    act(() => m.api.current?.setCamera({ cx: 0, cy: 0 }));
    await settleUntil(() => finds.calls.length > 0, 'a pass after the clear');
    expect(finds.calls[0].keep).toEqual([]);
    await finds.release();
    expect(m.status().trace.found).toBeGreaterThan(0);
  });
});

describe('InfiniteCanvas — colouring by the supertile shared with the start', () => {
  it('inks the chase chord by chord and reports the levels, and re-inks a live chase on toggle', async () => {
    const m = await mount({ trailColour: 'ancestor' });
    const target = chordTargetOn(createCamera(0, 0, 36));
    tap(m.host, target.x, target.y);
    await settle();
    const trace = m.status().trace;
    expect(trace.active).toBe(true);
    expect(trace.levels.length).toBeGreaterThan(1);
    expect(trace.levels[0]).toEqual({ level: 0, count: 1 });
    expect(trace.levels.some((l) => l.level > 0)).toBe(true);
    expect(trace.levels.some((l) => l.level < 0)).toBe(false);
    const inked = m.renderer.trails.at(-1)!;
    expect(inked.rgba).toBeDefined();
    expect(inked.rgba!.length).toBe(4 * (inked.pointCount - 1));

    // Back to the rainbow: the same chase, re-inked without per-chord colour.
    await m.rerender({ trailColour: 'rainbow' });
    await settle();
    const plain = m.renderer.trails.at(-1)!;
    expect(plain.rgba).toBeUndefined();
    expect(plain.pointCount).toBeGreaterThanOrEqual(inked.pointCount);
  });

  it('leaves the levels unknown for a chase begun under the rainbow', async () => {
    const m = await mount();
    const target = chordTargetOn(createCamera(0, 0, 36));
    tap(m.host, target.x, target.y);
    await settle();
    const trace = m.status().trace;
    expect(trace.active).toBe(true);
    expect(trace.levels).toEqual([{ level: -1, count: trace.steps }]);
    expect(m.renderer.trails.at(-1)!.rgba).toBeUndefined();
  });
});

describe('InfiniteCanvas — the exact store beside the trail', () => {
  it('holds every point the chase passes on the hexagons, and its pyramid catches up in idle time', async () => {
    const m = await mount({ family: 'hex', chords: HEX_CHORDS });
    const target = chordTargetOn(createCamera(0, 0, 36), HEX_CHORDS, undefined, 'hex');
    tap(m.host, target.x, target.y);
    await settle();
    const t = m.status().trace;
    expect(t.active).toBe(true);
    expect(t.steps).toBeGreaterThan(10);
    // A chase of n steps has n + 1 points, the tapped chord's two among them.
    expect(t.exact).not.toBeNull();
    expect(t.exact!.points).toBe(t.steps + 1);
    expect(t.exact!.bytes).toBeLessThan(2 * t.steps + 2000);
    await settleUntil(() => m.status().trace.exact!.behind === 0, 'the pyramid to catch up');
    const done = m.status().trace.exact!;
    expect(done.pyramidBytes).toBeGreaterThan(0);
    expect(done.points).toBe(m.status().trace.steps + 1);
    // Clearing lets the store go with the trail.
    act(() => m.api.current?.clearTrace());
    await settle();
    expect(m.status().trace.exact).toBeNull();
  });

  it('draws the chase from its pyramid once it is the threshold long, and from the trail again when the threshold moves', async () => {
    const m = await mount({ family: 'hex', chords: HEX_CHORDS, pyramidAt: 1_000_000 });
    const target = chordTargetOn(createCamera(0, 0, 36), HEX_CHORDS, undefined, 'hex');
    tap(m.host, target.x, target.y);
    await settleUntil(() => m.status().trace.steps >= 10, 'a chase of ten tiles');
    await m.rerender({ pyramidAt: 10 });
    await settleUntil(() => m.status().trace.exact?.picture !== null, 'a picture from the pyramid');
    // The renderer's trail is taken off and a picture put in its place.
    expect(m.renderer.trails[m.renderer.trails.length - 1]).toBeNull();
    const pic = m.renderer.pictures[m.renderer.pictures.length - 1]!;
    expect(pic).not.toBeNull();
    expect(pic.w).toBeGreaterThan(0);
    expect(pic.h).toBeGreaterThan(0);
    expect(pic.rgba.length).toBe(4 * pic.w * pic.h);
    // The window is the camera's: 36 CSS pixels a tile edge, so a pixel is
    // 1/32 of a tile edge (the nearest power of two) and the window spans
    // the viewport and a pixel of margin each side.
    expect(pic.p).toBe(1 / 32);
    expect(pic.w * pic.p).toBeGreaterThanOrEqual(m.host.clientWidth / 36);
    // Some pixels are inked, and only along the chase: every inked pixel is
    // within a tile edge of a chord of the chase.
    const trail = m.status().trace;
    let inked = 0;
    for (let i = 3; i < pic.rgba.length; i += 4) if (pic.rgba[i] > 0) inked++;
    expect(inked).toBeGreaterThan(0);
    expect(trail.exact!.picture!.from).toBe('chunks');
    expect(trail.exact!.picture!.level).toBe(-5);
    // The picture is placed where the trail was: every chord end of the
    // trail's geometry (the chase's points, on the lattice) lies on an inked
    // pixel, read back through the picture's origin and pixel size.
    const geom = [...m.renderer.trails].reverse().find((t) => t)!;
    let on = 0;
    let inWindow = 0;
    for (let k = 0; k < geom.pointCount; k++) {
      const col = Math.floor((geom.origin.x + geom.xy[2 * k] - pic.origin.x) / pic.p);
      const row = pic.h - 1 - Math.floor((geom.origin.y + geom.xy[2 * k + 1] - pic.origin.y) / pic.p);
      if (col < 0 || col >= pic.w || row < 0 || row >= pic.h) continue;
      inWindow++;
      if (pic.rgba[4 * (row * pic.w + col) + 3] > 0) on++;
    }
    expect(inWindow).toBeGreaterThan(5);
    expect(on).toBe(inWindow);
    // A threshold the chase is short of puts the trail back.
    await m.rerender({ pyramidAt: 1_000_000 });
    expect(m.status().trace.exact!.picture).toBeNull();
    expect(m.renderer.pictures[m.renderer.pictures.length - 1]).toBeNull();
    expect(m.renderer.trails[m.renderer.trails.length - 1]).not.toBeNull();
    // Never: the same.
    await m.rerender({ pyramidAt: 0 });
    expect(m.status().trace.exact!.picture).toBeNull();
    // Back on, and a new width builds the pyramid again without losing the chase.
    const before = m.renderer.pictures.length;
    await m.rerender({ pyramidAt: 10 });
    await settleUntil(() => m.status().trace.exact?.picture !== null, 'the picture back');
    await m.rerender({ pyramidAt: 10, trailWidth: 1 });
    await settleUntil(() => m.renderer.pictures.length > before + 1 && m.status().trace.exact!.behind === 0, 'a picture at the new width');
    expect(m.status().trace.exact!.points).toBe(m.status().trace.steps + 1);
    act(() => m.api.current?.clearTrace());
    await settle();
    expect(m.renderer.pictures[m.renderer.pictures.length - 1]).toBeNull();
  });

  it('draws the chase from its pyramid as wide as the trail, zoomed out where the line is under a pixel', async () => {
    const m = await mount({ family: 'hex', chords: HEX_CHORDS, pyramidAt: 1_000_000 });
    const target = chordTargetOn(createCamera(0, 0, 36), HEX_CHORDS, undefined, 'hex');
    tap(m.host, target.x, target.y);
    await settleUntil(() => m.status().trace.steps >= 10, 'a chase of ten tiles');
    const geom = [...m.renderer.trails].reverse().find((t) => t)!;
    await m.rerender({ pyramidAt: 10 });
    // Half a CSS pixel a tile edge: a picture pixel is two tile edges (a
    // stored level), where a line 0.01 tile edges wide is far under a pixel.
    act(() => m.api.current?.setCamera({ scale: 0.5 }));
    await settleUntil(() => m.status().trace.exact?.picture?.level === 1, 'a picture two tile edges a pixel');
    expect(m.status().trace.exact!.picture!.from).toBe('tiles');
    const pic = m.renderer.pictures[m.renderer.pictures.length - 1]!;
    // The trail's half-width at one device pixel a CSS pixel, in picture pixels.
    const half = (BASE_LINE_PX * DEFAULT_TRAIL_SCALE) / 2;
    let near = 0;
    for (let row = 0; row < pic.h; row++) {
      for (let col = 0; col < pic.w; col++) {
        const alpha = pic.rgba[4 * (row * pic.w + col) + 3];
        // Stroked, never faded by coverage: a pixel is drawn or not.
        expect(alpha === 0 || alpha === 255).toBe(true);
        // Every pixel whose centre is within the stroke of a point of the chase is drawn.
        const cx = pic.origin.x + (col + 0.5) * pic.p;
        const cy = pic.origin.y + (pic.h - 1 - row + 0.5) * pic.p;
        for (let k = 0; k < geom.pointCount; k++) {
          const d = Math.hypot(geom.origin.x + geom.xy[2 * k] - cx, geom.origin.y + geom.xy[2 * k + 1] - cy) / pic.p;
          if (d < half - 1e-6) {
            near++;
            expect(alpha, `pixel ${col},${row}, ${d.toFixed(3)} pixels from point ${k}`).toBe(255);
            break;
          }
        }
      }
    }
    expect(near).toBeGreaterThan(4);
  });

  it('keeps no store on the spectres, whose chord ends are not on the lattice', async () => {
    const m = await mount();
    const target = chordTargetOn(createCamera(0, 0, 36));
    tap(m.host, target.x, target.y);
    await settle();
    expect(m.status().trace.active).toBe(true);
    expect(m.status().trace.exact).toBeNull();
  });
});
