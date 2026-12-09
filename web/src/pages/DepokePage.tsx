/**
 * Meta (depoke): the Meta Explorer with the pokes taken out. A poke is a
 * strand that crosses a supertile's side and comes straight back: two
 * crossings next to each other on a side, joined by a U-turn on the other
 * side whatever lies across. Each step takes off every such pair and joins
 * the two lines on this side (`depoke/depoke.ts`); steps repeat until none
 * is left.
 *
 * The grid shows every type and level at the step picked, with the pairs
 * the next step takes off marked; Next draws the step as a morph
 * (`depoke/model.ts`). A cell opens larger with the cases across each pair.
 * Below, the Meta Explorer's canvas draws the whole tiling raw or from the
 * stable metatiles. With corner circles removed, the steps and the board's
 * metatiles are those of depoking with corner steps (`lib/hierarchy/corners.ts`);
 * a corner step takes off the arcs of a circle round each vertex of a corner class.
 * The iterations take every level's pokes off first, then the corner circles
 * a layer at a time (`scheduleOf`), and the board draws each level at its
 * own step of the same iteration. Tapping a corner arc lights its circle in
 * the metatiles round the vertex (`depoke/circles.ts`). Beside the canvas,
 * the circuits that closed at the levels it zoomed out through
 * (`depoke/ClosedPanel.tsx`).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { HEX_TYPES, comboToMatchingIndices, leafOrder, matchingIndicesToCombo, normalizeMatchingVector, validEdgeSubsets, type HexType } from '../core';
import { ComboBar } from '../components/controls/ComboBar';
import { LevelGrid, nearestLine, type GridMarks, type GridTile } from '../components/hierarchy/LevelGrid';
import { drawMetatile } from '../lib/hierarchy/metatileDrawing';
import { TypeIcon } from './strongHarmonics/SupertilePicture';
import type { DepokePair } from '../lib/hierarchy/depoke';
import { EdgeInspector } from './depoke/EdgeInspector';
import { SideMark, TileSvg, sideAt } from './depoke/TileSvg';
import type { ClosedCircuit, ClosedRef, FromWorker, Mismatch, ToWorker } from './depoke/depoke.worker';
import { ClosedPanel, type ClosedLevel } from './depoke/ClosedPanel';
import type { Shape } from './circuitsGallery/gallery';
import type { FromRawBuild, ToRawBuild } from './depoke/rawBuild.worker';
import { POINTS, cornersAt, crossingPoint, crossingsAt, drawnOf, isCornerAt, iterationOf, linePath, linesThrough, localStep, markedAt, offsetsOf, pairsAt, phaseAt, sameGroups, scheduleOf, stateAt, stepCount, stepTaken, tween, tweenPaths, type LevelRun, type Schedule, type Tween } from './depoke/model';
import { circleTiles, tapArc, type CircleArc, type TappedArc } from './depoke/circles';
import { configName } from '../lib/hierarchy/corners';
import type { Border, State } from './period/period';
import { MetaCanvas, ZoomToggles } from './metaExplorer/MetaCanvas';
import type { MetaView, Place, ViewState } from './metaExplorer/view/metaView';
import type { CircuitStat } from './metaExplorer/view/engine';
import { explorerZoomLevel, metaExplorerHref } from './metaExplorer/explorerLink';
import { circuitHref } from './circuit/circuitUrl';
import type { DepokeStep } from './metaExplorer/depokeStep';
import '../styles/climb.css';
import '../styles/depoke.css';

interface Choice { readonly rule: string; readonly combo: string }
const START: Choice = { rule: '258', combo: '001010110' };
const LINE: Choice = { rule: '128', combo: '010100000' };
const HEX = ['hex'] as const;
const NINE = leafOrder('hex').length;
const TAIL_FREE = new Set(validEdgeSubsets('hex').map((v) => v.edges.join('')));
/** Levels worked out when a combination is picked; more on request. */
const FIRST_LEVELS = 5;
/** How long a step's morph takes, in milliseconds. */
const MORPH_MS = 900;
/** Outline colours for groups of metatiles that are the same. */
const GROUP_COLOURS = ['#2f7d6d', '#c2571a', '#5b5bd6', '#b0307a', '#8a7400', '#1b78b8', '#7a4fb5', '#3d8a2a', '#b83a3a'];

const pickerOf = (c: Choice): { subset: readonly number[]; matching: readonly number[] } => {
  const subset = [...c.rule].map(Number);
  return { subset, matching: comboToMatchingIndices('hex', subset, c.combo.padEnd(NINE, '0').slice(0, NINE)) };
};

function readUrl(search: string): { choice: Choice; depoked: boolean; corners: boolean; plain: boolean; straight: boolean } {
  const q = new URLSearchParams(search);
  const rule = q.get('rule') ?? '', combo = q.get('combo') ?? '';
  return { choice: /^[0-8]{1,9}$/.test(rule) && /^[0-9]{9}$/.test(combo) ? { rule, combo } : START, depoked: q.get('view') !== 'raw', corners: q.get('corners') === '1', plain: q.get('zoom') === 'plain', straight: q.get('lines') === 'straight' };
}

/** What a level's step at iteration k of the page takes off: none if it is stable or waits for the other levels. */
const stepKind = (s: Schedule, r: LevelRun, k: number): 'corner' | 'poke' | 'none' => {
  const j = stepTaken(s, r, k);
  return j === null ? 'none' : isCornerAt(r, j) ? 'corner' : 'poke';
};

const levelName = (l: number): string => (l === 0 ? 'tile' : `L${l}`);
const num = (n: number): string => n.toLocaleString('en-US');

/** The commit the site was built from (`vite.config.ts`). */
declare const __BUILD_ID__: string;

/** Most crossings of a level's full metatiles, all types together, that the Raw view builds when zoomed out past what is built. */
const RAW_VIEW_BUDGET = 4_000_000;

