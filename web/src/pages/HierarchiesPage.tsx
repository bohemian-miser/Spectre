/**
 * Hierarchies: every stack of supertiles of one height that a circuit of the
 * hexagon tiling can sit in, counted, and what each gives when one or two
 * layers are forgotten from the bottom (`hierarchies/outcomes.ts`): the
 * supertiles the circuit passes through, and the circuits that run through
 * those supertiles one or two levels up. Each thing that comes out is shown
 * once with how many hierarchies give it. A strand that leaves the top
 * supertile is not known at that height and is counted apart.
 *
 * One hierarchy is drawn as the patch it describes (`hierarchies/patch.ts`):
 * its top supertile round the circuit, with the outline of every supertile
 * the circuit sits in, and every tile's pairing in the colour of the strand
 * it lies on. The pictures draw the circuit's tiles, or the supertiles one or
 * two levels up, laid over the same place.
 *
 * Three arrangements share one state: half and half (the picture beside the
 * choices and results), before and after (the hierarchy before and after the
 * last change of one level, side by side or in turn), and level by level (a
 * row per level, each with its choice, its supertile and what forgetting up
 * to it leaves).
 *
 * The address holds the circuit, the height, the hierarchy and the view
 * (`?rule=023468&combo=140000001&level=5&tiles=57&height=6&h=8381…&layers=1&layout=a`);
 * choosing another circuit adds an entry to the browser's history.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PanZoomApi } from '../components';
import { circuitHueColor, type HexType, type StrandState } from '../core';
import { tileColor } from '../lib/palette';
import { navHref, navItem } from '../lib/siteNav';
import { expandBox, type Box, type Camera } from '../lib/viewport';
import { walkerOf, type Walker } from './breakdowns/lift';
import { LevelControl, LevelPicker, NestedStack, Stepper, spelt, useLevelOptions } from './hierarchies/Choosers';
import { passingOf, ringOf, type Ring } from './hierarchies/drawing';
import type { Place, Reply, Request, Row, Thing } from './hierarchies/job';
import { CAP, remove, ringKey, type Removed, type WalkProgress } from './hierarchies/outcomes';
import { childrenOf, circuitPicture, groundOf, groundUp, patchOf, type Anchor, type Ground, type Patch } from './hierarchies/patch';
import { PatchView, type Above } from './hierarchies/PatchView';
import { CHOOSERS, LAYOUTS, MOST_ABOVE, readState, span, stackOf, writeState, type Chooser, type Layout, type PageState, type Seen } from './hierarchies/stacks';
import { addressHref } from './repeats/addressMachine';
import { MACHINE_LABEL } from './repeats/machine';
import { run } from './repeats/repeatsJob';
import { ComboPicker, type ComboChoice } from './shapes/ComboPicker';
import '../styles/shapes.css';
import '../styles/hierarchies.css';

const LEVELS = [2, 3, 4, 5, 6, 7];
/** Hierarchies whose results are worked out before the page waits to be asked for the rest. */
const SAMPLE = 3000;
/** Tiles walked along the strands through the supertiles left in the hierarchy drawn. */
const BUDGET = 600000;
const CHOOSER_NAME: Record<Chooser, string> = { levels: 'by level', nested: 'nested' };
const LAYOUT_NAME: Record<Layout, string> = { a: 'Half and half', b: 'Before and after', c: 'Level by level' };
const LAYOUT_KEY = 'hy-layout';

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

/** What a thing is called. For what is left, `size` is the steps from supertile to supertile and `supertiles` the supertiles, each once. */
function nameOf(kind: Kind, size: number, supertiles = size): string {
  if (kind === 'circuit') return plural(size, 'tile');
  if (kind === 'open') return 'leaves the top supertile';
  if (kind === 'cap') return `over ${count(CAP)} tiles`;
  if (!size) return 'inside one supertile';
  return supertiles < size ? `passes through ${plural(supertiles, 'supertile')}, ${count(size)} steps` : `passes through ${plural(supertiles, 'supertile')}`;
}

/**
 * A colour per circuit: the results' circuits by their place among them,
 * shortest first, then any other circuit drawn after them, so that drawing
 * another hierarchy never changes a result's colour. Anything else is grey.
 */
function tonesOf(results: readonly (readonly [key: string, size: number])[], others: readonly (readonly [key: string, size: number])[]): (key: string) => string {
  const order = (list: readonly (readonly [string, number])[]): string[] => [...new Map(list).entries()].sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1)).map(([key]) => key);
  const keys = order(results);
  const at = new Map(keys.map((key, i) => [key, i]));
  for (const key of order(others)) if (!at.has(key)) at.set(key, at.size);
  return (key) => (at.has(key) ? circuitHueColor(at.get(key)!) : 'var(--muted)');
}

