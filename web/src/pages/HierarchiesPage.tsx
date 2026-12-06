/**
 * Hierarchies: every stack of supertiles of one height that a circuit of the
 * hexagon tiling can sit in, counted, and what each gives when one or two
 * layers are forgotten from the bottom (`hierarchies/outcomes.ts`): the ring
 * of supertiles left, and the circuits that run through those supertiles
 * one or two levels up. Each thing that comes out is shown once with how
 * many hierarchies give it. A strand that leaves the top supertile is not
 * known at that height and is counted apart, next to the way one level up.
 * One hierarchy is drawn in three columns: the circuit on its tiles, the
 * stack of its address from the tile up (`hierarchies/Choosers.tsx`), and
 * the circuit the same stack makes with its bottom one or two levels
 * dropped, the level-1 or level-2 supertile as the tile (`shiftedOf`).
 * The search fixes the circuit's first tile, so a circuit that turns onto
 * itself is found from several of its tiles (`startTiles`): counts are shown
 * as placements, the hierarchies over that number.
 * Below, folded away, the ancestor stacks of the hierarchies worked out
 * are drawn as on the Circuit walker (`walker/AncestorFlow.tsx`), with the
 * hierarchy shown marked; a line or a dot clicked shows a hierarchy through it.
 * The address holds the circuit, the height, the hierarchy and the view
 * (`?rule=023468&combo=140000001&level=5&tiles=57&height=6&h=8381…&layers=1`);
 * choosing another circuit adds an entry to the browser's history.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PanZoom } from '../components';
import { addressFromId, circuitHueColor, idOf, type HexType, type Link, type StrandState } from '../core';
import { navHref, navItem } from '../lib/siteNav';
import type { Box } from '../lib/viewport';
import { strandFrom, walkerOf, type Walker } from './breakdowns/lift';
import { forget, placedIn, startTiles, type Visit } from './breakdowns/starts';
import { NestedStack, Stepper, spelt } from './hierarchies/Choosers';
import { circuitThumb, originalOf, shiftedOf, type Original, type Shifted } from './hierarchies/drawing';
import type { Place, Reply, Request, Row, Thing } from './hierarchies/job';
import { CAP, baseOf, resultsOf, type Result, type WalkProgress } from './hierarchies/outcomes';
import { MOST_ABOVE, readState, span, stackOf, through, writeState, type PageState } from './hierarchies/stacks';
import { addressHref } from './repeats/addressMachine';
import { MACHINE_LABEL } from './repeats/machine';
import { run } from './repeats/repeatsJob';
import { ComboPicker, type ComboChoice } from './shapes/ComboPicker';
import { StackFlow, type FlowGroup } from './walker/AncestorFlow';
import '../styles/shapes.css';
import '../styles/hierarchies.css';

const LEVELS = [2, 3, 4, 5, 6, 7];
/** Hierarchies whose results are worked out before the page waits to be asked for the rest. */
const SAMPLE = 3000;

const count = (n: number): string => n.toLocaleString('en-US');
const plural = (n: number, one: string, many = `${one}s`): string => `${count(n)} ${n === 1 ? one : many}`;
const base = (): string => import.meta.env.BASE_URL;

interface Asked extends ComboChoice { readonly tiles: number }
const sameCombo = (a: ComboChoice, b: ComboChoice): boolean => a.subset.join('') === b.subset.join('') && a.combo === b.combo;

type Phase = 'none' | 'finding' | 'walking' | 'working' | 'idle' | 'stopped' | 'error';

interface Job {
  readonly phase: Phase;
  readonly error: string | null;
  readonly circuit: { readonly leaf: HexType; readonly entry: number; readonly found: Place } | null;
  readonly progress: WalkProgress | null;
  readonly stacks: { readonly texts: readonly string[]; readonly lowest: number; readonly height: number } | null;
  /** Rows by place in the list, and the things met; both grow in place, `version` with them. */
  readonly rows: Map<number, Row>;
  readonly things: Map<string, Thing>;
  readonly version: number;
}

const emptyJob = (phase: Phase): Job => ({ phase, error: null, circuit: null, progress: null, stacks: null, rows: new Map(), things: new Map(), version: 0 });