/** A mismatch as text to paste: the combination, the level, each type's two metatiles (or where they differ, if long), the steps and the build. */
export function debugText(choice: { rule: string; combo: string }, m: Mismatch): string {
  const arr = (a: ArrayLike<number>): string => Array.from(a).join(',');
  const lines = [`depoke mismatch · build ${__BUILD_ID__} · rule ${choice.rule} combo ${choice.combo} · level ${m.level}`, `steps from the full metatiles: ${m.steps.length} (pairs taken off: ${m.steps.join(', ')})`];
  for (const x of m.types) {
    lines.push(`${x.type}: from full perEdge [${x.fromRaw.perEdge.join(',')}], from below perEdge [${x.fromBelow.perEdge.join(',')}]`);
    if (x.fromRaw.mate.length + x.fromBelow.mate.length <= 400) {
      lines.push(`  from full mate [${arr(x.fromRaw.mate)}]`, `  from below mate [${arr(x.fromBelow.mate)}]`);
    } else {
      const diff: string[] = [];
      for (let p = 0; p < Math.max(x.fromRaw.mate.length, x.fromBelow.mate.length) && diff.length < 40; p++) if (x.fromRaw.mate[p] !== x.fromBelow.mate[p]) diff.push(`${p}: ${x.fromRaw.mate[p] ?? '-'} vs ${x.fromBelow.mate[p] ?? '-'}`);
      lines.push(`  mates that differ (first ${diff.length}): ${diff.join('; ')}`);
    }
  }
  return lines.join('\n');
}

/** A step being drawn: from state `step` to `step + 1`, played backwards for Undo. */
interface Morph { readonly step: number; readonly back: boolean }

/** Marks on the two crossings of each pair about to be taken off; the pair picked larger. */
function PairMarks({ state, pairs, picked }: { state: Border; pairs: readonly DepokePair[]; picked?: number }): JSX.Element {
  const o = offsetsOf(state.perEdge);
  return (
    <g className={`dp-pairs${pairs.length > 24 ? ' is-many' : ''}`}>
      {pairs.map((r, k) => {
        const a = crossingPoint(state, o[r.edge] + r.i), b = crossingPoint(state, o[r.edge] + r.i + 1);
        const big = k === picked;
        return <path key={k} className={`dp-pair${big ? ' is-picked' : ''}`} d={`M${a[0].toFixed(3)} ${(-a[1]).toFixed(3)}L${b[0].toFixed(3)} ${(-b[1]).toFixed(3)}`} />;
      })}
    </g>
  );
}

/** Marks on the arc of each corner removal, from one crossing to the other, and on the two crossings; the one picked larger. */
function CornerMarks({ state, arcs, picked }: { state: Border; arcs: readonly (readonly [number, number])[]; picked?: number }): JSX.Element {
  return (
    <g className={`dp-pairs dp-corners${arcs.length > 24 ? ' is-many' : ''}`}>
      {arcs.map(([p, q], k) => {
        const a = crossingPoint(state, p), b = crossingPoint(state, q);
        const dot = (x: [number, number]): string => `M${x[0].toFixed(3)} ${(-x[1]).toFixed(3)}l0.001 0`;
        return (
          <g key={k} className={`dp-corner${k === picked ? ' is-picked' : ''}`}>
            <path className="dp-corner__arc" d={linePath(state, p)} />
            <path className="dp-corner__end" d={dot(a) + dot(b)} />
          </g>
        );
      })}
    </g>
  );
}

/** The arcs of a tapped circle that lie in one metatile; the one tapped is `tapped`. */
function CircleMarks({ state, arcs, tapped }: { state: Border; arcs: readonly CircleArc[]; tapped?: CircleArc }): JSX.Element {
  return (
    <g className="dp-circle-arcs">
      {arcs.map((a) => <path key={a.p} data-testid="dp-circle-arc" data-corner={a.corner} className={`dp-circle-arc${tapped && tapped.p === a.p && tapped.type === a.type ? ' is-tapped' : ''}`} d={linePath(state, a.p)} />)}
    </g>
  );
}

/** A step's morph at time s, over a hexagon whose own lines are left out. */
function MorphPaths({ tw, s }: { tw: Tween; s: number }): JSX.Element {
  const p = tweenPaths(tw, s);
  const thin = tw.from.length > 40;
  return (
    <g data-testid="dp-morph">
      <path d={p.rest} className={`lg-line${thin ? ' is-thin' : ''}`} />
      <path d={p.moved} className="lg-line is-on" />
    </g>
  );
}

/** The Explorer, on a tile of the strand tapped, tracing it from there; null until the worker has said where that is. */
function explorerHref(choice: Choice, place: Place | null): string | null {
  if (!place?.trace) return null;
  const level = explorerZoomLevel(place.level, place.width, place.height, place.unit);
  return metaExplorerHref(import.meta.env.BASE_URL, { rule: [...choice.rule].map(Number), combo: choice.combo, chain: place.trace.chain, level, trace: place.trace.seed });
}

/** The circuit tapped on the board: its tiles fully expanded and the level it closes at. */
function CircuitLine({ stat, href, rule, combo }: { stat: CircuitStat; href: string | null; rule: readonly number[]; combo: string }): JSX.Element {
  const text = stat.kind === 'climbing' ? `Tapped line: not closed below ${levelName(stat.above)} yet, climbing.`
    : stat.kind === 'open' ? 'Tapped line: open, no total.'
      : `Tapped circuit: ${BigInt(stat.tiles).toLocaleString('en-US')} tiles fully expanded; closes at ${levelName(stat.closesAt)}.`;
  return (
    <p className="dp-circuit" data-testid="dp-circuit" data-kind={stat.kind} data-tiles={stat.kind === 'closed' ? stat.tiles : ''} data-closes={stat.kind === 'closed' ? stat.closesAt : ''}>
      <span data-testid="dp-circuit-text">{text}</span>
      {stat.kind === 'closed' ? <a className="mx-open" data-testid="dp-view-circuit" href={circuitHref(import.meta.env.BASE_URL, { rule, combo, ...stat.at })} title="Draws the circuit at the level below the one it closes at and takes it apart one level at a time.">View circuit</a> : null}
      {href ? <a className="mx-open" data-testid="dp-open-explorer" href={href} title="Opens on a tile of this strand and traces it from there.">Open in Explorer</a> : null}
    </p>
  );
}

/**
 * The corner arc tapped: its corner class, the configurations at whose
 * vertex it closes a circle (the one lit picked), what becomes of it, and
 * the circle's tiles.
 */
