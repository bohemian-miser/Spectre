/**
 * Ancestry: a circuit's tiles coloured by how many ways each is built. Over
 * the hierarchies of one height the circuit sits in (`breakdowns/starts.ts`),
 * each tile's address cut to its bottom `depth` levels takes some number of
 * distinct values (`ancestry/ancestry.ts`); that number colours the tile, and
 * hovering a tile lists the commonest of them with how many hierarchies give
 * each. The work is done in a worker (`ancestry/job.ts`).
 * The address holds the circuit, the height and the depth
 * (`?rule=023468&combo=140000001&level=5&tiles=57&height=6&depth=2`);
 * choosing another circuit adds an entry to the browser's history.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { PanZoom } from '../components';
import { idOf, type HexType } from '../core';
import { strandPathD, tileCentre, tilePoints, xformInRoot } from '../lib/hexBoard';
import { boxOfPoints, expandBox, type Box } from '../lib/viewport';
import { cellName, summaryAt, type Depth } from './ancestry/ancestry';
import type { Reply, Request, Stage } from './ancestry/job';
import { readState, writeState } from './ancestry/address';
import { walkerOf } from './breakdowns/lift';
import { placedIn } from './breakdowns/starts';
import { MOST_ABOVE, stackOf } from './hierarchies/stacks';
import { run } from './repeats/repeatsJob';
import { ComboPicker, type ComboChoice } from './shapes/ComboPicker';
import '../styles/shapes.css';
import '../styles/ancestry.css';

const LEVELS = [2, 3, 4, 5, 6, 7];
/** Colour steps of the scale, lightest first (`ancestry.css`). */
const STEPS = 7;
/** Short addresses listed for the tile hovered. */
const LISTED = 8;

const count = (n: number): string => n.toLocaleString('en-US');
const plural = (n: number, one: string, many = `${one}s`): string => `${count(n)} ${n === 1 ? one : many}`;
const sameCombo = (a: ComboChoice, b: ComboChoice): boolean => a.subset.join('') === b.subset.join('') && a.combo === b.combo;

interface Asked extends ComboChoice { readonly tiles: number }

interface Result { readonly leaf: HexType; readonly entry: number; readonly drawn: string; readonly tileOf: readonly number[]; readonly depths: readonly (readonly Depth[])[] }

interface Job {
  /** The circuit and height asked for: what is shown belongs to them only. */
  readonly of: Asked | null;
  readonly height: number | null;
  readonly phase: 'none' | 'working' | 'done' | 'error';
  readonly progress: { readonly stage: Stage; readonly step: number; readonly of: number } | null;
  readonly stacks: { readonly lowest: number; readonly height: number; readonly total: number; readonly sampled: number; readonly alike: number } | null;
  readonly result: Result | null;
  readonly error: string | null;
}

const emptyJob = (of: Asked | null, height: number | null): Job => ({ of, height, phase: of ? 'working' : 'none', progress: null, stacks: null, result: null, error: null });

/** The worker for one circuit at one height; a new one when either changes. */
function useJob(asked: Asked | null, height: number | null): Job {
  const [job, setJob] = useState<Job>(() => emptyJob(asked, height));
  useEffect(() => {
    setJob(emptyJob(asked, height));
    if (!asked) return;
    const w = new Worker(new URL('./ancestry/ancestry.worker.ts', import.meta.url), { type: 'module' });
    let live = true;
    w.onmessage = (e: MessageEvent<Reply>) => {
      if (!live) return;
      const r = e.data;
      setJob((j) => {
        switch (r.type) {
          case 'progress': return { ...j, progress: r };
          case 'stacks': return { ...j, stacks: r };
          case 'result': return { ...j, phase: 'done', result: r };
          case 'error': return { ...j, phase: 'error', error: r.error };
        }
      });
    };
    w.onerror = (e) => { if (live) setJob((j) => ({ ...j, phase: 'error', error: e.message })); };
    w.postMessage({ subset: asked.subset, combo: asked.combo, level: asked.level, tiles: asked.tiles, height } satisfies Request);
    return () => { live = false; w.terminate(); };
  }, [asked, height]);
  // until the effect has run, the job held is the last circuit's
  return job.of === asked && job.height === height ? job : emptyJob(asked, height);
}

