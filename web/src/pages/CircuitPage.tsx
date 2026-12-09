/**
 * Circuit: one circuit of the depoked build, too long to draw whole, drawn
 * as its lines one level below the level it closes at, on the supertiles
 * they pass through, and taken apart one level at a time
 * (`lib/hierarchy/expandCircuit.ts`, in `circuit/circuit.worker.ts`).
 * Expand takes every line down a level; zooming in takes down the lines in
 * view whose supertiles are drawn large, so detail follows the view. Each
 * step morphs every line taken down into the lines it is made of. Each step
 * has a thumbnail of its shape, its distance to the two steps before
 * (`shapeCompare.ts`) and, when every line is at one level, the
 * strong-harmonic test on the lines it uses.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { readCircuit } from './circuit/circuitUrl';
import type { FromCircuitWorker, StepView, ToCircuitWorker, ViewBox } from './circuit/circuit.worker';
import '../styles/climb.css';
import '../styles/circuit.css';

const BUDGET = 200_000;
const MORPH_MS = 700;
/** After the view stops moving this long, the lines in it are taken down. */
const SETTLE_MS = 250;
const levelName = (l: number): string => (l < 0 ? 'tiles' : `L${l}`);
const levelsName = (s: StepView): string => (s.low === s.high ? levelName(s.low) : `${levelName(s.high)} to ${levelName(s.low)}`);
const num = (n: number): string => n.toLocaleString('en-US');

interface Camera { s: number; ox: number; oy: number }

/** Over the steps with every line at one level, top down: the lowest level down to which the test passes at each; null if it fails at the first. */
export function harmonicFrom(steps: readonly { low: number; strong: boolean | null }[]): number | null {
  let from: number | null = null;
  for (const d of steps) {
    if (d.strong === null) continue;
    if (!d.strong) break;
    from = d.low;
  }
  return from;
}

/** For tests by level from 0: the lowest level from which every level above passes. */
export function fullFrom(levels: readonly boolean[]): number | null {
  let from: number | null = null;
  for (let k = levels.length - 1; k >= 0 && levels[k]; k--) from = k;
  return from;
}

const cssVar = (el: Element, name: string, fallback: string): string => getComputedStyle(el).getPropertyValue(name).trim() || fallback;

function Thumb({ shape }: { shape: Float32Array }): JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1, size = 84;
    c.width = size * dpr; c.height = size * dpr;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    let r = 0;
    for (let i = 0; i < shape.length; i++) r = Math.max(r, Math.abs(shape[i]));
    const k = (size / 2 - 4) / (r || 1);
    ctx.beginPath();
    for (let i = 0; i < shape.length; i += 2) (i === 0 ? ctx.moveTo : ctx.lineTo).call(ctx, size / 2 + shape[i] * k, size / 2 + shape[i + 1] * k);
    ctx.closePath();
    ctx.strokeStyle = cssVar(c, '--accent', '#2f7d6d');
    ctx.lineWidth = 1;
    ctx.stroke();
  }, [shape]);
  return <canvas ref={ref} className="cv-thumb__shape" style={{ width: 84, height: 84 }} />;
}