function CirclePanel({ tapped, shown, onShow, onClose, sched, run, iter, tiles }: { tapped: TappedArc; shown: number; onShow: (i: number) => void; onClose: () => void; sched: Schedule; run: LevelRun; iter: number; tiles: bigint | null }): JSX.Element {
  const { arc, fate } = tapped;
  const closing = tapped.at.filter((x) => x.arcs), open = tapped.at.filter((x) => !x.arcs);
  const when = fate.kind === 'stays' ? -1 : iterationOf(sched, run, fate.step);
  const kind = fate.kind === 'corner' ? (when === iter ? 'next' : 'later') : fate.kind;
  const text = kind === 'next' ? 'Removable: the circle is whole at every vertex of its class, and Next takes it off.'
    : kind === 'later' ? `Removable: it comes off in iteration ${when + 1}.`
      : kind === 'poke' ? `Taken off with the pokes in iteration ${when + 1}.`
        : kind === 'joined' ? `Stays: depoking joins it into a longer line in iteration ${when + 1}.`
          : 'Stays: it is still there when the level is stable.';
  return (
    <div className="dp-circle" data-testid="dp-circle" data-type={arc.type} data-corner={arc.corner} data-cls={tapped.cls} data-closes={closing.length} data-fate={kind} data-tiles={closing.length && tiles !== null ? String(tiles) : ''}>
      <div className="dp-circle__head">
        <b><TypeIcon type={arc.type} size={14} /> {arc.type}.{arc.corner} {levelName(tapped.level)}</b>
        <span>corner class {tapped.cls}</span>
        {closing.length ? <span data-testid="dp-circle-tiles">{tiles === null ? 'tiles depend on the supertiles across' : `${tiles.toLocaleString('en-US')} tiles`}</span> : null}
        <button type="button" className="dp-close" data-testid="dp-circle-close" onClick={onClose}>Clear</button>
      </div>
      <p className="dp-circle__line" data-testid="dp-circle-fate">{text}</p>
      {closing.length ? (
        <div className="dp-circle__configs" role="group" aria-label="Configurations it closes in">
          <span>Closes at</span>
          {closing.map((x, i) => <button key={i} type="button" data-testid="dp-circle-config" aria-pressed={i === shown} onClick={() => onShow(i)}>{configName(x.config)}</button>)}
        </div>
      ) : <p className="dp-circle__line">Closes no circle here.</p>}
      {open.length ? <p className="dp-circle__line dp-circle__open">Open at {open.map((x) => configName(x.config)).join(', ')}</p> : null}
    </div>
  );
}