interface Picture {
  /** Per tile: its outline as polygon points. */
  readonly tiles: readonly string[];
  readonly strand: string;
  readonly box: Box;
}

function pictureOf(asked: Asked, r: Result): Picture {
  const walker = walkerOf(asked.subset, asked.combo);
  const stack = stackOf(r.drawn)!;
  const states = placedIn(walker, { address: { leaf: r.leaf, path: [] }, entry: r.entry }, stack, asked.tiles + 1).states.slice(0, asked.tiles);
  const world = { root: stack.length ? stack[stack.length - 1].parent : r.leaf, level: stack.length, startId: '' };
  const xforms = states.map((st) => xformInRoot(world, idOf(st.address)));
  const tiles: string[] = [];
  r.tileOf.forEach((t, i) => { if (tiles[t] === undefined) tiles[t] = tilePoints(xforms[i]); });
  const steps = states.map((st, i) => ({ type: st.address.leaf, entry: st.entry, exit: walker.exits[st.address.leaf][st.entry], xform: xforms[i] }));
  return { tiles, strand: strandPathD(steps, walker.subset), box: expandBox(boxOfPoints(xforms.map(tileCentre)), 1.2) };
}

/** The colour step of a count between `min` and `max`, on a log scale; the middle step when they are one. */
function stepOf(c: number, min: number, max: number): number {
  if (max <= min) return (STEPS - 1) >> 1;
  return Math.round(((STEPS - 1) * Math.log(c / min)) / Math.log(max / min));
}

const FOLD: Record<number, string> = { 2: 'twofold', 3: 'threefold', 4: 'fourfold', 6: 'sixfold' };

const shortName = (cells: readonly number[]): string => cells.map(cellName).join(' · ');