/** The worker for one circuit at one height, and what it has sent. `again` starts it over. */
function useJob(asked: Asked | null, height: number | null): { job: Job; send(r: Request): void; again(): void } {
  const [job, setJob] = useState<Job>(() => emptyJob(asked ? 'finding' : 'none'));
  const [turn, setTurn] = useState(0);
  const worker = useRef<Worker | null>(null);
  useEffect(() => {
    if (!asked) { setJob(emptyJob('none')); return; }
    const rows = new Map<number, Row>(), things = new Map<string, Thing>();
    setJob({ ...emptyJob('finding'), rows, things });
    const w = new Worker(new URL('./hierarchies/hierarchies.worker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    w.onmessage = (e: MessageEvent<Reply>) => {
      if (worker.current !== w) return;
      const r = e.data;
      if (r.type === 'rows') {
        for (const row of r.rows) rows.set(row.at, row);
        for (const t of r.things) things.set(t.key, t);
      }
      setJob((j) => {
        switch (r.type) {
          case 'circuit': return { ...j, circuit: r, phase: 'walking' };
          case 'progress': return { ...j, progress: r };
          case 'stacks': return { ...j, stacks: r, phase: 'working' };
          case 'rows': return { ...j, version: j.version + 1 };
          case 'idle': return { ...j, phase: r.stopped ? 'stopped' : 'idle' };
          case 'error': return { ...j, phase: 'error', error: r.error };
        }
      });
    };
    w.onerror = (e) => setJob((j) => ({ ...j, phase: 'error', error: e.message }));
    w.postMessage({ type: 'open', subset: asked.subset, combo: asked.combo, level: asked.level, tiles: asked.tiles, height, sample: SAMPLE } satisfies Request);
    return () => { w.terminate(); if (worker.current === w) worker.current = null; };
  }, [asked, height, turn]);
  const send = useCallback((r: Request) => {
    worker.current?.postMessage(r);
    if (r.type === 'more') setJob((j) => ({ ...j, phase: 'working' }));
  }, []);
  const again = useCallback(() => setTurn((t) => t + 1), []);
  return { job, send, again };
}

type Kind = Thing['kind'];

/** What a thing is called. */
function nameOf(kind: Kind, size: number): string {
  if (kind === 'circuit') return plural(size, 'tile');
  if (kind === 'open') return 'leaves the top supertile';
  if (kind === 'cap') return `over ${count(CAP)} tiles`;
  return 'leaves the top supertile';
}

/** A colour per circuit, by its place among the circuits met, shortest first; strands that do not close get the muted tone. */
function tonesOf(circuits: readonly (readonly [key: string, size: number])[]): (key: string) => string {
  const keys = [...new Map(circuits).entries()].sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1)).map(([key]) => key);
  const at = new Map(keys.map((key, i) => [key, i]));
  return (key) => (at.has(key) ? circuitHueColor(at.get(key)!) : 'var(--muted)');
}

interface Tally {
  /** Hierarchies with results worked out. */
  readonly worked: number;
  /** The circuits (and strands past the cap) the strands through the base tile give, each with the hierarchies that give it, most first. */
  readonly strands: readonly (readonly [key: string, hierarchies: number])[];
  /** Hierarchies with a strand through the base tile that leaves the top supertile. */
  readonly open: number;
  /** Hierarchies that give more than one thing, counted on each, and the counts beyond their first. */
  readonly multi: number;
  readonly extra: number;
}

/** What the rows worked out give with `layers` forgotten (`resultsOf`): each hierarchy counted once for each thing it gives. */
function tallyOf(rows: ReadonlyMap<number, Row>, layers: 1 | 2): Tally {
  const strands = new Map<string, number>();
  let open = 0, multi = 0, extra = 0;
  for (const row of rows.values()) {
    const keys = row.parts[layers - 1].results;
    if (keys.length > 1) { multi++; extra += keys.length - 1; }
    for (const key of keys) {
      if (key === 'open') open++;
      else strands.set(key, (strands.get(key) ?? 0) + 1);
    }
  }
  const most = (m: Map<string, number>): [string, number][] => [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return { worked: rows.size, strands: most(strands), open, multi, extra };
}

/** The places of the rows that give `key` with `layers` forgotten, in order. */
function havingOf(rows: ReadonlyMap<number, Row>, layers: 1 | 2, key: string): number[] {
  const out: number[] = [];
  for (const row of rows.values()) if (row.parts[layers - 1].results.includes(key)) out.push(row.at);
  return out.sort((a, b) => a - b);
}

/** How many rows of the stack two hierarchies of one height differ in: a row is a level's type and its slot one level up. */
function rowsApart(a: string, b: string): number {
  let n = 0;
  for (let k = 0; k * 2 < a.length; k++) if (a[2 * k] !== b[2 * k] || a[2 * k + 1] !== b[2 * k + 1]) n++;
  return n;
}

const boxView = (b: Box): string => `${b.min.x} ${b.min.y} ${b.max.x - b.min.x} ${b.max.y - b.min.y}`;

function MachineLink({ subset, combo, place, tiles }: { subset: readonly number[]; combo: string; place: Place; tiles: number }): JSX.Element | null {
  const [href, setHref] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setHref(null);
    addressHref(subset, combo, place, tiles).then((h) => { if (live) setHref(h); }, () => undefined);
    return () => { live = false; };
  }, [subset, combo, place, tiles]);
  return href ? <a href={href} target="_blank" rel="noreferrer" data-testid="hy-address">{MACHINE_LABEL.address}</a> : null;
}

