/**
 * Hierarchies: every stack of supertiles of one height that a circuit of the
 * hexagon tiling can sit in, counted, and what each gives when one or two
 * layers are forgotten from the bottom (`hierarchies/outcomes.ts`): the ring
 * of supertiles left, and the circuits that run through those supertiles
 * one or two levels up. Each thing that comes out is shown once with how
 * many hierarchies give it. A strand that leaves the top supertile is not
 * known at that height and is counted apart, next to the way one level up.
 * One hierarchy is drawn, chosen by level, on the nested supertiles or by
 * place in the list (`hierarchies/Choosers.tsx`), and drawn small with its
 * level-1 and level-2 supertiles outlined.
 * The search fixes the circuit's first tile, so a circuit that turns onto
 * itself is found from several of its tiles (`startTiles`): counts are shown
 * as placements, the hierarchies over that number.
 * The ancestor stacks of the hierarchies worked out are drawn as on the
 * Circuit walker (`walker/AncestorFlow.tsx`), each coloured by the circuit
 * it gives, with the hierarchy shown marked; a line or a dot clicked shows
 * a hierarchy through it.
 * The address holds the circuit, the height, the hierarchy and the view
 * (`?rule=023468&combo=140000001&level=5&tiles=57&height=6&h=8381…&layers=1`);
 * choosing another circuit adds an entry to the browser's history.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { PanZoom } from '../components';
import { addressFromId, circuitHueColor, idOf, type HexType, type Link, type StrandState } from '../core';
import { navHref, navItem } from '../lib/siteNav';
import type { Box } from '../lib/viewport';
import { strandFrom, walkerOf, type Walker } from './breakdowns/lift';
import { placedIn, startTiles, supertilesOf } from './breakdowns/starts';
import { LevelPicker, NestedStack, Stepper, spelt } from './hierarchies/Choosers';
import { circuitThumb, detailOf, glanceOf, originalOf, passingOf, ringOf, type Glance, type Original, type Passing, type Ring } from './hierarchies/drawing';
import type { Place, Reply, Request, Row, Thing } from './hierarchies/job';
import { CAP, remove, ringKey, type Removed, type WalkProgress } from './hierarchies/outcomes';
import { CHOOSERS, MOST_ABOVE, readState, span, stackOf, through, writeState, type Chooser, type PageState } from './hierarchies/stacks';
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
/** Tiles walked along the strands through the ring of the hierarchy drawn. */
const BUDGET = 600000;
const CHOOSER_NAME: Record<Chooser, string> = { levels: 'by level', nested: 'nested' };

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

/** What a thing is called. `supertiles` is a ring's supertiles counted once each, where the ring comes back to some. */
function nameOf(kind: Kind, size: number, supertiles = size): string {
  if (kind === 'circuit') return plural(size, 'tile');
  if (kind === 'open') return 'leaves the top supertile';
  if (kind === 'cap') return `over ${count(CAP)} tiles`;
  if (!size) return 'inside one supertile';
  return supertiles < size ? `path of ${count(size)} steps over ${plural(supertiles, 'supertile')}` : `path over ${plural(size, 'supertile')}`;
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
  /** The strands through the supertiles left that close or pass the cap: each with the hierarchies that give it, most first. */
  readonly strands: readonly (readonly [key: string, hierarchies: number])[];
  /** Hierarchies where every strand through the ring leaves the top supertile, so none is known to close. */
  readonly open: number;
  /** Hierarchies with more than one strand card, counted on each, and the counts on cards beyond the first. */
  readonly multi: number;
  readonly extra: number;
}

/** The strand a part gives that runs through most of its supertiles, of those that do not leave the top. */
const mainOf = (things: Row['parts'][number]['things']): string | undefined => things.find(([k]) => k !== 'open')?.[0];

/** Whether a part's strands all leave the top supertile (and it has some). */
const allOpen = (things: Row['parts'][number]['things']): boolean => things.length > 0 && things.every(([k]) => k === 'open');