export default function DepokePage(): JSX.Element {
  const first = useMemo(() => readUrl(window.location.search), []);
  const [choice, setChoice] = useState<Choice>(first.choice);
  const [picker, setPicker] = useState(() => pickerOf(first.choice));
  const show = useCallback((c: Choice) => { setPicker(pickerOf(c)); setChoice(c); }, []);
  const [runs, setRuns] = useState<ReadonlyMap<number, LevelRun>>(new Map());
  const [built, setBuilt] = useState(FIRST_LEVELS);
  /** The iteration asked for; Infinity is stable, however many levels come in. */
  const [wantIter, setIter] = useState(0);
  /** The corner arc tapped, which of the circles it closes is lit, and the level's run and step it was tapped at. */
  const [tappedCircle, setCircle] = useState<{ readonly tapped: TappedArc; readonly shown: number; readonly run: LevelRun; readonly k: number } | null>(null);
  const [morph, setMorph] = useState<Morph | null>(null);
  const [now, setNow] = useState(0);
  const [size, setSize] = useState(110);
  const [focus, setFocus] = useState<{ type: HexType; level: number } | null>(null);
  const [pairIndex, setPairIndex] = useState(0);
  /** The side of the opened metatile inspected, or none. */
  const [side, setSide] = useState<number | null>(null);
  const [depoked, setDepoked] = useState(first.depoked);
  const [corners, setCorners] = useState(first.corners);
  const [plain, setPlain] = useState(first.plain);
  const [straight, setStraight] = useState(first.straight);
  const [follow, setFollow] = useState(false);
  /** The board's trail, for the circuit tapped, and where the view is, for the Explorer link. */
  const [boardTrail, setBoardTrail] = useState<ViewState['trail']>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mismatch, setMismatch] = useState<Mismatch | null>(null);
  const [copied, setCopied] = useState(false);
  /** Full borders being built for the Raw mode, far out: the level being built and how many of its nine types are done. */
  const [rawBuild, setRawBuild] = useState<{ level: number; done: number; upTo: number } | null>(null);
  const [rawRefused, setRawRefused] = useState<{ level: number; crossings: number } | null>(null);
  const rawWorker = useRef<Worker | null>(null);
  const cancelRaw = (): void => { rawWorker.current?.terminate(); rawWorker.current = null; setRawBuild(null); };
  useEffect(() => cancelRaw, []);
  /** Raw: at once if the canvas's worker has the full borders for the level shown, else built first, with a progress bar. */
  const toRaw = async (): Promise<void> => {
    const view = viewRef.current;
    if (!view || rawBuild) return;
    setRawRefused(null);
    const upTo = Math.floor(view.shownLevel) + 1;
    const held = await view.held();
    if (held.raw > upTo) { setDepoked(false); return; }
    const w = new Worker(new URL('./depoke/rawBuild.worker.ts', import.meta.url), { type: 'module' });
    rawWorker.current = w;
    const states: State[] = [];
    setRawBuild({ level: 1, done: 0, upTo });
    w.onmessage = (e: MessageEvent<FromRawBuild>) => {
      if (rawWorker.current !== w) return;
      const m = e.data;
      if (m.type === 'progress') setRawBuild({ level: m.level, done: m.done, upTo });
      else if (m.type === 'level') states[m.level] = m.state;
      else if (m.type === 'done') { viewRef.current?.adoptRaw(states); cancelRaw(); setDepoked(false); }
      else if (m.type === 'too-large') { cancelRaw(); setRawRefused({ level: m.level, crossings: m.crossings }); }
      else { cancelRaw(); setError(m.message); }
    };
    const ask: ToRawBuild = { type: 'build', rule: [...choice.rule].map(Number), combo: choice.combo, upTo, budget: RAW_VIEW_BUDGET };
    w.postMessage(ask);
  };
  const workerRef = useRef<Worker | null>(null);
  const viewRef = useRef<MetaView | null>(null);
  const comboRef = useRef({ ...choice, corners });
  comboRef.current = { ...choice, corners };
  const send = (m: ToWorker): void => workerRef.current?.postMessage(m);
  /** The circuits closing at each level asked for, their drawings, the outlines near each other and a line of each count, for the combination. */
  const [closedAt, setClosedAt] = useState<ReadonlyMap<number, readonly ClosedCircuit[]>>(new Map());
  const [shapes, setShapes] = useState<Readonly<Record<string, Shape>>>({});
  const [near, setNear] = useState<readonly (readonly [string, string, number])[]>([]);
  const [refs, setRefs] = useState<Readonly<Record<string, ClosedRef>>>({});
  /** Levels the board has zoomed out through since the list was last emptied, and the level it was at when last looked. */
  const [passed, setPassed] = useState<ReadonlySet<number>>(new Set());
  const lastLevel = useRef(-1);
  const askedClosed = useRef(new Set<number>());

  useEffect(() => {
    const w = new Worker(new URL('./depoke/depoke.worker.ts', import.meta.url), { type: 'module' });
    workerRef.current = w;
    w.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data;
      const ours = m.type !== 'error' && m.rule === comboRef.current.rule && m.combo === comboRef.current.combo && m.corners === comboRef.current.corners;
      if (m.type === 'closed') {
        if (ours) setClosedAt((prev) => new Map(prev).set(m.level, m.circuits));
      } else if (m.type === 'shapes') {
        if (ours) { setShapes((prev) => ({ ...prev, ...m.shapes })); setNear((prev) => [...prev, ...m.near]); }
      } else if (m.type === 'refs') {
        if (ours) setRefs((prev) => ({ ...prev, ...m.refs }));
      } else if (m.type === 'run') {
        if (m.rule === comboRef.current.rule && m.combo === comboRef.current.combo && m.corners === comboRef.current.corners) setRuns((prev) => new Map(prev).set(m.level, m.run));
      } else if (m.type === 'mismatch') {
        if (m.rule === comboRef.current.rule && m.combo === comboRef.current.combo && m.corners === comboRef.current.corners) setMismatch((prev) => prev ?? m.mismatch);
      } else setError(m.message);
    };
    return () => { w.terminate(); workerRef.current = null; };
  }, []);

  // a new combination starts from the full metatiles; the toggle alone keeps the grid stable if it was
  const lastChoice = useRef(choice);
  const stableRef = useRef(false);
  useEffect(() => {
    const keep = lastChoice.current === choice && stableRef.current;
    lastChoice.current = choice;
    setRuns(new Map()); setIter(keep ? Infinity : 0); setMorph(null); setCircle(null); setBuilt(FIRST_LEVELS); setError(null); setFocus(null); setMismatch(null); setCopied(false);
    cancelRaw();
    // a test hook: the check at that level is made against a spoiled copy
    const mismatchAt = (window as { __depokeMismatchAt?: number }).__depokeMismatchAt;
    send({ type: 'combo', rule: choice.rule, combo: choice.combo, corners, ...(mismatchAt !== undefined ? { mismatchAt } : {}) });
    send({ type: 'build', upTo: FIRST_LEVELS });
    setClosedAt(new Map()); setShapes({}); setNear([]); setRefs({}); setPassed(new Set());
    lastLevel.current = -1; askedClosed.current = new Set();
  }, [choice, corners]);

  // the board's level: each level passed on the way out adds the circuits closing at it
  useEffect(() => {
    const id = window.setInterval(() => {
      const v = viewRef.current;
      if (!v) return;
      const level = Math.max(0, Math.floor(v.shownLevel + 1e-7)), from = lastLevel.current;
      lastLevel.current = level;
      if (level <= from) return;
      const add = Array.from({ length: level - from }, (_, i) => from + 1 + i);
      for (const l of add) if (!askedClosed.current.has(l)) { askedClosed.current.add(l); send({ type: 'closed', level: l }); }
      setPassed((prev) => new Set([...prev, ...add]));
    }, 250);
    return () => window.clearInterval(id);
  }, []);
  const closedLevels = useMemo<ClosedLevel[]>(() => [...passed].filter((l) => closedAt.has(l)).sort((a, b) => a - b).map((level) => ({ level, circuits: closedAt.get(level)! })), [passed, closedAt]);
  const closedWaiting = [...passed].filter((l) => !closedAt.has(l)).sort((a, b) => a - b)[0] ?? null;
  useEffect(() => { send({ type: 'build', upTo: built }); }, [built]);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    q.set('rule', choice.rule); q.set('combo', choice.combo);
    if (depoked) q.delete('view'); else q.set('view', 'raw');
    if (corners) q.set('corners', '1'); else q.delete('corners');
    if (plain) q.set('zoom', 'plain'); else q.delete('zoom');
    if (straight) q.set('lines', 'straight'); else q.delete('lines');
    window.history.replaceState(null, '', `${window.location.pathname}?${q}`);
  }, [choice, depoked, corners, plain, straight]);

  // the morph's clock, from its first frame: drawing the new step can hold up the first frame for a while
  useEffect(() => {
    if (!morph) return;
    let frame = 0, start = -1;
    const tick = (t: number): void => {
      if (start < 0) start = t;
      if (t - start >= MORPH_MS) { setMorph(null); return; }
      setNow(t - start);
      frame = requestAnimationFrame(tick);
    };
    setNow(0);
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [morph]);
  const phase = morph ? Math.min(1, now / MORPH_MS) : 0;
  const s = morph ? (morph.back ? 1 - phase : phase) : 0;

  const levels = useMemo(() => [...runs.keys()].sort((a, b) => a - b), [runs]);
  /** The page's iterations: every level's pokes, then every level's corner steps (`scheduleOf`). */
  const sched = useMemo(() => scheduleOf(runs.values()), [runs]);
  const steps = sched.total;
  const iter = Math.min(wantIter, steps);
  stableRef.current = steps > 0 && iter >= steps;
  /** Steps a level has taken at the iteration shown, and the one it takes next (−1 if it waits or is stable). */
  const at = (r: LevelRun): number => localStep(sched, r, iter);
  const nextOf = (r: LevelRun): number => stepTaken(sched, r, iter) ?? -1;
  useEffect(() => { setCircle(null); }, [runs, iter]);
  // the circle tapped holds positions of the metatiles it was tapped in: none once they are not the ones shown
  const circle = tappedCircle && runs.get(tappedCircle.tapped.level) === tappedCircle.run && at(tappedCircle.run) === tappedCircle.k ? tappedCircle : null;
  const shownCircle = circle ? circle.tapped.at.filter((x) => x.arcs)[circle.shown]?.arcs ?? null : null;
  /** The arcs of the circle lit that lie in cell (T, l), or the tapped arc alone if it closes no circle; null for none. */
  const circleAt = (T: string, l: number): readonly CircleArc[] | null => {
    if (!circle || circle.tapped.level !== l) return null;
    const arcs = (shownCircle ?? [circle.tapped.arc]).filter((a) => a.type === T);
    return arcs.length ? arcs : null;
  };
  /** A tap on line `line` (by `drawnOf` index) of a cell: its circle if it is a corner arc. True if it was one. */
  const tapLine = (T: HexType, l: number, line: number): boolean => {
    const r = runs.get(l);
    if (!corners || morph || !r) return false;
    const k = at(r), pos = drawnOf(stateAt(r, k, T)).lows[line];
    const t = pos === undefined ? null : tapArc(r, l, k, T, pos);
    setCircle(t ? { tapped: t, shown: 0, run: r, k } : null);
    return t !== null;
  };
  /** Set when a tap on a cell picked a corner arc, so that the same tap does not open the cell. */
  const tappedArc = useRef(false);
  const allBuilt = levels.length > 0 && levels[levels.length - 1] >= built;

  // the board steps with the grid at the levels the grid steps from the full metatiles; above them it draws the stable metatiles
  const top = useMemo(() => Math.max(-1, ...[...runs].filter(([, r]) => r.from === 'raw').map(([l]) => l)), [runs]);
  // until the stepper is first used the board draws the stable metatiles, so that opening the page builds no full metatile for it
  const [boardFollows, setBoardFollows] = useState(false);
  useEffect(() => { setBoardFollows(false); }, [choice]);
  const boardAt = (k: number): DepokeStep => ({ iteration: k >= steps ? Infinity : k, top, levels: Array.from({ length: top + 1 }, (_, l) => (runs.has(l) ? localStep(sched, runs.get(l)!, k) : k)) });
  const boardStep = useMemo(() => (boardFollows ? boardAt(iter) : boardAt(steps)), [boardFollows, iter, steps, top, sched]);
  /** The board to iteration k: played as a step when it already follows the stepper, otherwise drawn there at once. */
  const stepBoard = (k: number): void => {
    if (!boardFollows) { setBoardFollows(true); return; }
    if (depoked) viewRef.current?.stepDepoke(boardAt(k), MORPH_MS);
  };
  const next = (): void => {
    if (iter >= steps) return;
    setMorph({ step: iter, back: false }); setIter(iter + 1);
    stepBoard(iter + 1);
  };
  const undo = (): void => {
    if (iter <= 0) return;
    setMorph({ step: iter - 1, back: true }); setIter(iter - 1);
    stepBoard(iter - 1);
  };
  const toStable = (): void => { setMorph(null); setIter(Infinity); setBoardFollows(true); };
  const reset = (): void => { setMorph(null); setIter(0); setBoardFollows(true); };

  // the metatiles at the step shown, by level
  const columns = useMemo(() => {
    const out = new Map<number, Record<HexType, GridTile>>();
    for (const [l, r] of runs) out.set(l, Object.fromEntries(HEX_TYPES.map((T) => [T, drawnOf(stateAt(r, localStep(sched, r, iter), T))])) as unknown as Record<HexType, GridTile>);
    return out;
  }, [runs, iter, sched]);
  const groups = useMemo(() => {
    const first = sameGroups(columns);
    const colour = new Map<string, string>();
    for (const g of new Set(first.values())) colour.set(g, GROUP_COLOURS[colour.size % GROUP_COLOURS.length]);
    return { first, colour };
  }, [columns]);

  /** The step drawn in a cell: the morph's, while it runs and the cell's level takes that step. */
  const morphing = (level: number): number | null => (morph && runs.has(level) ? stepTaken(sched, runs.get(level)!, morph.step) : null);
  const tweens = useRef(new Map<string, Tween>());
  useEffect(() => { tweens.current.clear(); }, [runs]);
  const tweenAt = (T: HexType, level: number, step: number): Tween | null => {
    const r = runs.get(level);
    if (!r) return null;
    if (markedAt(r, step, T).length === 0) return null;
    const key = `${T}|${level}|${step}`;
    let tw = tweens.current.get(key);
    if (!tw) tweens.current.set(key, (tw = tween(stateAt(r, step, T), r.steps[T][step])));
    return tw;
  };

  const tileAt = useCallback((T: string, l: number): GridTile | undefined => {
    const r = runs.get(l);
    if (!r) return undefined;
    const step = morphing(l);
    if (step !== null && markedAt(r, step, T as HexType).length > 0) return { perEdge: [0, 0, 0, 0, 0, 0], lines: [] };
    return columns.get(l)?.[T as HexType];
  }, [runs, columns, morph]);

  const litCache = useRef(new Map<string, Set<number>>());
  useEffect(() => { litCache.current.clear(); }, [runs]);
  const marksAt = useCallback((T: string, l: number): GridMarks | undefined => {
    const r = runs.get(l);
    if (!r) return undefined;
    const key = `${T}|${l}`;
    const firstKey = groups.first.get(key);
    const ring = firstKey ? groups.colour.get(firstKey) : undefined;
    const caption = firstKey && firstKey !== key ? `same as ${firstKey.split('|')[0] === T ? '' : `${firstKey.split('|')[0]} `}${levelName(Number(firstKey.split('|')[1]))}` : undefined;
    if (morph) return { ring, caption };
    const lit0 = circleAt(T, l);
    if (lit0) return { lit: linesThrough(stateAt(r, at(r), T as HexType), lit0.map((a) => ({ lines: [Math.min(a.p, a.q), Math.min(a.p, a.q)] as const }))), ring, caption };
    const next = nextOf(r);
    const marked = markedAt(r, next, T as HexType);
    if (marked.length === 0) return { ring, caption };
    const ck = `${key}|${next}`;
    let lit = litCache.current.get(ck);
    if (!lit) litCache.current.set(ck, (lit = linesThrough(stateAt(r, at(r), T as HexType), marked)));
    return { lit, ring, caption };
  }, [runs, iter, morph, groups, sched, circle]);

  const overlay = (T: string, l: number): ReactNode => {
    const r = runs.get(l);
    if (!r) return null;
    const step = morphing(l);
    if (step !== null) { const tw = tweenAt(T as HexType, l, step); return tw ? <MorphPaths tw={tw} s={s} /> : null; }
    if (morph) return null;
    const st = stateAt(r, at(r), T as HexType);
    const lit = circleAt(T, l);
    if (lit) return <CircleMarks state={st} arcs={lit} tapped={circle?.tapped.arc} />;
    const pairs = pairsAt(r, nextOf(r), T as HexType), arcs = cornersAt(r, nextOf(r), T as HexType);
    if (arcs.length) return <CornerMarks state={st} arcs={arcs.map((x) => x.at)} />;
    return pairs.length ? <PairMarks state={st} pairs={pairs} /> : null;
  };

  const head = (l: number): JSX.Element => {
    const r = runs.get(l)!, k = at(r), next = nextOf(r);
    const c = crossingsAt(r, k);
    const pairs = HEX_TYPES.reduce((n, T) => n + pairsAt(r, next, T).length, 0);
    const arcs = HEX_TYPES.reduce((n, T) => n + cornersAt(r, next, T).length, 0);
    const what = k >= stepCount(r) ? 'stable'
      : next < 0 ? (isCornerAt(r, k) ? 'corner circles later' : 'pokes later')
        : isCornerAt(r, next) ? `${num(arcs)} corner ${arcs === 1 ? 'arc' : 'arcs'} next` : `${num(pairs)} ${pairs === 1 ? 'pair' : 'pairs'} next`;
    return (
      <span data-testid="dp-head" data-level={l} data-crossings={c} data-pairs={pairs} data-corners={arcs} data-steps={stepCount(r)} data-at={k} data-kind={stepKind(sched, r, iter)}>
        <b>{levelName(l)}</b>
        <small>{num(c)} crossings</small>
        {r.from === 'below' ? <small data-testid="dp-from-below" title="Too large to build in full here: stepped from the depoked level below">from {levelName(l - 1)} depoked</small> : null}
        <small>{what}</small>
      </span>
    );
  };


  // the cell opened large
  const focusRun = focus ? runs.get(focus.level) ?? null : null;
  /** Steps the opened level has taken, and the one it takes next (−1 for none). */
  const focusK = focusRun ? at(focusRun) : 0, focusNext = focusRun ? nextOf(focusRun) : -1;
  const focusRemoved = focus && focusRun ? pairsAt(focusRun, focusNext, focus.type) : [];
  const focusCorners = focus && focusRun ? cornersAt(focusRun, focusNext, focus.type) : [];
  const focusCount = focusRemoved.length + focusCorners.length;
  const focusState = focus && focusRun ? stateAt(focusRun, focusK, focus.type) : null;
  const pick = Math.min(pairIndex, Math.max(0, focusCount - 1));
  const pair = focusRemoved[pick] ?? null;
  const arc = focusCorners[pick] ?? null;
  useEffect(() => { setPairIndex(0); }, [focus?.type, focus?.level, iter]);
  const focusLit = focus ? circleAt(focus.type, focus.level) : null;
  /** Every type at the opened cell's level and the iteration shown, for the side inspected. */
  const focusAll = useMemo(() => (focusRun ? Object.fromEntries(HEX_TYPES.map((T) => [T, stateAt(focusRun, focusK, T)])) as unknown as State : null), [focusRun, focusK]);
  const focusStep = focus ? morphing(focus.level) : null;
  const focusTween = focus && focusStep !== null ? tweenAt(focus.type, focus.level, focusStep) : null;
  const pickPair = (x: number, y: number): void => {
    // the side the tap is nearest the middle of, away from the centre
    if (focus && focusState) {
      const d = drawnOf(focusState), xy = drawMetatile(d.perEdge, d.lines, POINTS).paths;
      const line = nearestLine(xy, x, y, 0.06);
      if (line >= 0 && tapLine(focus.type, focus.level, line)) return;
    }
    const j = sideAt(x, y);
    if (j !== null) setSide(j);
    if (!focusState || focusCount === 0) return;
    const st = focusState, o = offsetsOf(st.perEdge);
    let best = -1, bestD = 0.08;
    const ends = [...focusRemoved.map((r) => [o[r.edge] + r.i, o[r.edge] + r.i + 1] as const), ...focusCorners.map((r) => r.at)];
    ends.forEach(([p, q], k) => {
      const a = crossingPoint(st, p), b = crossingPoint(st, q);
      const d = Math.hypot(x - (a[0] + b[0]) / 2, y - (a[1] + b[1]) / 2);
      if (d < bestD) { bestD = d; best = k; }
    });
    if (best >= 0) setPairIndex(best);
  };

  const pickedRule = picker.subset.join('');
  const pickedCombo = matchingIndicesToCombo('hex', picker.subset, picker.matching);
  const drawable = picker.subset.length > 0 && TAIL_FREE.has(pickedRule) && pickedCombo !== null;
  const stableNow = iter >= steps;
  /** What the next iteration takes off on every level that moves. */
  const iterKind = phaseAt(sched, iter) ?? 'none';

  return (
    <div className="cl-page dp-page">
      <div className="cl-top">
        <h1>Meta (depoke)</h1>
        <span className="cl-now" data-testid="dp-now">{choice.rule} · {choice.combo}</span>
        <button type="button" data-testid="dp-preset-start" aria-pressed={choice.rule === START.rule && choice.combo === START.combo} onClick={() => show(START)}>{START.rule} · {START.combo}</button>
        <button type="button" data-testid="dp-preset-line" aria-pressed={choice.rule === LINE.rule && choice.combo === LINE.combo} onClick={() => show(LINE)}>Infinite line: {LINE.rule} · {LINE.combo}</button>
        {drawable ? null : <span className="cl-note is-warn" data-testid="dp-undrawn">{picker.subset.length > 0 && !TAIL_FREE.has(pickedRule) ? 'This rule leaves loose ends; the page stays on the last combination.' : 'Some tile has no pairing yet; the page stays on the last combination.'}</span>}
      </div>
      <div className="cl-combo">
        <ComboBar
          family="hex"
          subset={picker.subset}
          matching={picker.matching}
          families={HEX}
          nonCrossingOnly
          tilesInRow
          onChange={(nextPick) => {
            const matching = normalizeMatchingVector('hex', nextPick.subset, nextPick.matching);
            setPicker({ subset: nextPick.subset, matching });
            const rule = nextPick.subset.join(''), combo = matchingIndicesToCombo('hex', nextPick.subset, matching);
            if (nextPick.subset.length > 0 && TAIL_FREE.has(rule) && combo !== null) setChoice({ rule, combo });
          }}
        />
      </div>

      <div className="cl-controls dp-stepper" data-testid="dp-stepper">
        <button type="button" data-testid="dp-reset" disabled={iter === 0} onClick={reset}>Reset</button>
        <button type="button" data-testid="dp-undo" disabled={iter === 0} onClick={undo}>Undo</button>
        <button type="button" data-testid="dp-next" disabled={iter >= steps} onClick={next}>Next</button>
        <button type="button" data-testid="dp-stable" disabled={iter >= steps} onClick={toStable}>Run to stable</button>
        <span className="cl-note" data-testid="dp-iter" data-iter={iter} data-steps={steps} data-kind={iterKind} data-stable={stableNow && allBuilt ? 'yes' : 'no'}>
          iteration {iter} of {steps}{stableNow && allBuilt ? ' (stable)' : ''}{sched.phases.length > 1 && iterKind !== 'none' ? ` · ${iterKind === 'corner' ? 'corner circles' : 'pokes'}` : ''}
        </span>
        <label className="cl-check">
          Size
          <input type="range" data-testid="dp-size" min={60} max={400} step={10} value={size} onChange={(e) => setSize(Number(e.target.value))} />
        </label>
        {!allBuilt ? <span className="cl-note" data-testid="dp-building">Working out level {(levels[levels.length - 1] ?? -1) + 1}…</span> : null}
        {error ? <span className="cl-note is-warn" data-testid="dp-error">{error}</span> : null}
      </div>

      {mismatch ? (
        <div className="dp-mismatch" role="alert" data-testid="dp-mismatch" data-level={mismatch.level}>
          <span>Level {mismatch.level}: the stable metatiles from the full ones and from the depoked level below differ ({mismatch.types.map((x) => x.type).join(', ')}). They should always agree.</span>
          <button type="button" data-testid="dp-copy-debug" onClick={() => { void navigator.clipboard?.writeText(debugText(choice, mismatch)).then(() => setCopied(true), () => setCopied(false)); }}>{copied ? 'Copied' : 'Copy debug info'}</button>
        </div>
      ) : null}

      <LevelGrid
        testid="dp-grid"
        types={HEX_TYPES}
        levels={levels}
        tile={tileAt}
        marks={marksAt}
        head={head}
        rowLabel={(T) => <><TypeIcon type={T as HexType} size={16} />{T}</>}
        size={size}
        overlay={overlay}
        onLine={corners ? (T, l, line) => { tappedArc.current = tapLine(T as HexType, l, line); } : undefined}
        onCell={(T, l) => { if (tappedArc.current) { tappedArc.current = false; return; } setFocus({ type: T as HexType, level: l }); }}
        after={<button type="button" className="cl-more" data-testid="dp-more" disabled={!allBuilt} title={`Work out level ${built + 1}`} onClick={() => setBuilt((b) => b + 1)}>+ {levelName(built + 1)}</button>}
      />

      {circle && runs.has(circle.tapped.level) ? (
        <CirclePanel tapped={circle.tapped} shown={circle.shown} onShow={(i) => setCircle({ ...circle, shown: i })} onClose={() => setCircle(null)} sched={sched} run={runs.get(circle.tapped.level)!} iter={iter}
          tiles={shownCircle ? circleTiles([...choice.rule].map(Number), choice.combo, { corners: 'circles' }, circle.tapped.level, runs.get(circle.tapped.level)!, at(runs.get(circle.tapped.level)!), shownCircle) : null} />
      ) : null}

      {focus && focusRun && focusState ? (
        <section className="dp-focus" data-testid="dp-focus" data-type={focus.type} data-level={focus.level}>
          <div className="dp-focus__head">
            <b><TypeIcon type={focus.type} size={16} /> {focus.type} {levelName(focus.level)}, step {focusK} of {stepCount(focusRun)}</b>
            <span className="cl-note" data-testid="dp-focus-count">{num(drawnOf(focusState).lows.length)} lines</span>
            <button type="button" className="dp-close" data-testid="dp-focus-close" onClick={() => setFocus(null)}>Close</button>
          </div>
          <div className="dp-focus__body">
            <div className="dp-big">
              {focusTween ? (
                <TileSvg tile={{ perEdge: [0, 0, 0, 0, 0, 0], lines: [] }} label={`${focus.type} ${levelName(focus.level)}, a step`}><MorphPaths tw={focusTween} s={s} /></TileSvg>
              ) : (
                <TileSvg tile={drawnOf(focusState)} lit={focusLit ? linesThrough(focusState, focusLit.map((a) => ({ lines: [Math.min(a.p, a.q), Math.min(a.p, a.q)] as const }))) : focusCount ? linesThrough(focusState, markedAt(focusRun, focusNext, focus.type)) : null} label={`${focus.type} ${levelName(focus.level)}`} onClick={pickPair}>
                  {side !== null ? <SideMark j={side} /> : null}
                  {focusLit ? <CircleMarks state={focusState} arcs={focusLit} tapped={circle?.tapped.arc} />
                    : focusCorners.length ? <CornerMarks state={focusState} arcs={focusCorners.map((r) => r.at)} picked={pick} /> : <PairMarks state={focusState} pairs={focusRemoved} picked={pick} />}
                </TileSvg>
              )}
            </div>
            <div className="dp-cases" data-testid="dp-cases">
              {pair ? (
                <>
                  <div className="cl-pathpick">
                    <button type="button" data-testid="dp-pair-prev" disabled={pick === 0} onClick={() => setPairIndex(pick - 1)}>◀</button>
                    <span data-testid="dp-pair" data-index={pick} data-of={focusRemoved.length}>pair {pick + 1} of {num(focusRemoved.length)}: side {pair.edge}, crossings {pair.i} and {pair.i + 1}</span>
                    <button type="button" data-testid="dp-pair-next" disabled={pick + 1 >= focusRemoved.length} onClick={() => setPairIndex(pick + 1)}>▶</button>
                  </div>
                  <p className="dp-cases__lead" data-testid="dp-pair-kind" data-kind={pair.kind}>
                    {pair.kind === 'turn' ? `${focus.type} turns back here: the line comes off, and across it the two lines join.` : `${focus.type}'s two lines join: every metatile that can lie across side ${pair.edge} turns back there.`}
                  </p>
                  <div className="dp-cases__list">
                    {pair.cases.map((c) => {
                      const st = stateAt(focusRun, focusK, c.type), o = offsetsOf(st.perEdge), p = o[c.edge] + c.i;
                      const lit = linesThrough(st, [{ lines: [Math.min(p, st.mate[p]), Math.min(p + 1, st.mate[p + 1])] }]);
                      return (
                        <figure key={`${c.type}.${c.edge}`} className="dp-case" data-testid="dp-case" data-type={c.type} data-side={c.edge} data-turn={c.turn ? 'yes' : 'no'}>
                          <TileSvg tile={drawnOf(st)} lit={lit} label={`${c.type}, side ${c.edge}`}>
                            <PairMarks state={st} pairs={[{ edge: c.edge, i: c.i, kind: 'join', lines: [0, 0], cases: [] }]} />
                          </TileSvg>
                          <figcaption><TypeIcon type={c.type} size={12} /> {c.type}, side {c.edge}{c.turn ? ', turns' : ''}</figcaption>
                        </figure>
                      );
                    })}
                  </div>
                </>
              ) : arc ? (
                <>
                  <div className="cl-pathpick">
                    <button type="button" data-testid="dp-pair-prev" disabled={pick === 0} onClick={() => setPairIndex(pick - 1)}>◀</button>
                    <span data-testid="dp-pair" data-index={pick} data-of={focusCorners.length}>corner arc {pick + 1} of {num(focusCorners.length)}: corner {arc.corner}, crossings {arc.at[0]} and {arc.at[1]}</span>
                    <button type="button" data-testid="dp-pair-next" disabled={pick + 1 >= focusCorners.length} onClick={() => setPairIndex(pick + 1)}>▶</button>
                  </div>
                  <p className="dp-cases__lead" data-testid="dp-pair-kind" data-kind="corner">
                    Corner {arc.corner}: its arc and the arcs of the two supertiles round the vertex close a circle.
                  </p>
                  <div className="dp-cases__list">
                    {arc.cases.map((c, n) => (
                      <figure key={n} className="dp-case dp-case--corner" data-testid="dp-case" data-config={c.config.map((y) => `${y.type}.${y.corner}`).join(' ')}>
                        <div className="dp-case__tiles">
                          {c.config.map((y, i) => {
                            if (i === c.me) return null;
                            const st = stateAt(focusRun, focusK, y.type), [p, q] = c.at[i];
                            const lit = linesThrough(st, [{ lines: [Math.min(p, st.mate[p]), Math.min(q, st.mate[q])] }]);
                            return (
                              <figure key={i} className="dp-case__tile" data-testid="dp-case-tile" data-type={y.type} data-corner={y.corner}>
                                <TileSvg tile={drawnOf(st)} lit={lit} label={`${y.type}, corner ${y.corner}`}>
                                  <CornerMarks state={st} arcs={[[p, q]]} />
                                </TileSvg>
                                <figcaption><TypeIcon type={y.type} size={12} /> {y.type}, corner {y.corner}</figcaption>
                              </figure>
                            );
                          })}
                        </div>
                      </figure>
                    ))}
                  </div>
                </>
              ) : <p className="cl-note" data-testid="dp-no-pairs">No pair comes off this metatile in the next step.</p>}
            </div>
          </div>
          <div className="cl-pathpick dp-sides" role="group" aria-label="Side to inspect">
            <span>Side</span>
            {[0, 1, 2, 3, 4, 5].map((j) => <button key={j} type="button" data-testid={`dp-side-${j}`} aria-pressed={side === j} onClick={() => setSide(side === j ? null : j)}>{j}</button>)}
            {side === null ? <span className="cl-note">tap a side of the hexagon to see everything that can lie across it</span> : null}
          </div>
          {side !== null && focusAll ? <EdgeInspector state={focusAll} type={focus.type} side={side} /> : null}
        </section>
      ) : null}


      <section className="dp-board" data-testid="dp-board" data-iteration={Number.isFinite(boardStep.iteration) ? boardStep.iteration : 'stable'} data-top={top}>
        <div className="cl-controls">
          <h2>Whole tiling</h2>
          <span className="cl-pair" role="group" aria-label="Metatiles">
            <button type="button" data-testid="dp-view-raw" aria-pressed={!depoked} disabled={rawBuild !== null} onClick={() => { void toRaw(); }}>Raw</button>
            <button type="button" data-testid="dp-view-depoked" aria-pressed={depoked} onClick={() => setDepoked(true)}>Depoked</button>
          </span>
          <button type="button" data-testid="dp-corners" aria-pressed={corners} disabled={!depoked} title="Take the circles round supertile vertices off as well" onClick={() => setCorners(!corners)}>Corner circles removed</button>
          <ZoomToggles plain={plain} straight={straight} onPlain={setPlain} onStraight={setStraight} />
          <button type="button" data-testid="dp-board-reset" onClick={() => viewRef.current?.reset()}>Reset view</button>
          {rawBuild ? (
            <span className="dp-progress" data-testid="dp-raw-progress" data-level={rawBuild.level} data-done={rawBuild.done}>
              <span>Building the full metatiles: level {rawBuild.level} of {rawBuild.upTo}</span>
              <progress max={rawBuild.upTo * 9} value={(rawBuild.level - 1) * 9 + rawBuild.done} />
              <button type="button" data-testid="dp-raw-cancel" aria-label="Cancel" title="Cancel" onClick={cancelRaw}>✕</button>
            </span>
          ) : null}
          {rawRefused ? <span className="cl-note is-warn" data-testid="dp-raw-refused">Raw needs level {rawRefused.level} in full: {num(rawRefused.crossings)} crossings, more than this page builds ({num(RAW_VIEW_BUDGET)}).</span> : null}
        </div>
        {depoked ? <p className="dp-caveat" data-testid="dp-board-note">{stableNow || !boardFollows ? 'Every supertile is drawn from its stable metatile; the stepper above steps it too.' : `The supertiles of the level in view, up to ${levelName(top)}, are drawn at iteration ${iter}, as in the grid; each zooms out to its parent's stable metatile, so the picture changes at a whole level.`}</p> : null}
        <div className="dp-board__body">
          <MetaCanvas rule={choice.rule} combo={choice.combo} depoke={depoked} depokeStep={boardStep} corners={corners} plain={plain} straight={straight} follow={follow} onFollow={setFollow} viewRef={viewRef} onState={(st) => setBoardTrail(st.trail)} onPlace={setPlace} className="dp-meta" />
          <ClosedPanel rule={choice.rule} combo={choice.combo} levels={closedLevels} waiting={closedWaiting} shapes={shapes} near={near} refs={refs} onClear={() => setPassed(new Set())} />
        </div>
      </section>
      {depoked && boardTrail?.circuit
        ? Number.isFinite(boardStep.iteration)
          ? <p className="dp-circuit" data-testid="dp-circuit" data-kind="part-way">Tile counts are of the stable metatiles: Run to stable, then tap the circuit.</p>
          : <CircuitLine stat={boardTrail.circuit} href={explorerHref(choice, place)} rule={[...choice.rule].map(Number)} combo={choice.combo} />
        : null}
    </div>
  );
}