function repeatsHref(c: { subset: readonly number[]; combo: string }, level: number, tiles: number): string {
  const q = new URLSearchParams({ rule: c.subset.join(''), combo: c.combo, level: String(Math.max(2, Math.min(7, level))), tiles: String(tiles) });
  return `${navHref(navItem('repeats')!, base())}?${q}`;
}

function Card(props: { thing: Thing; hierarchies: number; worked: number; on: boolean; asked: Asked; tone: string; onPick(): void }): JSX.Element {
  const { thing, hierarchies, on, asked } = props;

  return (
    <div className={`hy-card is-${thing.kind}${on ? ' is-on' : ''}`} style={{ ['--tone' as string]: props.tone }} data-testid="hy-card" data-key={thing.key} data-kind={thing.kind} data-hierarchies={hierarchies}>
      <button type="button" className="hy-card__pick" aria-pressed={on} onClick={props.onPick}>
        {thing.thumb ? (
          <svg className="hy-thumb" viewBox={boxView(thing.thumb.box)} aria-hidden="true"><path d={thing.thumb.d} style={{ strokeWidth: Math.max(0.25, thing.thumb.width / 110) }} /></svg>
        ) : <span className="hy-thumb is-none" aria-hidden="true">…</span>}
        <span className="hy-card__name">{nameOf(thing.kind, thing.size)}</span>
        <span className="hy-card__n"><b>{count(hierarchies)}</b> {hierarchies === 1 ? 'hierarchy' : 'hierarchies'}</span>
        <span className="hy-card__bar"><i style={{ width: `${(100 * hierarchies) / Math.max(1, props.worked)}%` }} /></span>
      </button>
      {thing.kind === 'circuit' && thing.place && (
        <span className="hy-card__links">
          <a href={repeatsHref(asked, thing.place.level, thing.size)} data-testid="hy-repeats">repeats</a>
          <MachineLink subset={asked.subset} combo={asked.combo} place={thing.place} tiles={thing.size} />
        </span>
      )}
    </div>
  );
}

interface Part { readonly visits: readonly Visit[]; readonly original: Original; readonly results: readonly Result[] }

/** The circuit in one hierarchy with `layers` forgotten; `part` is null when the hierarchy has fewer levels than that. */
function drawn(walker: Walker, first: StrandState, text: string, tiles: number, layers: number): { place: Place; states: readonly StrandState[]; part: Part | null } | null {
  const stack = stackOf(text);
  if (!stack) return null;
  const strand = placedIn(walker, first, stack, tiles + 1);
  if (strand.end !== 'circuit') return null;
  const states = strand.states;
  const a = states[0].address;
  const place = { root: stack.length ? stack[stack.length - 1].parent : a.leaf, id: idOf(a), entry: first.entry, level: stack.length };
  if (layers > stack.length) return { place, states, part: null };
  const { visits } = forget(walker, states, layers);
  const base = baseOf(first.address.leaf, text, layers);
  return { place, states, part: { visits, original: originalOf(walker, states, layers, visits), results: base ? resultsOf(walker, base, layers) : [] } };
}

function OriginalPicture({ original, fitKey }: { original: Original; fitKey: string }): JSX.Element {
  return (
    <PanZoom className="hy-picture" fitBounds={original.box} fitKey={fitKey} padding={0.02} maxScale={200} showControls ariaLabel="The circuit: wheel or pinch to zoom, drag to pan">
      {(api) => {
        const k = api.camera.scale || 1;
        return (
          <svg data-testid="hy-picture" style={{ ['--hy-strand' as string]: Math.min(0.5, Math.max(0.2, 2.2 / k)), ['--hy-edge' as string]: Math.max(0.09, 1.6 / k) }}>
            <g transform={`translate(${api.camera.x} ${api.camera.y}) scale(${k})`}>
              <path d={original.boundary} className="hy-faint" data-testid="hy-picture-supertiles" />
              <path d={original.strand} className="hy-strand" />
            </g>
          </svg>
        );
      }}
    </PanZoom>
  );
}