interface Tally {
  /** Hierarchies with results worked out. */
  readonly worked: number;
  /** The supertiles passed through, then the strands through them that close or pass the cap: each with the hierarchies that give it, most first. */
  readonly rings: readonly (readonly [key: string, hierarchies: number])[];
  readonly strands: readonly (readonly [key: string, hierarchies: number])[];
  /** Hierarchies where a strand through those supertiles leaves the top supertile. */
  readonly open: number;
}

/** What the rows worked out give with `layers` forgotten. */
function tallyOf(rows: ReadonlyMap<number, Row>, layers: 1 | 2): Tally {
  const rings = new Map<string, number>(), strands = new Map<string, number>();
  let open = 0;
  for (const row of rows.values()) {
    const p = row.parts[layers - 1];
    rings.set(p.ring, (rings.get(p.ring) ?? 0) + 1);
    for (const key of new Set(p.things.map(([k]) => k))) {
      if (key === 'open') open++;
      else strands.set(key, (strands.get(key) ?? 0) + 1);
    }
  }
  const most = (m: Map<string, number>): [string, number][] => [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return { worked: rows.size, rings: most(rings), strands: most(strands), open };
}

/** The places of the rows that give `key` with `layers` forgotten, in order. */
function havingOf(rows: ReadonlyMap<number, Row>, layers: 1 | 2, key: string): number[] {
  const out: number[] = [];
  for (const row of rows.values()) {
    const p = row.parts[layers - 1];
    if (p.ring === key || p.things.some(([k]) => k === key)) out.push(row.at);
  }
  return out.sort((a, b) => a - b);
}

const boxView = (b: Box): string => `${b.min.x} ${b.min.y} ${b.max.x - b.min.x} ${b.max.y - b.min.y}`;
const union = (a: Box, b: Box): Box => ({ min: { x: Math.min(a.min.x, b.min.x), y: Math.min(a.min.y, b.min.y) }, max: { x: Math.max(a.max.x, b.max.x), y: Math.max(a.max.y, b.max.y) } });

/** The supertiles passed through, shaded: no strand drawn, since what is left is not one. */
function RingThumb({ ring }: { ring: Ring }): JSX.Element {
  return (
    <svg className="hy-ring" viewBox={boxView(ring.box)} style={{ ['--u' as string]: ring.size }} aria-hidden="true">
      {ring.hexes.map((h, i) => <path key={i} d={h.d} className={`hy-super${h.tone === null ? ' is-muted' : ' is-shaded'}`} />)}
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

function Card(props: { thing: Thing; hierarchies: number; worked: number; on: boolean; asked: Asked; tone: string; onPick(): void }): JSX.Element {
  const { thing, hierarchies, on, asked } = props;
  return (
    <div className={`hy-card is-${thing.kind}${on ? ' is-on' : ''}`} style={{ ['--tone' as string]: props.tone }} data-testid="hy-card" data-key={thing.key} data-kind={thing.kind} data-hierarchies={hierarchies} data-tone={props.tone}>
      <button type="button" className="hy-card__pick" aria-pressed={on} onClick={props.onPick}>
        {thing.ring ? <RingThumb ring={thing.ring} /> : thing.thumb ? (
          <svg className="hy-thumb" viewBox={boxView(thing.thumb.box)} aria-hidden="true"><path d={thing.thumb.d} style={{ strokeWidth: Math.max(0.25, thing.thumb.width / 110) }} /></svg>
        ) : <span className="hy-thumb is-none" aria-hidden="true">{thing.kind === 'ring' ? '·' : '…'}</span>}
        <span className="hy-card__name">{nameOf(thing.kind, thing.size, thing.supertiles || thing.size)}</span>
        {thing.exact && <span className="shapes-note">itself a circuit</span>}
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

/** One strand through the supertiles left, for the lists under the pictures. */
interface Through { readonly key: string; readonly end: 'circuit' | 'open' | 'cap'; readonly length: number; readonly on: number }

const throughOf = (r: Removed): Through[] => {
  const out = new Map<string, Through>();
  for (const t of r.through) { const was = out.get(t.key); if (!was || was.on < t.on) out.set(t.key, { key: t.key, end: t.end, length: t.length, on: t.on }); }
  return [...out.values()];
};

/** One hierarchy drawn: the patch, what `layers` forgotten leaves, and the ground the picture draws. */
interface Drawn {
  readonly patch: Patch;
  readonly place: Place;
  /** Null when the hierarchy has fewer levels than the layers forgotten. */
  readonly removed: Removed | null;
  readonly ring: string;
  readonly through: readonly Through[];
  readonly ground: Ground | null;
  readonly above: Above | null;
}

function drawnOf(walker: Walker, first: StrandState, text: string, tiles: number, layers: number, seen: Seen, anchor: Anchor): Drawn | null {
  const patch = patchOf(walker, first, text, tiles, anchor);
  if (!patch) return null;
  const a = patch.states[0].address;
  const place = { root: patch.world.root, id: patch.tiles[0].id, entry: first.entry, level: a.path.length };
  const removed = layers <= patch.world.level ? remove(walker, patch.states, layers, BUDGET) : null;
  let ground: Ground | null = null, above: Above | null = null;
  if (seen === 'up' && removed) {
    ground = groundUp(walker, patch, layers, removed);
    if (ground) {
      const ring = removed.visits.length ? ringOf(walker, removed.visits, new Map(), undefined, ground.by) : null;
      above = { through: ring ? ring.hexes.map((h) => h.d).join('') : '', box: ring ? expandBox(ring.box, 1.5 * ring.size) : null, passing: passingOf(walker, removed, ground.by) };
    }
  }
  // with nothing to draw above, the tiles
  if (!ground) ground = groundOf(walker, patch);
  return { patch, place, removed, ring: removed ? ringKey(removed.visits) : '', through: removed ? throughOf(removed) : [], ground, above };
}

function useDrawn(walker: Walker | null, first: StrandState | null, text: string | null, tiles: number, layers: number, seen: Seen, anchor: Anchor): Drawn | null {
  return useMemo(() => (walker && first && text ? drawnOf(walker, first, text, tiles, layers, seen, anchor) : null), [walker, first, text, tiles, layers, seen, anchor]);
}

/** The circuit on its own tiles, for the head. */
function CircuitPicture({ walker, found, tiles }: { walker: Walker; found: Place; tiles: number }): JSX.Element | null {
  const pic = useMemo(() => circuitPicture(walker, found, tiles), [walker, found, tiles]);
  if (!pic) return null;
  return (
    <svg className="hy-head__pic" viewBox={boxView(pic.box)} data-testid="hy-head-picture" aria-hidden="true">
      {pic.tiles.map((t) => <path key={t.type} d={t.d} className="hy-ground is-own" style={{ fill: tileColor(t.type) }} />)}
      <path d={pic.strand} className="hy-casing" />
      <path d={pic.strand} className="hy-strong is-circuit" />
    </svg>
  );
}

/** A level's supertile with the ones it is made of outlined, the one the circuit is in shaded, and the circuit. */
function LevelPicture({ patch, level }: { patch: Patch; level: number }): JSX.Element {
  const parts = useMemo(() => childrenOf(patch, level), [patch, level]);
  const slot = stackOf(patch.text)![level - 1].slot;
  const x = patch.xray[level - 1];
  return (
    <svg className="hy-levelpic" viewBox={boxView(expandBox(union(x.box, patch.box), 0.04 * (x.box.max.x - x.box.min.x)))} data-testid={`hy-levelpic-${level}`} aria-hidden="true">
      <path d={x.d} className="hy-levelpic__outer" />
      {parts.map((p) => <path key={p.slot} d={p.d} className={`hy-levelpic__part${p.slot === slot ? ' is-in' : ''}`} />)}
      <path d={patch.strand} className="hy-levelpic__circuit" />
    </svg>
  );
}

export default function HierarchiesPage(): JSX.Element {
  const first0 = useMemo(() => readState(typeof location === 'undefined' ? '' : location.search), []);
  const [choice, setChoice] = useState<ComboChoice>(() => ({ subset: [...first0.rule].map(Number), combo: first0.combo, level: first0.level }));
  const [tiles, setTiles] = useState<number | null>(first0.tiles);
  const [height, setHeight] = useState<number | null>(first0.height);
  const [sel, setSel] = useState(first0.stack);
  const [layers, setLayers] = useState<1 | 2>(first0.layers);
  const [chooser, setChooser] = useState<Chooser>(first0.chooser);
  const [pick, setPick] = useState<string | null>(first0.pick);
  const [layout, setLayout] = useState<Layout>(() => {
    if (first0.layout) return first0.layout;
    try { const l = localStorage.getItem(LAYOUT_KEY) as Layout | null; if (l && LAYOUTS.includes(l)) return l; } catch { /* no storage */ }
    return 'a';
  });
  const [seen, setSeen] = useState<Seen>(first0.seen);
  const [was, setWas] = useState(first0.was);
  /** Before and after: side by side, or one picture flipped between them. */
  const [flip, setFlip] = useState<'side' | 'before' | 'after'>('side');
  const [hover, setHover] = useState<number | null>(null);
  const [stepped, setStepped] = useState<number | null>(null);
  const [found, setFound] = useState<{ of: ComboChoice | null; lengths: number[]; done: boolean }>({ of: null, lengths: [], done: false });
  /** Set when the combination or its level was changed here: the circuit is then taken from the list once it is whole. */
  const choosing = useRef(false);
  const asked = useMemo((): Asked | null => (tiles === null ? null : { ...choice, tiles }), [choice, tiles]);
  const { job, send, again } = useJob(asked, height);

  useEffect(() => { try { localStorage.setItem(LAYOUT_KEY, layout); } catch { /* no storage */ } }, [layout]);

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
    setWas('');
    setPick(null);
    setStepped(null);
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
  const before = was && text && was.length === text.length && was !== text ? was : null;
  useEffect(() => {
    if (!asked) return;
    const state: PageState = { rule: asked.subset.join(''), combo: asked.combo, level: asked.level, tiles: asked.tiles, height, stack: text ?? sel, layers, chooser, pick, layout, seen, was: before ?? '' };
    const circuit = `${state.rule} ${state.combo} ${state.tiles}`;
    const url = `${location.pathname}?${writeState(state)}`;
    if (written.current !== null && written.current !== circuit && !popped.current) history.pushState(null, '', url);
    else history.replaceState(null, '', url);
    written.current = circuit;
    popped.current = false;
  }, [asked, height, text, sel, layers, chooser, pick, layout, seen, before]);
  useEffect(() => {
    const back = (): void => {
      const s = readState(location.search);
      popped.current = true;
      choosing.current = false;
      setChoice((w) => { const c = { subset: [...s.rule].map(Number), combo: s.combo, level: s.level }; return sameCombo(w, c) && w.level === c.level ? w : c; });
      setTiles(s.tiles); setHeight(s.height); setSel(s.stack); setLayers(s.layers); setChooser(s.chooser); setPick(s.pick); setSeen(s.seen); setWas(s.was);
      if (s.layout) setLayout(s.layout);
    };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);

  const tally = useMemo(() => tallyOf(job.rows, layers), [job.rows, job.version, layers]); // eslint-disable-line react-hooks/exhaustive-deps
  const having = useMemo(() => (pick ? havingOf(job.rows, layers, pick) : []), [job.rows, job.version, layers, pick]); // eslint-disable-line react-hooks/exhaustive-deps
  const everyone = useMemo(() => Array.from({ length: texts?.length ?? 0 }, (_, i) => i), [texts]);

  const circuit = job.circuit;
  const first = useMemo((): StrandState | null => (circuit ? { address: { leaf: circuit.leaf, path: [] }, entry: circuit.entry } : null), [circuit]);
  const nTiles = asked?.tiles ?? 0;
  // before and after keep the levels above the change in place when the top is kept, and the circuit otherwise
  const anchorB: Anchor = before && text && before.slice(-2) === text.slice(-2) ? 'top' : 'circuit';
  const shownB = useDrawn(walker, first, layout === 'b' ? text : null, nTiles, layers, seen, anchorB);
  const shownA = useDrawn(walker, first, layout === 'b' ? null : text, nTiles, layers, seen, 'circuit');
  const shown = layout === 'b' ? shownB : shownA;
  const beforeB = useDrawn(walker, first, layout === 'b' ? (before ?? text) : null, nTiles, layers, seen, anchorB);
  const changed = before && text ? (before.match(/../g) ?? []).findIndex((c, i) => c !== text.slice(2 * i, 2 * i + 2)) + 1 : null;
  /** Level by level: what forgetting each level leaves. */
  const byLevel = useMemo(() => {
    if (layout !== 'c' || !walker || !shown) return null;
    return shown.patch.xray.map((x) => {
      const r = x.level === layers && shown.removed ? shown.removed : remove(walker, shown.patch.states, x.level, BUDGET / 4);
      return { level: x.level, removed: r, ring: ringOf(walker, r.visits), through: throughOf(r) };
    });
  }, [layout, walker, shown, layers]);

  /** Whether the hierarchy drawn gives the thing picked. */
  const here = !!pick && !!shown?.removed && (shown.ring === pick || shown.through.some((p) => p.key === pick));

  const tone = useMemo(
    () => tonesOf([...job.things.values()].filter((t) => t.kind === 'circuit').map((t) => [t.key, t.size] as const), [
      ...[shownA, shownB, beforeB].flatMap((d) => (d?.through ?? []).filter((x) => x.end === 'circuit').map((x) => [x.key, x.length] as const)),
      ...[shownA, shownB, beforeB].flatMap((d) => (d?.ground?.chords ?? []).filter((x) => x.end === 'circuit').map((x) => [x.key, x.length] as const)),
    ]),
    [job.things, job.version, shownA, shownB, beforeB], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const go = (t: string): void => { setWas(''); setStepped(null); setSel(t); };
  /** A change of one level: remembered for before and after, and its level lit. */
  const chosen = (t: string): void => {
    if (!text || t === text) return;
    const k = (text.match(/../g) ?? []).findIndex((c, i) => c !== t.slice(2 * i, 2 * i + 2)) + 1;
    setWas(text);
    setStepped(k || null);
    setSel(t);
  };
  const toggle = (key: string): void => {
    if (pick === key) { setPick(null); return; }
    setPick(key);
    if (key !== 'open' && !key.startsWith('r')) setSeen('up');
    if (!texts || !shown || shown.ring === key || shown.through.some((p) => p.key === key)) return;
    const list = havingOf(job.rows, layers, key);
    if (list.length) go(texts[list[0]]);
  };
  const layersChosen = (k: 1 | 2): void => { if (k !== layers) { setLayers(k); setPick(null); } };
  const heightChosen = (h: number): void => { setHeight(h); setPick(null); setWas(''); };

  const busy = job.phase === 'finding' || job.phase === 'walking' || job.phase === 'working';
  const total = texts?.length ?? 0;
  const lowest = job.stacks?.lowest ?? null;
  const high = job.stacks?.height ?? null;
  const pickedThing = pick ? job.things.get(pick) : undefined;
  const pickedName = pick === 'open' ? nameOf('open', 0) : pickedThing ? nameOf(pickedThing.kind, pickedThing.size, pickedThing.supertiles || pickedThing.size) : (() => { const p = shown?.through.find((x) => x.key === pick); return p ? nameOf(p.end, p.length) : 'this'; })();
  const lit = hover ?? stepped;
  const circuitKeyOf = asked ? `${asked.subset.join('')}/${asked.combo}/${asked.tiles}` : '';

  const levelName = `level-${layers} supertiles`;
  const seenSwitch = (
    <span className="hy-switch" role="group" aria-label="Draw" data-testid="hy-seen">
      <button type="button" aria-pressed={seen === 'tiles'} onClick={() => setSeen('tiles')} data-testid="hy-seen-tiles">tiles</button>
      <button type="button" aria-pressed={seen === 'up'} onClick={() => setSeen('up')} data-testid="hy-seen-up">{levelName}</button>
    </span>
  );

  const throughList = (d: Drawn | null, other: Drawn | null, side: string): JSX.Element | null => {
    if (!d) return null;
    const theirs = other ? new Set([other.ring, ...other.through.map((t) => t.key)]) : null;
    const ringThing = job.things.get(d.ring);
    const supertiles = d.removed?.supertiles ?? 0;
    return (
      <div className="hy-through" data-testid={`hy-through${side}`} data-ring={d.ring}>
        <span className={`hy-chip is-ring${theirs && !theirs.has(d.ring) ? ' is-diff' : ''}`} data-key={d.ring} data-diff={!!theirs && !theirs.has(d.ring)}>
          {d.removed ? nameOf('ring', d.removed.visits.length, supertiles) : `this hierarchy has ${plural(d.patch.world.level, 'level')}`}
          {ringThing?.exact ? ', itself a circuit' : ''}
        </span>
        {d.through.map((p) => (
          <button key={p.key} type="button" className={`hy-chip${theirs && !theirs.has(p.key) ? ' is-diff' : ''}`} aria-pressed={pick === p.key} style={{ ['--tone' as string]: p.end === 'circuit' ? tone(p.key) : 'var(--muted)' }} onClick={() => toggle(p.key)} data-key={p.key} data-diff={!!theirs && !theirs.has(p.key)}>
            <i />{nameOf(p.end, p.length)}, through {count(p.on)} of {count(supertiles)}
            {theirs && !theirs.has(p.key) && <b className="hy-chip__diff">{side === '-before' ? 'only before' : 'only after'}</b>}
          </button>
        ))}
      </div>
    );
  };

  const view = (d: Drawn, testId: string, fitBox: Box, fitKey: string, extra: Partial<Parameters<typeof PatchView>[0]> = {}): JSX.Element => (
    <PatchView patch={d.patch} ground={d.ground} above={d.above} tone={tone} pick={pick} lit={lit} fitBox={fitBox} fitKey={fitKey} subset={asked!.subset} testId={testId} {...extra} />
  );
  const viewNote = (d: Drawn | null): JSX.Element | null => (seen === 'up' && d && d.ground?.level === 0 ? <span className="hy-none" data-testid="hy-none">{d.removed ? (d.removed.visits.length ? 'too few supertiles to draw' : 'inside one supertile') : `this hierarchy has ${plural(d.patch.world.level, 'level')}`}</span> : null);

  // B: linked cameras
  const apiBefore = useRef<PanZoomApi | null>(null);
  const apiAfter = useRef<PanZoomApi | null>(null);
  const link = (to: React.MutableRefObject<PanZoomApi | null>) => (c: Camera): void => { to.current?.setCamera(c); };

  const chooserBlock = asked && texts && text !== null && circuit && (
    <>
      <div className="hy-bar">
        <h2 data-testid="hy-which">Hierarchy {count(at + 1)} of {count(total)}</h2>
        <Stepper id="all" label="hierarchy" at={at} list={everyone} onAt={(i) => go(texts[i])} />
        {layout !== 'c' && (
          <span className="hy-switch" role="group" aria-label="Choose">
            {CHOOSERS.map((c) => <button key={c} type="button" aria-pressed={c === chooser} onClick={() => setChooser(c)} data-testid={`hy-by-${c}`}>{CHOOSER_NAME[c]}</button>)}
          </span>
        )}
      </div>
      {layout !== 'c' && chooser === 'levels' && <LevelPicker texts={texts} text={text} onChoose={chosen} lit={lit} onLit={setHover} />}
      {layout !== 'c' && chooser === 'nested' && <NestedStack texts={texts} text={text} onChoose={chosen} leaf={circuit.leaf} />}
      <div className="hy-bar">
        <span className="hy-spelt" data-testid="hy-spelt">{spelt(circuit.leaf, text)}</span>
        <a href={repeatsHref(asked!, asked!.level, asked!.tiles)} data-testid="hy-repeats-own">repeats</a>
        {shown && <MachineLink subset={asked!.subset} combo={asked!.combo} place={shown.place} tiles={asked!.tiles} />}
      </div>
    </>
  );

  const outcomes = asked && texts && (
    <section className="hy-outcomes" data-testid="hy-outcomes" data-layers={layers} data-worked={tally.worked}>
      <div className="hy-bar">
        <h2>Forget</h2>
        <span className="hy-switch" role="group" aria-label="Layers forgotten">
          {([1, 2] as const).map((k) => <button key={k} type="button" aria-pressed={k === layers} onClick={() => layersChosen(k)} data-testid={`hy-layers-${k}`}>{k === 1 ? 'the bottom layer' : 'the bottom 2 layers'}</button>)}
        </span>
      </div>
      <div className="hy-groups">
        <div className="hy-group" data-testid="hy-rings">
          <span className="hy-group__name">supertiles it passes through</span>
          <div className="hy-cards">
            {tally.rings.map(([key, n]) => { const thing = job.things.get(key); return thing && <Card key={key} thing={thing} hierarchies={n} worked={tally.worked} on={pick === key} asked={asked} tone={tone(key)} onPick={() => toggle(key)} />; })}
            {!tally.rings.length && <span className="shapes-note">…</span>}
          </div>
        </div>
        <div className="hy-group is-wide" data-testid="hy-strands">
          <span className="hy-group__name">circuits through those supertiles</span>
          <div className="hy-cards">
            {tally.strands.map(([key, n]) => { const thing = job.things.get(key); return thing && <Card key={key} thing={thing} hierarchies={n} worked={tally.worked} on={pick === key} asked={asked} tone={tone(key)} onPick={() => toggle(key)} />; })}
            {!tally.strands.length && <span className="shapes-note">{tally.worked ? 'none' : '…'}</span>}
          </div>
        </div>
      </div>
      {tally.open > 0 && (
        <div className={`hy-unknown${pick === 'open' ? ' is-on' : ''}`} data-testid="hy-unknown" data-hierarchies={tally.open}>
          <span><b>{count(tally.open)}</b> not known at {plural(high!, 'level')}: a strand leaves the top supertile</span>
          <button type="button" aria-pressed={pick === 'open'} onClick={() => toggle('open')} data-testid="hy-unknown-pick">step through them</button>
          {lowest !== null && high! < lowest + MOST_ABOVE && <button type="button" className="hy-up" onClick={() => heightChosen(high! + 1)} data-testid="hy-up">Look {plural(high! + 1, 'level')} high</button>}
        </div>
      )}
      {pick && (
        <div className="hy-picked" style={{ ['--tone' as string]: tone(pick) }} data-testid="hy-picked" data-key={pick} data-here={here}>
          <i />
          <span><b>{pickedName}</b>: {plural(having.length, 'hierarchy', 'hierarchies')}{tally.worked < total ? ` of the ${count(tally.worked)} worked out` : ''}{here ? (having.includes(at) ? `, this is number ${count(having.indexOf(at) + 1)}` : ', this is one') : ', not this one'}</span>
          <Stepper id="picked" label="hierarchy with it" at={at} list={having} onAt={(i) => go(texts[i])} />
          <button type="button" onClick={() => setPick(null)} data-testid="hy-clear">Clear</button>
        </div>
      )}
    </section>
  );

  /**
   * What the pictures frame: round the circuit, the same for every hierarchy;
   * with supertiles, round the ones the circuit passes through, and the
   * result picked whole.
   */
  const fitOf = (d: Drawn | null): { box: Box; key: string } | null => {
    if (!d) return null;
    const own = expandBox(d.patch.box, 0.6 * (d.patch.box.max.x - d.patch.box.min.x));
    if (seen === 'tiles' || !d.above) return { box: own, key: `${circuitKeyOf}/tiles` };
    const focus = d.above.passing.find((p) => p.key === pick);
    const ring = d.above.box ?? own;
    return { box: focus ? union(ring, focus.box) : ring, key: `${circuitKeyOf}/up${layers}/${focus ? pick : ''}` };
  };
  const fitA = fitOf(shown);
  const ready = !!(asked && texts && text !== null && circuit && shown);

  let body: JSX.Element | null = null;
  if (ready && layout === 'a') {
    body = (
      <div className="hy-a" data-testid="hy-layout-a">
        <div className="hy-a__view hy-panel" data-testid="hy-removed">
          <div className="hy-bar"><span className="hy-panel__name">{seen === 'tiles' ? plural(asked!.tiles, 'tile') : `${layers === 1 ? 'bottom layer forgotten' : 'bottom 2 layers forgotten'}: ${shown!.removed ? nameOf('ring', shown!.removed.visits.length, shown!.removed.supertiles) : ''}`}</span>{seenSwitch}</div>
          {viewNote(shown)}{view(shown!, 'hy-view', fitA!.box, fitA!.key)}
          {throughList(shown, null, '')}
        </div>
        <div className="hy-a__side">
          <section className="hy-one" data-testid="hy-one" data-at={at + 1} data-text={text}>{chooserBlock}</section>
          {outcomes}
        </div>
      </div>
    );
  } else if (ready && layout === 'b' && shownB && beforeB) {
    const k = changed ?? null;
    let fitB = union(shownB.patch.box, beforeB.patch.box);
    if (k && k >= 2) fitB = union(fitB, union(shownB.patch.xray[k - 2].box, beforeB.patch.xray[k - 2].box));
    fitB = expandBox(fitB, 0.25 * Math.max(fitB.max.x - fitB.min.x, fitB.max.y - fitB.min.y));
    const fitKeyB = `${circuitKeyOf}/${beforeB.patch.text}/${shownB.patch.text}/${seen}${layers}`;
    const side = (d: Drawn, name: 'before' | 'after', api: React.MutableRefObject<PanZoomApi | null>, other: React.MutableRefObject<PanZoomApi | null>, otherD: Drawn): JSX.Element => (
      <div className="hy-panel" data-testid={`hy-${name}`} data-text={d.patch.text}>
        <span className="hy-panel__name">{name === 'before' ? (before ? `before: level ${k} was ${spelt(circuit!.leaf, d.patch.text).split(' in ')[k!]}` : 'change a level to compare') : (before ? `after: level ${k} is ${spelt(circuit!.leaf, d.patch.text).split(' in ')[k!]}` : 'now')}</span>
        {viewNote(d)}{view(d, `hy-view-${name}`, fitB, fitKeyB, { marked: k, apiRef: api, onCameraChange: link(other) })}
        {throughList(d, before ? otherD : null, `-${name}`)}
      </div>
    );
    body = (
      <div className="hy-b" data-testid="hy-layout-b" data-changed={k ?? ''} data-anchor={anchorB}>
        <section className="hy-one" data-testid="hy-one" data-at={at + 1} data-text={text}>{chooserBlock}</section>
        <div className="hy-bar">
          {seenSwitch}
          <span className="hy-switch" role="group" aria-label="Compare">
            <button type="button" aria-pressed={flip === 'side'} onClick={() => setFlip('side')} data-testid="hy-side">side by side</button>
            <button type="button" aria-pressed={flip !== 'side'} onClick={() => setFlip(flip === 'side' ? 'after' : flip)} data-testid="hy-flip">in turn</button>
          </span>
          {flip !== 'side' && (
            <span className="hy-switch" role="group" aria-label="Which">
              <button type="button" aria-pressed={flip === 'before'} onClick={() => setFlip('before')} data-testid="hy-flip-before">before</button>
              <button type="button" aria-pressed={flip === 'after'} onClick={() => setFlip('after')} data-testid="hy-flip-after">after</button>
            </span>
          )}
        </div>
        {flip === 'side' ? (
          <div className="hy-pictures">
            {side(beforeB, 'before', apiBefore, apiAfter, shownB)}
            {side(shownB, 'after', apiAfter, apiBefore, beforeB)}
          </div>
        ) : (
          <div className="hy-flipped">{side(flip === 'before' ? beforeB : shownB, flip, apiAfter, apiBefore, flip === 'before' ? shownB : beforeB)}</div>
        )}
        {outcomes}
      </div>
    );
  } else if (ready && layout === 'c') {
    body = (
      <div className="hy-c" data-testid="hy-layout-c">
        <div className="hy-panel" data-testid="hy-removed">
          <div className="hy-bar"><span className="hy-panel__name">{seen === 'tiles' ? plural(asked!.tiles, 'tile') : `${layers === 1 ? 'bottom layer forgotten' : 'bottom 2 layers forgotten'}`}</span>{seenSwitch}</div>
          {viewNote(shown)}{view(shown!, 'hy-view', fitA!.box, fitA!.key)}
        </div>
        <section className="hy-one" data-testid="hy-one" data-at={at + 1} data-text={text}>
          {chooserBlock}
          <LevelRows texts={texts!} text={text!} onChoose={chosen} lit={lit} onLit={setHover} patch={shown!.patch} byLevel={byLevel} layers={layers} pick={pick} tone={tone}
            onPick={(level, key) => { if (level !== layers) setLayers(level as 1 | 2); setPick(key === pick && level === layers ? null : key); setSeen('up'); }} />
        </section>
        {outcomes}
      </div>
    );
  }

  return (
    <div className="shapes-page hy" data-testid="hierarchies-page" data-layout={layout}>
      <div className="hy-title">
        <h1>Hierarchies</h1>
        <span className="hy-switch" role="group" aria-label="Layout" data-testid="hy-layouts">
          {LAYOUTS.map((l) => <button key={l} type="button" aria-pressed={l === layout} onClick={() => setLayout(l)} data-testid={`hy-layout-${l}-pick`}>{LAYOUT_NAME[l]}</button>)}
        </span>
      </div>

      <header className="hy-top" data-testid="hy-top">
        {walker && circuit && asked && <CircuitPicture walker={walker} found={circuit.found} tiles={asked.tiles} />}
        <div className="hy-top__side">
          <p className="hy-top__name" data-testid="hy-circuit">{asked ? `${plural(asked.tiles, 'tile')} · ${asked.subset.join('')} · ${asked.combo}` : 'no circuit'}</p>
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
            <div className="hy-head">
              <p className="hy-count" data-testid="hy-count" data-total={texts ? total : ''} data-height={high ?? ''}>
                {texts ? <><b>{count(total)}</b> {total === 1 ? 'hierarchy' : 'hierarchies'} <span>{plural(high!, 'level')} high</span></> : job.phase === 'error' || job.phase === 'stopped' ? <b>–</b> : <b>…</b>}
              </p>
              <div className="hy-head__side">
                {job.phase === 'finding' && <span>finding the circuit …</span>}
                {job.phase === 'walking' && job.progress && <span data-testid="hy-progress">tile {count(job.progress.step)} of {count(job.progress.of)}, {plural(job.progress.maxLevel, 'level')} high · {plural(job.progress.stacks, 'hierarchy', 'hierarchies')} so far</span>}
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
                      results from {job.rows.size >= total ? `all ${count(total)}` : `${count(job.rows.size)} of ${count(total)}`}
                      {job.phase === 'working' ? ' …' : ''}
                    </span>
                  )}
                  {texts && !busy && job.rows.size < total && <button type="button" onClick={() => send({ type: 'more' })} data-testid="hy-more">all {count(total)}</button>}
                  {busy && <button type="button" onClick={() => send({ type: 'stop' })} data-testid="hy-stop">Stop</button>}
                  {job.phase === 'stopped' && !texts && <><span data-testid="hy-stopped">stopped</span><button type="button" onClick={again} data-testid="hy-again">Start again</button></>}
                </span>
              </div>
            </div>
          )}
        </div>
      </header>

      <details className="hy-combo" data-testid="hy-combo">
        <summary>Combination {choice.subset.join('')} · {choice.combo}, up to level {choice.level}</summary>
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
      </details>

      {body}
    </div>
  );
}

/** Level by level: per level, its choice, its supertile with the circuit in it, and what forgetting up to it leaves. */
function LevelRows(props: {
  texts: readonly string[]; text: string; onChoose(t: string): void; lit: number | null; onLit(l: number | null): void; patch: Patch;
  byLevel: { level: number; removed: Removed; ring: Ring | null; through: Through[] }[] | null; layers: number; pick: string | null; tone(key: string): string; onPick(level: number, key: string): void;
}): JSX.Element {
  const options = useLevelOptions(props.texts, props.text);
  return (
    <ol className="hy-rowsc" data-testid="hy-level-rows">
      {options.map((o, i) => {
        const level = i + 1;
        const r = props.byLevel?.[i];
        return (
          <li key={level} className={`hy-rowc${props.lit === level ? ' is-lit' : ''}`} data-testid={`hy-rowc-${level}`}>
            <LevelControl texts={props.texts} text={props.text} onChoose={props.onChoose} level={level} options={o} lit={props.lit === level} onLit={props.onLit} />
            {level <= props.patch.xray.length && <LevelPicture patch={props.patch} level={level} />}
            <div className="hy-rowc__left" data-testid={`hy-rowc-${level}-left`}>
              <span className="hy-group__name">forget {plural(level, 'level')}</span>
              {r ? (
                <>
                  <span className="hy-rowc__ring">{r.ring && <RingThumb ring={r.ring} />}{nameOf('ring', r.removed.visits.length, r.removed.supertiles)}</span>
                  <span className="hy-through">
                    {r.through.map((p) => level <= 2 ? (
                      <button key={p.key} type="button" className="hy-chip" aria-pressed={props.pick === p.key && props.layers === level} style={{ ['--tone' as string]: p.end === 'circuit' ? props.tone(p.key) : 'var(--muted)' }} onClick={() => props.onPick(level, p.key)} data-key={p.key}>
                        <i />{nameOf(p.end, p.length)}
                      </button>
                    ) : (
                      <span key={p.key} className="hy-chip" style={{ ['--tone' as string]: p.end === 'circuit' ? props.tone(p.key) : 'var(--muted)' }} data-key={p.key}><i />{nameOf(p.end, p.length)}</span>
                    ))}
                  </span>
                </>
              ) : <span className="shapes-note">…</span>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