/** What the rows worked out give with `layers` forgotten. */
function tallyOf(rows: ReadonlyMap<number, Row>, layers: 1 | 2): Tally {
  const strands = new Map<string, number>();
  let open = 0, multi = 0, extra = 0;
  for (const row of rows.values()) {
    const p = row.parts[layers - 1];
    if (allOpen(p.things)) open++;
    const keys = [...new Set(p.things.map(([k]) => k))].filter((k) => k !== 'open');
    if (keys.length > 1) { multi++; extra += keys.length - 1; }
    for (const key of keys) strands.set(key, (strands.get(key) ?? 0) + 1);
  }
  const most = (m: Map<string, number>): [string, number][] => [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return { worked: rows.size, strands: most(strands), open, multi, extra };
}

/** The places of the rows that give `key` with `layers` forgotten, in order. */
function havingOf(rows: ReadonlyMap<number, Row>, layers: 1 | 2, key: string): number[] {
  const out: number[] = [];
  for (const row of rows.values()) {
    const p = row.parts[layers - 1];
    if (key === 'open' ? allOpen(p.things) : p.ring === key || p.things.some(([k]) => k === key)) out.push(row.at);
  }
  return out.sort((a, b) => a - b);
}

const boxView = (b: Box): string => `${b.min.x} ${b.min.y} ${b.max.x - b.min.x} ${b.max.y - b.min.y}`;
const union = (a: Box, b: Box): Box => ({ min: { x: Math.min(a.min.x, b.min.x), y: Math.min(a.min.y, b.min.y) }, max: { x: Math.max(a.max.x, b.max.x), y: Math.max(a.max.y, b.max.y) } });

function RingThumb({ ring }: { ring: Ring }): JSX.Element {
  return (
    <svg className="hy-ring" viewBox={boxView(ring.box)} style={{ ['--u' as string]: ring.size }} aria-hidden="true">
      {ring.hexes.map((h, i) => <path key={i} d={h.d} className="hy-super is-muted" />)}
      <path d={ring.strand + ring.off} className="hy-ring__strand" />
    </svg>
  );
}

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

function Card(props: { thing: Thing; hierarchies: number; starts: number; worked: number; on: boolean; asked: Asked; tone: string; onPick(): void }): JSX.Element {
  const { thing, hierarchies, on, asked } = props;
  const placements = Math.round(hierarchies / props.starts);
  return (
    <div className={`hy-card is-${thing.kind}${on ? ' is-on' : ''}`} style={{ ['--tone' as string]: props.tone }} data-testid="hy-card" data-key={thing.key} data-kind={thing.kind} data-hierarchies={hierarchies} data-placements={placements}>
      <button type="button" className="hy-card__pick" aria-pressed={on} onClick={props.onPick}>
        {thing.ring ? <RingThumb ring={thing.ring} /> : thing.thumb ? (
          <svg className="hy-thumb" viewBox={boxView(thing.thumb.box)} aria-hidden="true"><path d={thing.thumb.d} style={{ strokeWidth: Math.max(0.25, thing.thumb.width / 110) }} /></svg>
        ) : <span className="hy-thumb is-none" aria-hidden="true">{thing.kind === 'ring' ? '·' : '…'}</span>}
        <span className="hy-card__name">{nameOf(thing.kind, thing.size, thing.supertiles || thing.size)}</span>
        {thing.exact && <span className="shapes-note">itself a circuit</span>}
        <span className="hy-card__n"><b>{count(placements)}</b> {placements === 1 ? 'placement' : 'placements'}</span>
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

interface Part { readonly removed: Removed; readonly ringKey: string; readonly original: Original; readonly ring: Ring | null; readonly passing: readonly Passing[] }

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
  const removed = remove(walker, states, layers, BUDGET);
  const original = originalOf(walker, states, layers, removed.visits);
  const ring = ringOf(walker, removed.visits, supertilesOf(states, layers), original.centres);
  return { place, states, part: { removed, ringKey: ringKey(removed.visits), original, ring, passing: ring ? passingOf(walker, removed, ring.by) : [] } };
}

function OriginalPicture({ original, fitKey, colour }: { original: Original; fitKey: string; colour: boolean }): JSX.Element {
  return (
    <PanZoom className="hy-picture" fitBounds={original.box} fitKey={fitKey} padding={0.02} maxScale={200} showControls ariaLabel="The circuit: wheel or pinch to zoom, drag to pan">
      {(api) => {
        const k = api.camera.scale || 1;
        return (
          <svg data-testid="hy-picture" style={{ ['--hy-strand' as string]: Math.min(0.5, Math.max(0.2, 2.2 / k)), ['--hy-edge' as string]: Math.max(0.09, 1.6 / k) }}>
            <g transform={`translate(${api.camera.x} ${api.camera.y}) scale(${k})`}>
              {original.supertiles.map((s, i) => <path key={i} d={s.d} className={`hy-tiles${s.tone === null || !colour ? ' is-muted' : ''}`} style={s.tone === null || !colour ? undefined : ({ '--tone': circuitHueColor(s.tone) } as CSSProperties)} />)}
              <path d={original.boundary} className="hy-boundary" />
              <path d={original.strand} className="hy-strand" />
            </g>
          </svg>
        );
      }}
    </PanZoom>
  );
}

/** The hierarchy shown, small: the circuit on its tiles, the level-1 and level-2 supertiles outlined. */
function GlancePicture({ glance, text, forgotten }: { glance: Glance; text: string; forgotten: number }): JSX.Element {
  const b = glance.box, side = Math.max(b.max.x - b.min.x, b.max.y - b.min.y);
  return (
    <svg className="hy-glance" viewBox={boxView(b)} data-testid="hy-glance" data-text={text} style={{ ['--w' as string]: side / 200 }} role="img" aria-label="The circuit in this hierarchy, its level-1 and level-2 supertiles outlined">
      <path d={glance.tiles} className="hy-glance__tiles" />
      <path d={glance.one} className={`hy-glance__one${forgotten >= 2 ? ' is-forgotten' : ''}`} data-testid="hy-glance-1" data-forgotten={forgotten >= 2} />
      <path d={glance.two} className="hy-glance__two" data-testid="hy-glance-2" />
      <path d={glance.strand} className="hy-glance__strand" />
    </svg>
  );
}

/** A long strand is drawn tile centre to tile centre until a tile is this many pixels wide, and curved through each tile in view from there. */
const FINE_FROM = 5;

/**
 * The strands of one kind through the ring. The runs too long to draw curved
 * as a whole are drawn curved where they are in `view` once `fine`, from a
 * path worked out for a box around the view and kept until the view leaves it.
 */
function PassingPath({ p, subset, view, fine, className, stroke }: { p: Passing; subset: readonly number[]; view: Box; fine: boolean; className: string; stroke: string }): JSX.Element {
  const kept = useRef<{ p: Passing; box: Box; d: string } | null>(null);
  let long = p.coarse;
  if (fine && p.long.length) {
    const k = kept.current;
    if (!k || k.p !== p || view.min.x < k.box.min.x || view.min.y < k.box.min.y || view.max.x > k.box.max.x || view.max.y > k.box.max.y) {
      const mx = (view.max.x - view.min.x) / 2, my = (view.max.y - view.min.y) / 2;
      const box = { min: { x: view.min.x - mx, y: view.min.y - my }, max: { x: view.max.x + mx, y: view.max.y + my } };
      kept.current = { p, box, d: detailOf(p, subset, box) };
    }
    long = kept.current!.d;
  }
  return <path d={p.d + long} className={className} style={{ stroke }} data-testid="hy-passing" data-key={p.key} data-fine={fine || !p.long.length} />;
}

/** The supertiles left as tiles and the strand `shown` of the tiling above that runs through them; fitted to the strand picked, or to the supertiles. */
function LeftPicture({ ring, passing, picked, shown, fitKey, tone, subset, colour }: { ring: Ring; passing: readonly Passing[]; picked: string | null; shown: string | null; fitKey: string; tone(key: string): string; subset: readonly number[]; colour: boolean }): JSX.Element {
  const focus = passing.find((p) => p.key === picked);
  const box = focus ? union(ring.box, focus.box) : ring.box;
  const cx = (ring.box.min.x + ring.box.max.x) / 2, cy = (ring.box.min.y + ring.box.max.y) / 2;
  const radius = Math.hypot(ring.box.max.x - ring.box.min.x, ring.box.max.y - ring.box.min.y) / 2;
  return (
    <PanZoom className="hy-picture" fitBounds={box} fitKey={`${fitKey}/${focus ? focus.key : ''}`} padding={0.04} maxScale={400} showControls ariaLabel="What is left: wheel or pinch to zoom, drag to pan">
      {(api) => {
        const k = api.camera.scale || 1;
        const view = { min: { x: -api.camera.x / k, y: -api.camera.y / k }, max: { x: (api.size.width - api.camera.x) / k, y: (api.size.height - api.camera.y) / k } };
        const fine = k * ring.size * Math.sqrt(3) >= FINE_FROM;
        return (
          <svg data-testid="hy-left" data-scale={k} data-tile={ring.size * Math.sqrt(3)} data-focus={focus?.key ?? ''} style={{ ['--u' as string]: ring.size, ['--hy-thin' as string]: Math.max(ring.size * 0.05, 1.3 / k), ['--hy-thick' as string]: Math.max(ring.size * 0.13, 2.8 / k), ['--hy-edge' as string]: Math.max(ring.size * 0.04, 1 / k) }}>
            <g transform={`translate(${api.camera.x} ${api.camera.y}) scale(${k})`}>
              {ring.hexes.map((h, i) => <path key={i} d={h.d} className={`hy-super${h.tone === null || !colour ? ' is-muted' : ''}`} style={h.tone === null || !colour ? undefined : ({ '--tone': circuitHueColor(h.tone) } as CSSProperties)} />)}
              {focus && <path d={focus.tiles} className="hy-under" />}
              {passing.filter((p) => p.key === shown).map((p) => <PassingPath key={p.key} p={p} subset={subset} view={view} fine={fine} className={`hy-passing${p.key === picked ? ' is-picked' : ''}${p.end === 'circuit' ? '' : ' is-loose'}`} stroke={tone(p.key)} />)}
              {radius * k < 60 && <circle cx={cx} cy={cy} r={Math.max(radius, 22 / k)} className="hy-halo" data-testid="hy-halo" />}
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
  const [chooser, setChooser] = useState<Chooser>(first.chooser);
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
    const state: PageState = { rule: asked.subset.join(''), combo: asked.combo, level: asked.level, tiles: asked.tiles, height, stack: text ?? sel, layers, chooser, pick, colour, all };
    const circuit = `${state.rule} ${state.combo} ${state.tiles}`;
    const url = `${location.pathname}?${writeState(state)}`;
    if (written.current !== null && written.current !== circuit && !popped.current) history.pushState(null, '', url);
    else history.replaceState(null, '', url);
    written.current = circuit;
    popped.current = false;
  }, [asked, height, text, sel, layers, chooser, pick, colour, all]);
  useEffect(() => {
    const back = (): void => {
      const s = readState(location.search);
      popped.current = true;
      choosing.current = false;
      setChoice((was) => { const c = { subset: [...s.rule].map(Number), combo: s.combo, level: s.level }; return sameCombo(was, c) && was.level === c.level ? was : c; });
      setTiles(s.tiles); setHeight(s.height); setSel(s.stack); setLayers(s.layers); setChooser(s.chooser); setPick(s.pick); setColour(s.colour); setAll(s.all);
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
  const glance = useMemo(() => (walker && shown ? glanceOf(walker, shown.states) : null), [walker, shown]);
  /** The circuit as it was found: its picture, and the tiles of it the search finds it from. */
  const own = useMemo(() => {
    if (!walker || !asked || !circuit) return null;
    const strand = strandFrom(walker, { address: addressFromId(circuit.found.root, circuit.found.id), entry: circuit.found.entry }, asked.tiles + 1);
    return strand?.end === 'circuit' ? { thumb: circuitThumb(walker, strand.states), starts: startTiles(walker, strand.states) } : null;
  }, [walker, asked, circuit]);
  const starts = own?.starts ?? 1;
  /** Whether the hierarchy drawn gives the thing picked. */
  const here = !!pick && !!part && (part.ringKey === pick || part.passing.some((p) => p.key === pick));

  const hue = useMemo(
    () => tonesOf([...[...job.things.values()].filter((t) => t.kind === 'circuit').map((t) => [t.key, t.size] as const), ...(part?.passing ?? []).filter((x) => x.end === 'circuit').map((x) => [x.key, x.length] as const)]),
    [job.things, job.version, part], // eslint-disable-line react-hooks/exhaustive-deps
  );
  /** A circuit's colour: its own hue with colour on; otherwise ink, or with a pick the accent for it and grey for the rest. Strands that leave the top are grey either way. */
  const tone = useCallback((key: string): string => {
    if (colour) return hue(key);
    if (key === 'open' || key === 'cap') return 'var(--muted)';
    return !pick ? 'var(--text)' : key === pick ? 'var(--accent)' : 'var(--muted)';
  }, [colour, hue, pick]);

  /** The hierarchies worked out, each coloured by the circuit it gives with `layers` forgotten (grey for none), strong when it gives the thing picked; redrawn when the worker rests. */
  const resting = job.phase === 'working' ? -1 : job.version;
  const flow = useMemo(() => {
    if (!texts) return null;
    const picked = new Set(pick ? havingOf(job.rows, layers, pick) : []);
    /** A circuit picked colours every stack that gives it, also where another circuit comes first. */
    const pickedCircuit = !!pick && job.things.get(pick)?.kind === 'circuit';
    const stacks: Link[][] = [], of: number[] = [];
    // without every stack asked for, only the picked card's
    const ids = new Map<string, FlowGroup>();
    const keys: string[] = [];
    for (const row of job.rows.values()) {
      const strong = picked.has(row.at);
      if (!all && !strong) continue;
      const key = strong && pickedCircuit ? pick! : mainOf(row.parts[layers - 1].things);
      const g = { tone: key ? tone(key) : 'var(--muted)', strong };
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
   * Picks or unpicks `key`. Picking a circuit shows the first hierarchy whose
   * main circuit it is (`mainOf`), so each card picked in turn moves the
   * chooser; one that is never the main circuit, or the strands not known,
   * show the first hierarchy that has them unless the one shown does.
   */
  const toggle = (key: string): void => {
    if (pick === key) { setPick(null); return; }
    setPick(key);
    if (!texts) return;
    const rows = [...job.rows.values()].sort((a, b) => a.at - b.at);
    const main = key === 'open' ? undefined : rows.find((r) => mainOf(r.parts[layers - 1].things) === key);
    if (main) { setSel(texts[main.at]); return; }
    const list = havingOf(job.rows, layers, key);
    if (list.length && !list.includes(at)) setSel(texts[list[0]]);
  };
  const layersChosen = (k: 1 | 2): void => { if (k !== layers) { setLayers(k); setPick(null); } };
  const heightChosen = (h: number): void => { setHeight(h); setPick(null); };

  const busy = job.phase === 'finding' || job.phase === 'walking' || job.phase === 'working';
  const total = texts?.length ?? 0;
  const lowest = job.stacks?.lowest ?? null;
  const high = job.stacks?.height ?? null;
  const pickedThing = pick ? job.things.get(pick) : undefined;
  const pickedName = pick === 'open' ? nameOf('open', 0) : pickedThing ? nameOf(pickedThing.kind, pickedThing.size, pickedThing.supertiles || pickedThing.size) : (() => { const p = part?.passing.find((x) => x.key === pick); return p ? nameOf(p.end, p.length) : 'this'; })();
  const fitKey = asked ? `${asked.combo}/${asked.tiles}/${text}/${layers}` : '';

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
            <label className="hy-check"><input type="checkbox" checked={colour} onChange={(e) => setColour(e.target.checked)} data-testid="hy-colour" /> colour</label>
          </div>
          <div className="hy-groups">
            <div className="hy-group is-wide" data-testid="hy-strands">
              <span className="hy-group__name">circuits through the supertiles left</span>
              <div className="hy-cards">
                {tally.strands.map(([key, n]) => { const thing = job.things.get(key); return thing && <Card key={key} thing={thing} hierarchies={n} starts={starts} worked={tally.worked} on={pick === key} asked={asked} tone={tone(key)} onPick={() => toggle(key)} />; })}
                {!tally.strands.length && <span className="shapes-note">{tally.worked ? 'none' : '…'}</span>}
              </div>
              {tally.multi > 0 && <span className="shapes-note" data-testid="hy-overlap" data-hierarchies={tally.multi} data-extra={Math.round(tally.extra / starts)}>{plural(Math.round(tally.multi / starts), 'placement')} give more than one circuit, counted on each</span>}
            </div>
            {flow && circuit && (
              <div className="hy-group" data-testid="hy-flow-group">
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
          {tally.open > 0 && (
            <div className={`hy-unknown${pick === 'open' ? ' is-on' : ''}`} data-testid="hy-unknown" data-hierarchies={tally.open} data-placements={Math.round(tally.open / starts)}>
              <span><b>{count(Math.round(tally.open / starts))}</b> not known at {plural(high!, 'level')}: their strands leave the top supertile</span>
              <button type="button" aria-pressed={pick === 'open'} onClick={() => toggle('open')} data-testid="hy-unknown-pick">step through them</button>
              {lowest !== null && high! < lowest + MOST_ABOVE && <button type="button" className="hy-up" onClick={() => heightChosen(high! + 1)} data-testid="hy-up">Look {plural(high! + 1, 'level')} high</button>}
            </div>
          )}
          {pick && (
            <div className="hy-picked" style={{ ['--tone' as string]: tone(pick) }} data-testid="hy-picked" data-key={pick} data-here={here}>
              <i />
              <span><b>{pickedName}</b>: {plural(Math.round(having.length / starts), 'placement')} ({plural(having.length, 'hierarchy', 'hierarchies')}){tally.worked < total ? ` of the ${count(tally.worked)} worked out` : ''}{here ? (having.includes(at) ? `, this is number ${count(having.indexOf(at) + 1)}` : ', this is one') : ', not this one'}</span>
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
            <span className="hy-switch" role="group" aria-label="Choose">
              {CHOOSERS.map((c) => <button key={c} type="button" aria-pressed={c === chooser} onClick={() => setChooser(c)} data-testid={`hy-by-${c}`}>{CHOOSER_NAME[c]}</button>)}
            </span>
          </div>
          <div className="hy-choose">
            {chooser === 'levels' && <LevelPicker texts={texts} text={text} forgotten={layers} onChoose={setSel} />}
            {chooser === 'nested' && <NestedStack texts={texts} text={text} forgotten={layers} onChoose={setSel} leaf={circuit.leaf} />}
            {glance && <GlancePicture glance={glance} text={text} forgotten={layers} />}
          </div>
          <div className="hy-bar">
            <span className="hy-spelt" data-testid="hy-spelt">{spelt(circuit.leaf, text)}</span>
            <a href={repeatsHref(asked, asked.level, asked.tiles)} data-testid="hy-repeats-own">repeats</a>
            {shown && <MachineLink subset={asked.subset} combo={asked.combo} place={shown.place} tiles={asked.tiles} />}
          </div>

          {shown && (
            <div className="hy-pictures">
              <div className="hy-panel">
                <span className="hy-panel__name">{plural(asked.tiles, 'tile')}{part ? `, level-${layers} supertiles outlined` : ''}</span>
                {part ? <OriginalPicture original={part.original} fitKey={fitKey} colour={colour} /> : <span className="hy-none">this hierarchy has {plural(text.length / 2, 'level')}</span>}
              </div>
              <div className="hy-panel" data-testid="hy-removed">
                <span className="hy-panel__name">{layers === 1 ? 'bottom layer forgotten' : 'bottom 2 layers forgotten'}{part?.ring ? `: ${nameOf('ring', part.removed.visits.length, part.removed.supertiles)}` : ''}</span>
                {part?.ring ? <LeftPicture ring={part.ring} passing={part.passing} picked={pick} shown={pick && part.passing.some((p) => p.key === pick) ? pick : part.passing.find((p) => p.end !== 'open')?.key ?? null} fitKey={fitKey} tone={tone} subset={asked.subset} colour={colour} /> : <span className="hy-none" data-testid="hy-none">{part ? 'inside one supertile' : `this hierarchy has ${plural(text.length / 2, 'level')}`}</span>}
                <span className="hy-through" data-testid="hy-through">
                  {part?.passing.map((p) => (
                    <button key={p.key} type="button" className="hy-chip" aria-pressed={pick === p.key} style={{ ['--tone' as string]: tone(p.key) }} onClick={() => toggle(p.key)} data-key={p.key}>
                      <i />{nameOf(p.end, p.length)}, through {count(p.on)} of {count(part.removed.supertiles)}
                    </button>
                  ))}
                </span>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