/** The circuit the stack shifted down makes, at tile scale: the supertiles the circuit ran through are tiles here, filled. */
function ShiftedPicture({ shifted, fitKey, tone }: { shifted: Shifted; fitKey: string; tone(key: string): string }): JSX.Element {
  const keys = shifted.strands.map((x) => x.key).join(' ');
  return (
    <PanZoom className="hy-picture" fitBounds={shifted.box} fitKey={`${fitKey}/${keys}`} padding={0.02} maxScale={200} showControls ariaLabel="The circuits the stack makes with its bottom dropped: wheel or pinch to zoom, drag to pan">
      {(api) => {
        const k = api.camera.scale || 1;
        return (
          <svg data-testid="hy-shifted" data-key={shifted.strands[0].key} data-keys={keys} data-tiles={shifted.strands[0].tiles} style={{ ['--hy-strand' as string]: Math.min(0.5, Math.max(0.2, 2.2 / k)), ['--hy-edge' as string]: Math.max(0.09, 1.6 / k), ['--tone' as string]: tone(shifted.strands[0].key) }}>
            <g transform={`translate(${api.camera.x} ${api.camera.y}) scale(${k})`}>
              {shifted.levels.map((l) => <path key={l.level} d={l.d} className="hy-level-line" data-testid="hy-shifted-level" data-level={l.level} />)}
              <path d={shifted.ring} className="hy-faint" data-testid="hy-shifted-ring" />
              <path d={shifted.base} className="hy-base-tile" data-testid="hy-shifted-base" />
              {shifted.strands.map((x) => <path key={x.key} d={x.d} className="hy-strand hy-shifted__strand" style={{ stroke: tone(x.key) }} data-key={x.key} />)}
            </g>
          </svg>
        );
      }}
    </PanZoom>
  );
}