export default function CircuitPage(props: { embed?: boolean }): JSX.Element {
  const ref = useMemo(() => readCircuit(window.location.search), []);
  const [steps, setSteps] = useState<StepView[]>([]);
  const [tiles, setTiles] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState<{ id: number; walked: number } | null>(null);
  const [auto, setAuto] = useState(false);
  const [status, setStatus] = useState<string>('');
  const [budget, setBudget] = useState(BUDGET);
  const [hexagons, setHexagons] = useState(true);
  const [full, setFull] = useState<readonly boolean[] | null | 'pending' | 'failed'>(null);
  const [error, setError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const cam = useRef<Camera>({ s: 1, ox: 0, oy: 0 });
  const morph = useRef<{ start: number; step: StepView } | null>(null);
  /** State the worker's replies and the drawing read without waiting for a render. */
  const live = useRef({ steps: [] as StepView[], auto: false, busy: false, undoAfter: false, budget: BUDGET, hexagons: true, id: 0, zoom: false });
  live.current.steps = steps; live.current.auto = auto; live.current.budget = budget; live.current.hexagons = hexagons;
  const drawRef = useRef<() => void>(() => {});
  const settleTimer = useRef(0);

  const send = (m: ToCircuitWorker): void => workerRef.current?.postMessage(m);

  const fit = useCallback(() => {
    const c = canvasRef.current;
    if (!c) return;
    const w = c.clientWidth, h = c.clientHeight, L = live.current, last = L.steps[L.steps.length - 1];
    // the last step's lines, control points included: pokes put back reach past the first step's
    let lx = -1, ly = -1, hx = 1, hy = 1;
    if (last) {
      lx = ly = Infinity; hx = hy = -Infinity;
      for (let i = 0; i < last.curves.length; i += 2) { lx = Math.min(lx, last.curves[i]); hx = Math.max(hx, last.curves[i]); ly = Math.min(ly, last.curves[i + 1]); hy = Math.max(hy, last.curves[i + 1]); }
    }
    const s = 0.92 * Math.min(w / (hx - lx || 1), h / (hy - ly || 1));
    cam.current = { s, ox: w / 2 - s * (lx + hx) / 2, oy: h / 2 - s * (ly + hy) / 2 };
    drawRef.current();
  }, []);

  const viewBox = (): ViewBox | undefined => {
    const c = canvasRef.current;
    if (!c) return undefined;
    const { s, ox, oy } = cam.current;
    return { x0: -ox / s, y0: -oy / s, x1: (c.clientWidth - ox) / s, y1: (c.clientHeight - oy) / s, scale: s };
  };

  /** Take lines down a level: all of them, or with `zoom` those in view drawn large. */
  const expand = useCallback((zoom = false) => {
    const L = live.current;
    const last = L.steps[L.steps.length - 1];
    if (L.busy || !last || last.high < 0) return;
    L.busy = true;
    L.zoom = zoom;
    L.id++;
    setBusy({ id: L.id, walked: 0 });
    send({ type: 'expand', id: L.id, budget: L.budget, ...(zoom ? { view: viewBox() } : {}) });
  }, []);

  /** After a step's morph: in Auto the next step unless the tiles are reached or the lines are under a pixel; after a zoom, the next zoom step. */
  const onward = useCallback(() => {
    const L = live.current;
    if (L.busy || morph.current) return;
    const last = L.steps[L.steps.length - 1];
    if (!last) return;
    if (L.auto) {
      if (last.high < 0) { setAuto(false); setStatus('Reached the tiles.'); return; }
      if (last.side * cam.current.s < 1) { setAuto(false); setStatus('Stopped: lines are under 1 px on screen.'); return; }
      expand();
    } else if (L.zoom) expand(true);
  }, [expand]);

  const undo = useCallback(() => {
    const L = live.current;
    setAuto(false);
    L.zoom = false;
    if (L.busy) { L.undoAfter = true; send({ type: 'cancel' }); return; }
    if (L.steps.length <= 1) return;
    morph.current = null;
    send({ type: 'undo' });
    setSteps(L.steps.slice(0, -1));
    setFull(null);
    setStatus('');
  }, []);

  useEffect(() => {
    if (!ref) return;
    const w = new Worker(new URL('./circuit/circuit.worker.ts', import.meta.url), { type: 'module' });
    workerRef.current = w;
    w.onmessage = (e: MessageEvent<FromCircuitWorker>) => {
      const m = e.data, L = live.current;
      if (m.type === 'opened') {
        setTiles(m.tiles);
        setSteps([m.first]);
        requestAnimationFrame(fit);
      } else if (m.type === 'progress') {
        setBusy({ id: m.id, walked: m.walked });
      } else if (m.type === 'step') {
        L.busy = false;
        setBusy(null);
        setStatus('');
        morph.current = { start: -1, step: m.step };
        setSteps((d) => [...d, m.step]);
        if (m.step.high < 0) setFull('pending');
      } else if (m.type === 'none') {
        L.busy = false;
        L.zoom = false;
        setBusy(null);
      } else if (m.type === 'stopped') {
        L.busy = false;
        L.zoom = false;
        setBusy(null);
        setAuto(false);
        setStatus(m.reason === 'budget' ? `Stopped: that would draw more than ${num(L.budget)} segments.` : 'Cancelled.');
        if (L.undoAfter) { L.undoAfter = false; undo(); }
      } else if (m.type === 'full') {
        setFull(m.levels ?? 'failed');
      } else if (m.type === 'error') {
        L.busy = false;
        setBusy(null);
        setAuto(false);
        setError(m.error);
      }
    };
    w.postMessage({ type: 'open', ref } satisfies ToCircuitWorker);
    return () => w.terminate();
  }, [ref, fit, undo]);

  // drawing: the last step, or the morph into it
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    let frame = 0;
    const draw = (): void => {
      const L = live.current, last = L.steps[L.steps.length - 1];
      const dpr = window.devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
      const ctx = c.getContext('2d')!;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = cssVar(c, '--panel', '#fff');
      ctx.fillRect(0, 0, c.width, c.height);
      if (!last) return;
      const { s, ox, oy } = cam.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      let t = 1;
      const m = morph.current;
      if (m && m.step === last && last.from) {
        const now = performance.now();
        if (m.start < 0) m.start = now;
        const u = Math.min(1, (now - m.start) / MORPH_MS);
        t = u * u * (3 - 2 * u);
        if (u >= 1) morph.current = null;
      } else morph.current = null;
      const X = (x: number): number => x * s + ox, Y = (y: number): number => y * s + oy;
      // the supertiles the lines pass through, each while it is big enough to see
      const hx = last.hexagons;
      if (L.hexagons) {
        ctx.beginPath();
        for (let k = 0; k < hx.length; k += 12) {
          if (Math.hypot(hx[k + 2] - hx[k], hx[k + 3] - hx[k + 1]) * s < 4) continue;
          ctx.moveTo(X(hx[k]), Y(hx[k + 1]));
          for (let i = 2; i < 12; i += 2) ctx.lineTo(X(hx[k + i]), Y(hx[k + i + 1]));
          ctx.closePath();
        }
        ctx.globalAlpha = 0.6;
        ctx.strokeStyle = cssVar(c, '--line', '#ccc');
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      const to = last.curves, from = t < 1 ? last.from : null;
      const v = (i: number): number => (from ? from[i] + (to[i] - from[i]) * t : to[i]);
      ctx.beginPath();
      for (let k = 0; k < to.length; k += 8) {
        if (k === 0) ctx.moveTo(X(v(0)), Y(v(1)));
        ctx.bezierCurveTo(X(v(k + 2)), Y(v(k + 3)), X(v(k + 4)), Y(v(k + 5)), X(v(k + 6)), Y(v(k + 7)));
      }
      ctx.closePath();
      ctx.strokeStyle = cssVar(c, '--accent', '#2f7d6d');
      ctx.lineWidth = 1.5;
      ctx.lineJoin = 'round';
      ctx.stroke();
      if (morph.current) frame = requestAnimationFrame(draw);
      else if (m) onward();
    };
    drawRef.current = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(draw); };
    drawRef.current();
    const ro = new ResizeObserver(() => drawRef.current());
    ro.observe(c);
    return () => { cancelAnimationFrame(frame); ro.disconnect(); };
  }, [steps, hexagons, onward]);

  useEffect(() => { if (auto) onward(); }, [auto, onward]);

  // pan and zoom: drag, wheel, two-finger pinch; double click fits. A zoom in, once the view rests, takes down the lines in view.
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const pts = new Map<number, { x: number; y: number }>();
    const local = (e: PointerEvent | WheelEvent): { x: number; y: number } => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const settle = (): void => {
      window.clearTimeout(settleTimer.current);
      settleTimer.current = window.setTimeout(() => { if (!live.current.auto && !morph.current) expand(true); }, SETTLE_MS);
    };
    const zoomAt = (p: { x: number; y: number }, k: number): void => {
      const z = cam.current;
      cam.current = { s: z.s * k, ox: p.x - (p.x - z.ox) * k, oy: p.y - (p.y - z.oy) * k };
      if (k > 1) settle();
    };
    const down = (e: PointerEvent): void => { c.setPointerCapture(e.pointerId); pts.set(e.pointerId, local(e)); };
    const move = (e: PointerEvent): void => {
      const was = pts.get(e.pointerId);
      if (!was) return;
      const now = local(e);
      if (pts.size === 1) cam.current = { ...cam.current, ox: cam.current.ox + now.x - was.x, oy: cam.current.oy + now.y - was.y };
      else if (pts.size === 2) {
        const other = [...pts.entries()].find(([id]) => id !== e.pointerId)![1];
        const d0 = Math.hypot(was.x - other.x, was.y - other.y), d1 = Math.hypot(now.x - other.x, now.y - other.y);
        if (d0 > 0) zoomAt({ x: (now.x + other.x) / 2, y: (now.y + other.y) / 2 }, d1 / d0);
      }
      pts.set(e.pointerId, now);
      drawRef.current();
    };
    const up = (e: PointerEvent): void => { if (pts.delete(e.pointerId) && pts.size === 0) settle(); };
    const wheel = (e: WheelEvent): void => { e.preventDefault(); zoomAt(local(e), Math.exp(-e.deltaY * 0.0015)); drawRef.current(); };
    c.addEventListener('pointerdown', down);
    c.addEventListener('pointermove', move);
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', wheel, { passive: false });
    c.addEventListener('dblclick', fit);
    return () => {
      c.removeEventListener('pointerdown', down);
      c.removeEventListener('pointermove', move);
      c.removeEventListener('pointerup', up);
      c.removeEventListener('pointercancel', up);
      c.removeEventListener('wheel', wheel);
      c.removeEventListener('dblclick', fit);
    };
  }, [fit, expand]);

  if (!ref) {
    return (
      <div className="cl-page cv-page">
        <h1>Circuit</h1>
        <p data-testid="cv-none">This link names no circuit. Tap a circuit on <a href={`${import.meta.env.BASE_URL}depoke.html`}>Meta (depoke)</a> and choose View circuit.</p>
      </div>
    );
  }

  const last = steps[steps.length - 1];
  const from = harmonicFrom(steps);
  const failAt = steps.find((d) => d.strong === false);
  const tested = steps.some((d) => d.strong !== null);
  const back = `${import.meta.env.BASE_URL}depoke.html?rule=${ref.rule.join('')}&combo=${ref.combo}`;
  const fullAt = Array.isArray(full) ? fullFrom(full) : null;

  if (props.embed) {
    return (
      <div className="cv-embed">
        <canvas ref={canvasRef} className="cv-board" data-testid="cv-board" data-steps={steps.length} />
        <span className="cv-embed-note" data-testid="cv-level" data-level={last?.low ?? ''} data-high={last?.high ?? ''}>
          {error ?? (last ? `${levelsName(last)} · ${num(last.lines)} lines${busy ? ' · expanding…' : last.high < 0 ? '' : ' · zoom in to expand'}` : '…')}
        </span>
      </div>
    );
  }

  return (
    <div className="cl-page cv-page">
      <div className="cl-top">
        <h1>Circuit</h1>
        <span className="cl-now" data-testid="cv-now">{ref.rule.join('')} · {ref.combo} · closes at {levelName(ref.level + 1)}</span>
        <a href={back}>Meta (depoke)</a>
      </div>
      <canvas ref={canvasRef} className="cv-board" data-testid="cv-board" data-steps={steps.length} />
      <div className="cv-controls">
        <button type="button" data-testid="cv-expand" disabled={!last || !!busy || auto || last.high < 0} onClick={() => expand()}>Expand one level</button>
        <button type="button" data-testid="cv-auto" aria-pressed={auto} disabled={!last || last.high < 0} onClick={() => { setStatus(''); setAuto(true); }}>Auto</button>
        <button type="button" data-testid="cv-cancel" disabled={!busy && !auto} onClick={() => { setAuto(false); live.current.zoom = false; if (live.current.busy) send({ type: 'cancel' }); else setStatus('Cancelled.'); }}>Cancel</button>
        <button type="button" data-testid="cv-undo" disabled={steps.length <= 1} onClick={undo}>Undo</button>
        <button type="button" data-testid="cv-fit" onClick={fit}>Fit</button>
        <label className="cv-budget">
          Budget
          <input type="number" min={1} step={10000} value={budget} data-testid="cv-budget" onChange={(e) => setBudget(Math.max(1, Math.floor(Number(e.target.value) || 1)))} />
          segments
        </label>
        <label><input type="checkbox" checked={hexagons} data-testid="cv-hexagons" onChange={(e) => setHexagons(e.target.checked)} /> Metatiles</label>
        <span className="cv-status" data-testid="cv-status">{busy ? `Taking lines down a level: ${num(busy.walked)} so far` : status}</span>
      </div>
      {error ? <p className="cl-note is-warn" data-testid="cv-error">{error}</p> : null}
      <dl className="cv-stats">
        <div><dt>Level</dt><dd data-testid="cv-level" data-level={last?.low ?? ''} data-high={last?.high ?? ''}>{last ? levelsName(last) : '…'}</dd></div>
        <div><dt>Segments</dt><dd data-testid="cv-segments" data-n={last?.lines ?? ''}>{last ? num(last.lines) : '…'}</dd></div>
        <div><dt>Tiles</dt><dd data-testid="cv-tiles" data-n={tiles ?? ''}>{tiles === undefined ? '…' : tiles === null ? 'depends on neighbour' : BigInt(tiles).toLocaleString('en-US')}</dd></div>
        <div><dt>Resolved to L0</dt><dd data-testid="cv-resolved" data-share={last?.resolved ?? ''}>{!last ? '…' : last.resolved === null ? 'depends on neighbour' : `${+(last.resolved * 100).toPrecision(4)}%`}</dd></div>
      </dl>
      <section className="cv-harmonic">
        <p data-testid="cv-exact" data-from={from ?? ''}>
          Strong-harmonic test on the depoked lines: {!tested ? '…' : from !== null ? `harmonic from ${levelName(from)}` : `fails at ${levelName(failAt!.low)}`}
          {from !== null && failAt ? `; fails at ${levelName(failAt.low)}` : ''}.
          {full === null ? null : <> On the full metatiles: <span data-testid="cv-full" data-from={fullAt ?? ''}>{full === 'pending' ? 'testing…' : full === 'failed' ? 'could not be built' : fullAt !== null ? `harmonic from ${levelName(fullAt)}` : 'fails at every level'}</span>.</>}
        </p>
        <ol className="cv-thumbs" data-testid="cv-thumbs">
          {steps.map((d, i) => (
            <li key={i} className="cv-thumb" data-testid="cv-thumb" data-level={d.low} data-strong={d.strong === null ? '' : String(d.strong)}>
              <Thumb shape={d.shape} />
              <b>{levelsName(d)}</b>
              <span title="Hausdorff distance to the shape one step before, both scaled to unit size">{d.near[0] === null ? ' ' : `↑1 ${d.near[0].toFixed(3)}`}</span>
              <span title="Hausdorff distance to the shape two steps before">{d.near[1] === null ? ' ' : `↑2 ${d.near[1].toFixed(3)}`}</span>
              <span>{d.strong === null ? ' ' : d.strong ? 'test: pass' : 'test: fail'}</span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