export default function AncestryPage(): JSX.Element {
  const first = useMemo(() => readState(typeof location === 'undefined' ? '' : location.search), []);
  const [choice, setChoice] = useState<ComboChoice>(() => ({ subset: [...first.rule].map(Number), combo: first.combo, level: first.level }));
  const [tiles, setTiles] = useState<number | null>(first.tiles);
  const [height, setHeight] = useState<number | null>(first.height);
  const [depth, setDepth] = useState(first.depth);
  const [hover, setHover] = useState<number | null>(null);
  const [found, setFound] = useState<{ of: ComboChoice | null; lengths: number[]; done: boolean }>({ of: null, lengths: [], done: false });
  /** Set when the combination or its level was changed here: the circuit is then taken from the list once it is whole. */
  const choosing = useRef(false);
  const asked = useMemo((): Asked | null => (tiles === null ? null : { ...choice, tiles }), [choice, tiles]);
  const job = useJob(asked, height);

  // the circuit lengths of the combination chosen, as they are found
  useEffect(() => {
    setFound({ of: choice, lengths: [], done: false });
    const listing = run({ type: 'list', choice }, (r) => {
      if (r.type === 'hit') setFound((f) => (f.lengths.includes(r.length) ? f : { ...f, lengths: [...f.lengths, r.length].sort((a, b) => a - b) }));
      else setFound((f) => ({ ...f, done: true }));
    });
    return () => listing.cancel();
  }, [choice]);

  const circuitChosen = (t: number | null): void => { setTiles(t); setHeight(null); setHover(null); };
  useEffect(() => {
    if (found.of !== choice || !found.done || !choosing.current) return;
    choosing.current = false;
    if (tiles === null || !found.lengths.includes(tiles)) circuitChosen(found.lengths[0] ?? null);
  }, [found, tiles, choice]);
  const comboChosen = (c: ComboChoice): void => {
    if (sameCombo(c, choice) && c.level === choice.level) return;
    choosing.current = true;
    if (!sameCombo(c, choice)) circuitChosen(null);
    setChoice(c);
  };

  const high = job.stacks?.height ?? null;
  const lowest = job.stacks?.lowest ?? null;
  // a depth above the height is held to it once the height is known
  useEffect(() => { if (high !== null && depth > high) setDepth(high); }, [high, depth]);
  const shownDepth = high === null ? depth : Math.min(depth, high);

  // the address: a new history entry for a new circuit, the same entry otherwise
  const written = useRef<string | null>(null);
  const popped = useRef(false);
  useEffect(() => {
    if (!asked) return;
    const circuit = `${asked.subset.join('')} ${asked.combo} ${asked.tiles}`;
    const url = `${location.pathname}?${writeState({ rule: asked.subset.join(''), combo: asked.combo, level: asked.level, tiles: asked.tiles, height, depth })}`;
    if (written.current !== null && written.current !== circuit && !popped.current) history.pushState(null, '', url);
    else history.replaceState(null, '', url);
    written.current = circuit;
    popped.current = false;
  }, [asked, height, depth]);
  useEffect(() => {
    const back = (): void => {
      const s = readState(location.search);
      popped.current = true;
      choosing.current = false;
      setChoice((was) => { const c = { subset: [...s.rule].map(Number), combo: s.combo, level: s.level }; return sameCombo(was, c) && was.level === c.level ? was : c; });
      setTiles(s.tiles); setHeight(s.height); setDepth(s.depth); setHover(null);
    };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);

  const result = job.result;
  const picture = useMemo(() => (asked && result ? pictureOf(asked, result) : null), [asked, result]);
  const summary = useMemo(() => (result ? summaryAt(result.depths, shownDepth) : null), [result, shownDepth]);
  const counted = job.stacks?.sampled ?? 0;
  const total = job.stacks?.total ?? 0;
  const alike = job.stacks?.alike ?? 1;
  const hovered = result && hover !== null && hover < result.depths.length ? result.depths[hover][shownDepth - 1] : null;
  const progressText = job.progress ? `${job.progress.stage} ${count(job.progress.step)} of ${count(job.progress.of)}` : 'finding the circuit';

  return (
    <div className="shapes-page an" data-testid="ancestry-page">
      <h1>Ancestry</h1>
      <ComboPicker
        key={`${choice.subset.join('')}-${choice.combo}-${choice.level}`}
        busy={false}
        onAdd={comboChosen}
        levels={LEVELS}
        verb="Find circuits of"
        count={false}
        initialRule={choice.subset.join('')}
        initialCombo={choice.combo}
        initialLevel={choice.level}
      />
      <div className="an-row" data-testid="an-circuits" data-combo={choice.combo} data-done={found.of === choice && found.done}>
        <span className="shapes-note">circuits up to level {choice.level}{found.done ? '' : ' …'}</span>
        <span className="length-chips">
          {found.lengths.map((t) => (
            <button key={t} type="button" className={`length-chip${t === tiles ? ' is-active' : ''}`} aria-pressed={t === tiles} data-tiles={t} onClick={() => { if (t !== tiles) circuitChosen(t); }}>{count(t)}</button>
          ))}
        </span>
        {found.done && !found.lengths.length && <span className="shapes-note">none</span>}
      </div>

      {asked && (
        <div className="an-row" data-testid="an-controls">
          <span className="an-switch" role="group" aria-label="Height" data-testid="an-heights">
            {lowest === null ? <span className="shapes-note">height …</span> : Array.from({ length: MOST_ABOVE + 1 }, (_, i) => lowest + i).map((h) => (
              <button key={h} type="button" aria-pressed={h === high} onClick={() => { if (h !== high) { setHeight(h); setHover(null); } }} data-testid={`an-height-${h}`}>{plural(h, 'level')}</button>
            ))}
          </span>
          <label className="an-depth">
            depth
            <input type="range" min={1} max={high ?? Math.max(depth, 1)} step={1} value={shownDepth} disabled={high === null} onChange={(e) => setDepth(Number(e.target.value))} data-testid="an-depth" aria-label="Depth" />
            <b data-testid="an-depth-value">{shownDepth}</b>
            {high !== null && <span className="shapes-note">of {high}</span>}
          </label>
          {job.phase === 'working' && <span className="shapes-note" data-testid="an-progress">{progressText} …</span>}
          {job.error && <span className="error" data-testid="an-error">{job.error}</span>}
        </div>
      )}

      {asked && picture && result && summary && (
        <>
          <PanZoom className="an-picture" fitBounds={picture.box} fitKey={`${asked.combo}/${asked.tiles}/${high}`} padding={0.03} maxScale={200} showControls ariaLabel="The circuit: wheel or pinch to zoom, drag to pan">
            {(api) => {
              const k = api.camera.scale || 1;
              return (
                <svg data-testid="an-picture" style={{ ['--an-strand' as string]: Math.min(0.3, Math.max(0.08, 2 / k)), ['--an-edge' as string]: Math.max(0.02, 0.8 / k) }} onPointerLeave={() => setHover(null)}>
                  <g transform={`translate(${api.camera.x} ${api.camera.y}) scale(${k})`}>
                    {picture.tiles.map((pts, t) => {
                      const c = result.depths[t][shownDepth - 1].count;
                      const s = stepOf(c, summary.min, summary.max);
                      return <polygon key={t} points={pts} className={`an-tile an-s${s}${t === hover ? ' is-on' : ''}`} data-tile={t} data-count={c} data-step={s} onPointerEnter={() => setHover(t)} onClick={() => setHover(t)} />;
                    })}
                    <path d={picture.strand} className="an-strand an-strand--under" />
                    <path d={picture.strand} className="an-strand" />
                  </g>
                </svg>
              );
            }}
          </PanZoom>
          <div className="an-row">
            <span className="an-legend" data-testid="an-legend">
              <span data-testid="an-legend-min">{count(summary.min)}</span>
              {summary.min === summary.max ? <i aria-hidden="true"><b className={`an-s${stepOf(summary.min, summary.min, summary.max)}`} /></i> : (
                <>
                  <i aria-hidden="true">{Array.from({ length: STEPS }, (_, s) => <b key={s} className={`an-s${s}`} />)}</i>
                  <span data-testid="an-legend-max">{count(summary.max)}</span>
                </>
              )}
            </span>
            <p className="an-summary" data-testid="an-summary" data-total={total} data-alike={alike} data-counted={counted} data-min={summary.min} data-median={summary.median} data-max={summary.max} data-depth={shownDepth}>
              <b data-testid="an-placements">{count(total / alike)}</b> {total / alike === 1 ? 'placement' : 'placements'}
              {alike > 1 ? <> × {count(alike)} start tiles, {FOLD[alike] ?? `${count(alike)}-fold`}: {plural(total, 'hierarchy', 'hierarchies')}</> : null}
              {' '}{plural(high!, 'level')} high
              {counted < total ? <>, counted over a sample of {plural(counted, 'hierarchy', 'hierarchies')}</> : null}
              {' · '}depth {shownDepth}: min {count(summary.min)}, median {count(summary.median)}, max {count(summary.max)}
              {summary.min === summary.max ? (shownDepth === high ? ', flat: one address per hierarchy' : ', flat') : ''}
            </p>
          </div>
          <div className="an-hover" data-testid="an-hover" data-tile={hover ?? ''}>
            {hovered ? (
              <>
                <span>tile {count(hover! + 1)}: <b data-testid="an-hover-count">{count(hovered.count)}</b> {hovered.count === 1 ? 'address' : 'addresses'}</span>
                <ul data-testid="an-hover-list">
                  {hovered.top.slice(0, LISTED).map((s) => <li key={shortName(s.cells)} data-hierarchies={s.hierarchies}>{shortName(s.cells)}: {count(s.hierarchies)}</li>)}
                  {hovered.rest > 0 && <li className="shapes-note" data-hierarchies={hovered.rest}>{count(hovered.count - Math.min(LISTED, hovered.top.length))} more: {count(hovered.rest)}</li>}
                </ul>
              </>
            ) : <span className="shapes-note">hover a tile</span>}
          </div>
        </>
      )}
    </div>
  );
}