export default function HierarchiesPage(): JSX.Element {
  const first = useMemo(() => readState(typeof location === 'undefined' ? '' : location.search), []);
  const [choice, setChoice] = useState<ComboChoice>(() => ({ subset: [...first.rule].map(Number), combo: first.combo, level: first.level }));
  const [tiles, setTiles] = useState<number | null>(first.tiles);
  const [height, setHeight] = useState<number | null>(first.height);
  const [sel, setSel] = useState(first.stack);
  const [layers, setLayers] = useState<1 | 2>(first.layers);
  const [pick, setPick] = useState<string | null>(first.pick);
  const [colour, setColour] = useState(first.colour);
  const [all, setAll] = useState(first.all);
  const [found, setFound] = useState<{ of: ComboChoice | null; lengths: number[]; done: boolean }>({ of: null, lengths: [], done: false });
  /** Set when the combination or its level was changed here: the circuit is then taken from the list once it is whole. */
  const choosing = useRef(false);
  const asked = useMemo((): Asked | null => (tiles === null ? null : { ...choice, tiles }), [choice, tiles]);
  const { job, send, again } = useJob(asked, height);

  // the circuit lengths of the combination chosen, as they are found
  useEffect(() => {
    setFound({ of: choice, lengths: [], done: false });
    const listing = run({ type: 'list', choice }, (r) => {
      if (r.type === 'hit') setFound((f) => (f.lengths.includes(r.length) ? f : { ...f, lengths: [...f.lengths, r.length].sort((a, b) => a - b) }));
      else setFound((f) => ({ ...f, done: true }));
    });
    return () => listing.cancel();
  }, [choice]);

  const circuitChosen = (t: number | null): void => {
    setTiles(t);
    setHeight(null);
    setSel('');
    setPick(null);
  };
  // a combination chosen in the picker shows its smallest circuit, unless the circuit shown is one of its own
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

  const texts = job.stacks?.texts ?? null;
  const at = useMemo(() => {
    if (!texts?.length) return 0;
    const [from, to] = span(texts, sel.slice(0, texts[0].length));
    return from < to ? from : 0;
  }, [texts, sel]);
  const text = texts?.[at] ?? null;
  // the selection follows the hierarchy shown, so it carries over to another height
  useEffect(() => { if (text !== null) setSel(text); }, [text]);
  const walker = useMemo(() => (asked ? walkerOf(asked.subset, asked.combo) : null), [asked]);

  // the address: a new history entry for a new circuit, the same entry otherwise
  const written = useRef<string | null>(null);
  const popped = useRef(false);
  useEffect(() => {
    if (!asked) return;
    const state: PageState = { rule: asked.subset.join(''), combo: asked.combo, level: asked.level, tiles: asked.tiles, height, stack: text ?? sel, layers, pick, colour, all };
    const circuit = `${state.rule} ${state.combo} ${state.tiles}`;
    const url = `${location.pathname}?${writeState(state)}`;
    if (written.current !== null && written.current !== circuit && !popped.current) history.pushState(null, '', url);
    else history.replaceState(null, '', url);
    written.current = circuit;
    popped.current = false;
  }, [asked, height, text, sel, layers, pick, colour, all]);
  useEffect(() => {
    const back = (): void => {
      const s = readState(location.search);
      popped.current = true;
      choosing.current = false;
      setChoice((was) => { const c = { subset: [...s.rule].map(Number), combo: s.combo, level: s.level }; return sameCombo(was, c) && was.level === c.level ? was : c; });
      setTiles(s.tiles); setHeight(s.height); setSel(s.stack); setLayers(s.layers); setPick(s.pick); setColour(s.colour); setAll(s.all);
    };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);

  const tally = useMemo(() => tallyOf(job.rows, layers), [job.rows, job.version, layers]); // eslint-disable-line react-hooks/exhaustive-deps
  const having = useMemo(() => (pick ? havingOf(job.rows, layers, pick) : []), [job.rows, job.version, layers, pick]); // eslint-disable-line react-hooks/exhaustive-deps
  const everyone = useMemo(() => Array.from({ length: texts?.length ?? 0 }, (_, i) => i), [texts]);

  const circuit = job.circuit;
  const shown = useMemo(
    () => (walker && asked && circuit && text !== null ? drawn(walker, { address: { leaf: circuit.leaf, path: [] }, entry: circuit.entry }, text, asked.tiles, layers) : null),
    [walker, asked, circuit, text, layers],
  );
  const part = shown?.part ?? null;
  /** The circuit as it was found: its picture, and the tiles of it the search finds it from. */
  const own = useMemo(() => {
    if (!walker || !asked || !circuit) return null;
    const strand = strandFrom(walker, { address: addressFromId(circuit.found.root, circuit.found.id), entry: circuit.found.entry }, asked.tiles + 1);
    return strand?.end === 'circuit' ? { thumb: circuitThumb(walker, strand.states), starts: startTiles(walker, strand.states) } : null;
  }, [walker, asked, circuit]);
  const starts = own?.starts ?? 1;
  /** Whether the hierarchy drawn gives the thing picked. */
  const results = useMemo(() => part?.results ?? [], [part]);
  const here = !!pick && results.some((r) => r.key === pick);
  /** The circuits shown on the right: the one picked, where this hierarchy gives it, or every one it gives. */
  const drawnResults = useMemo(() => (pick && results.some((r) => r.key === pick) ? results.filter((r) => r.key === pick) : results), [results, pick]);
  const reach = Math.max(0, ...drawnResults.filter((r) => r.end === 'circuit').map((r) => r.reach)) || null;

  const hue = useMemo(
    () => tonesOf([...[...job.things.values()].filter((t) => t.kind === 'circuit').map((t) => [t.key, t.size] as const), ...results.filter((r) => r.end === 'circuit').map((r) => [r.key, r.length] as const)]),
    [job.things, job.version, results], // eslint-disable-line react-hooks/exhaustive-deps
  );
  /** A circuit's colour, the same on its card, in the ancestor stacks and on the right; strands that leave the top are grey. */
  const tone = hue;
  /** What the hierarchy shown gives, drawn on the right. */
  const shifted = useMemo(() => (walker && part && text ? shiftedOf(walker, part.visits, layers, drawnResults, text.length / 2) : null), [walker, part, layers, drawnResults, text]);

  /** The hierarchies worked out, each coloured by the circuit it gives with `layers` forgotten (grey for none), strong when it gives the thing picked; redrawn when the worker rests. */
  const resting = job.phase === 'working' ? -1 : job.version;
  const flow = useMemo(() => {
    if (!texts) return null;
    const picked = new Set(pick ? havingOf(job.rows, layers, pick) : []);
    const stacks: Link[][] = [], of: number[] = [];
    // without every stack asked for, only the picked card's
    const ids = new Map<string, FlowGroup>();
    const keys: string[] = [];
    for (const row of job.rows.values()) {
      const strong = picked.has(row.at);
      if (!all && !strong) continue;
      const gives = row.parts[layers - 1].results;
      const g = { tone: tone(strong && pick ? pick : gives.find((k) => k !== 'open') ?? 'open'), strong };
      const id = `${g.strong ? 1 : 0}${g.tone}`;
      if (!ids.has(id)) ids.set(id, g);
      stacks.push([...stackOf(texts[row.at])!]);
      keys.push(id);
    }
    const order = [...ids.keys()].sort();
    const at = new Map(order.map((id, i) => [id, i]));
    for (const id of keys) of.push(at.get(id)!);
    return { stacks, groups: order.map((id) => ids.get(id)!), groupOf: (i: number) => of[i] };
  }, [texts, job.rows, resting, layers, pick, part, all, colour]); // eslint-disable-line react-hooks/exhaustive-deps
  const goThrough = (want: Map<number, HexType>): void => {
    if (!texts) return;
    const i = through(texts, at, want, new Set(having));
    if (i >= 0) setSel(texts[i]);
  };

  /**
   * Picks or unpicks `key`, and shows a hierarchy that gives it: of those,
   * the one whose stack differs from the one shown in fewest rows, the
   * nearest in the list on a tie, so what decides the result stands out.
   */
  const toggle = (key: string): void => {
    if (pick === key) { setPick(null); return; }
    setPick(key);
    if (!texts || text === null || results.some((r) => r.key === key)) return;
    let best = -1, fewest = Infinity, gap = Infinity;
    for (const i of havingOf(job.rows, layers, key)) {
      const n = rowsApart(texts[i], text), g = Math.abs(i - at);
      if (n < fewest || (n === fewest && g < gap)) { best = i; fewest = n; gap = g; }
    }
    if (best >= 0) setSel(texts[best]);
  };
  const layersChosen = (k: 1 | 2): void => { if (k !== layers) { setLayers(k); setPick(null); } };
  const heightChosen = (h: number): void => { setHeight(h); setPick(null); };

  const busy = job.phase === 'finding' || job.phase === 'walking' || job.phase === 'working';
  const total = texts?.length ?? 0;
  const lowest = job.stacks?.lowest ?? null;
  const high = job.stacks?.height ?? null;
  const pickedThing = pick ? job.things.get(pick) : undefined;
  const pickedName = pickedThing ? nameOf(pickedThing.kind, pickedThing.size) : pick === 'open' ? nameOf('open', 0) : 'this';
  /** The rows every hierarchy listed shares, from the bottom: they do not decide anything. */
  const fixed = useMemo(() => {
    if (!texts?.length) return 0;
    let k = 0;
    while (2 * k < texts[0].length && texts.every((t) => t.slice(2 * k, 2 * k + 2) === texts[0].slice(2 * k, 2 * k + 2))) k++;
    return k;
  }, [texts]);
  const fitKey = asked ? `${asked.combo}/${asked.tiles}/${text}/${layers}` : '';
  const up = lowest !== null && high !== null && high < lowest + MOST_ABOVE
    ? <button type="button" className="hy-up" onClick={() => heightChosen(high + 1)} data-testid="hy-up">Look {plural(high + 1, 'level')} high</button>
    : null;

  return (
    <div className="shapes-page hy" data-testid="hierarchies-page">
      <h1>Hierarchies</h1>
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
      <div className="hy-lengths" data-testid="hy-circuits" data-combo={choice.combo} data-done={found.of === choice && found.done}>
        <span className="shapes-note">circuits of {choice.subset.join('')} · {choice.combo} up to level {choice.level}{found.done ? '' : ' …'}</span>
        <span className="length-chips" data-testid="hy-found">
          {found.lengths.map((t) => (
            <button key={t} type="button" className={`length-chip${t === tiles ? ' is-active' : ''}`} aria-pressed={t === tiles} data-tiles={t} onClick={() => { if (t !== tiles) circuitChosen(t); }}>{count(t)}</button>
          ))}
        </span>
        {found.done && !found.lengths.length && <span className="shapes-note">none</span>}
      </div>

      {asked && (
        <p className="hy-own">
          {own ? <svg className="hy-thumb" viewBox={boxView(own.thumb.box)} aria-hidden="true"><path d={own.thumb.d} style={{ strokeWidth: Math.max(0.25, own.thumb.width / 60) }} /></svg> : <span className="hy-thumb is-none" aria-hidden="true" />}
          <span data-testid="hy-circuit">{plural(asked.tiles, 'tile')} · {asked.subset.join('')} · {asked.combo}</span>
        </p>
      )}
      {asked && (
        <div className="hy-head">
          <p className="hy-count" data-testid="hy-count" data-total={texts ? total : ''} data-height={high ?? ''} data-starts={own ? starts : ''} data-placements={texts && own ? total / starts : ''}>
            {texts && own ? <><b>{count(total / starts)}</b> {total / starts === 1 ? 'placement' : 'placements'} <span>found from {plural(starts, 'start tile')} · {plural(high!, 'level')} high</span></> : job.phase === 'error' || job.phase === 'stopped' ? <b>–</b> : <b>…</b>}
          </p>
          <div className="hy-head__side">
            {job.phase === 'finding' && <span>finding the circuit …</span>}
            {job.phase === 'walking' && job.progress && <span data-testid="hy-progress">tile {count(job.progress.step)} of {count(job.progress.of)}, {plural(job.progress.maxLevel, 'level')} high</span>}
            {job.error && <span className="error" data-testid="hy-error">{job.error}</span>}
            <span className="hy-head__controls">
              {lowest !== null && (
                <span className="hy-switch" role="group" aria-label="Height" data-testid="hy-heights">
                  {Array.from({ length: MOST_ABOVE + 1 }, (_, i) => lowest + i).map((h) => (
                    <button key={h} type="button" aria-pressed={h === high} onClick={() => { if (h !== high) heightChosen(h); }} data-testid={`hy-height-${h}`}>{plural(h, 'level')}</button>
                  ))}
                </span>
              )}
              {texts && (
                <span data-testid="hy-worked" data-worked={job.rows.size}>
                  results from {job.rows.size >= total ? `all ${count(total / starts)}` : `${count(Math.round(job.rows.size / starts))} of ${count(total / starts)}`}
                  {job.phase === 'working' ? ' …' : ''}
                </span>
              )}
              {texts && !busy && job.rows.size < total && <button type="button" onClick={() => send({ type: 'more' })} data-testid="hy-more">all {count(total / starts)}</button>}
              {busy && <button type="button" onClick={() => send({ type: 'stop' })} data-testid="hy-stop">Stop</button>}
              {job.phase === 'stopped' && !texts && <><span data-testid="hy-stopped">stopped</span><button type="button" onClick={again} data-testid="hy-again">Start again</button></>}
            </span>
          </div>
        </div>
      )}

      {asked && texts && (
        <section className="hy-outcomes" data-testid="hy-outcomes" data-layers={layers} data-worked={tally.worked}>
          <div className="hy-bar">
            <h2>Forget</h2>
            <span className="hy-switch" role="group" aria-label="Layers forgotten">
              {([1, 2] as const).map((k) => <button key={k} type="button" aria-pressed={k === layers} onClick={() => layersChosen(k)} data-testid={`hy-layers-${k}`}>{k === 1 ? 'the bottom layer' : 'the bottom 2 layers'}</button>)}
            </span>
            <label className="hy-check"><input type="checkbox" checked={colour} onChange={(e) => setColour(e.target.checked)} data-testid="hy-colour" /> tile colours</label>
          </div>
          <div className="hy-groups">
            <div className="hy-group is-wide" data-testid="hy-strands">
              <span className="hy-group__name">what the stack makes with L{layers} as the tile</span>
              <div className="hy-cards">
                {tally.strands.map(([key, n]) => { const thing = job.things.get(key); return thing && <Card key={key} thing={thing} hierarchies={n} worked={tally.worked} on={pick === key} asked={asked} tone={tone(key)} onPick={() => toggle(key)} />; })}
                {tally.open > 0 && (
                  <div className={`hy-card hy-unknown${pick === 'open' ? ' is-on' : ''}`} data-testid="hy-unknown" data-hierarchies={tally.open}>
                    <span className="hy-card__name">not known at {plural(high!, 'level')}</span>
                    <span className="hy-card__n"><b>{count(tally.open)}</b> {tally.open === 1 ? 'hierarchy' : 'hierarchies'}</span>
                    <span className="shapes-note">a strand through the base tile leaves the top supertile</span>
                    <button type="button" aria-pressed={pick === 'open'} onClick={() => toggle('open')} data-testid="hy-unknown-pick">step through them</button>
                    {up}
                  </div>
                )}
                {!tally.worked && <span className="shapes-note">…</span>}
                {!tally.open && up}
              </div>
              {tally.multi > 0 && <span className="shapes-note" data-testid="hy-overlap" data-hierarchies={tally.multi} data-extra={tally.extra}>{plural(tally.multi, 'hierarchy', 'hierarchies')} give two things, one through each strand of the base tile, counted on each</span>}
            </div>
            {flow && circuit && (
              <div className="hy-group hy-flow" data-testid="hy-flow-group">
                <span className="hy-group__name">
                  ancestor stacks{all && tally.worked < total ? ` of the ${count(tally.worked)} worked out` : ''}
                  <label className="hy-check"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} data-testid="hy-all" /> all</label>
                </span>
                <StackFlow
                  start={circuit.leaf}
                  stacks={flow.stacks}
                  groups={flow.groups}
                  groupOf={flow.groupOf}
                  path={text !== null ? stackOf(text) : null}
                  onLine={(k, from, to) => goThrough(new Map([[k, from], [k + 1, to]]))}
                  onDot={(k, t) => goThrough(new Map([[k, t]]))}
                  forgotten={layers}
                  of={job.rows.size}
                  dotFill={colour ? undefined : () => 'var(--panel-2)'}
                  testId="hy-flow"
                />
              </div>
            )}
          </div>
          {pick && (
            <div className="hy-picked" style={{ ['--tone' as string]: tone(pick) }} data-testid="hy-picked" data-key={pick} data-here={here}>
              <i />
              <span><b>{pickedName}</b>: {plural(having.length, 'hierarchy', 'hierarchies')}{tally.worked < total ? ` of the ${count(tally.worked)} worked out` : ''}{here ? (having.includes(at) ? `, this is number ${count(having.indexOf(at) + 1)}` : ', this is one') : ', not this one'}</span>
              <Stepper id="picked" label="hierarchy with it" at={at} list={having} onAt={(i) => setSel(texts[i])} />
              <button type="button" onClick={() => setPick(null)} data-testid="hy-clear">Clear</button>
            </div>
          )}
        </section>
      )}

      {asked && texts && text !== null && circuit && (
        <section className="hy-one" data-testid="hy-one" data-at={at + 1} data-text={text}>
          <div className="hy-bar">
            <h2 data-testid="hy-which">Hierarchy {count(at + 1)} of {count(total)}</h2>
            <Stepper id="all" label="hierarchy" at={at} list={everyone} onAt={(i) => setSel(texts[i])} />
            <span className="hy-spelt" data-testid="hy-spelt">{spelt(circuit.leaf, text)}</span>
          </div>
          {shown && (
            <div className="hy-three">
              <div className="hy-panel" data-testid="hy-full">
                <span className="hy-panel__name">from L0: {plural(asked.tiles, 'tile')}</span>
                {part ? <OriginalPicture original={part.original} fitKey={fitKey} /> : <span className="hy-none">this hierarchy has {plural(text.length / 2, 'level')}</span>}
                <span className="hy-links">
                  <a href={repeatsHref(asked, asked.level, asked.tiles)} data-testid="hy-repeats-own">repeats</a>
                  <MachineLink subset={asked.subset} combo={asked.combo} place={shown.place} tiles={asked.tiles} />
                </span>
              </div>
              <div className="hy-panel hy-middle">
                <span className="hy-panel__name">the stack</span>
                <NestedStack texts={texts} text={text} forgotten={layers} colour={colour} onChoose={setSel} leaf={circuit.leaf} fixed={fixed} reach={reach} />
              </div>
              <div className="hy-panel" data-testid="hy-removed">
                <span className="hy-panel__name" data-testid="hy-removed-name">from L{layers}, L{layers} as the tile{shifted ? `: ${shifted.strands.map((x) => plural(x.tiles, 'tile')).join(' and ')}` : ''}</span>
                {shifted ? <ShiftedPicture shifted={shifted} fitKey={fitKey} tone={tone} /> : <span className="hy-none" data-testid="hy-none">{!part ? `this hierarchy has ${plural(text.length / 2, 'level')}` : nameOf(results.some((r) => r.end === 'cap') ? 'cap' : 'open', 0)}</span>}
                {part && results.length > 0 && (
                  <span className="shapes-note" data-testid="hy-base-note" data-results={results.map((r) => r.key).join(' ')}>
                    through the L{layers} {results[0].start.address.leaf}: {results.map((r) => nameOf(r.end, r.length)).join('; ')}
                  </span>
                )}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
