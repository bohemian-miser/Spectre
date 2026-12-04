/**
 * Hierarchies: every stack of supertiles a circuit of the hexagon tiling can
 * sit in, counted, and what each gives when one or two layers are removed
 * from the bottom (`hierarchies/outcomes.ts`): the ring of supertiles left
 * and the strands that run through it one or two levels up. The things that
 * come out are shown once each with how many hierarchies give them; one
 * hierarchy is drawn, chosen in any of three ways (`hierarchies/Choosers.tsx`).
 * The address holds the circuit, the hierarchy and the view
 * (`?rule=023468&combo=140000001&level=5&tiles=57&above=1&h=8381…&layers=1`).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { PanZoom } from '../components';
import { circuitHueColor, idOf, type HexType, type StrandState } from '../core';
import { navHref, navItem } from '../lib/siteNav';
import { walkerOf, type Walker } from './breakdowns/lift';
import { broken, forget, placedIn, supertilesOf } from './breakdowns/starts';
import { LevelPicker, NestedStack, Scroller, spelt, type FilterChoice } from './hierarchies/Choosers';
import { circuitThumb, originalOf, ringOf, type Original, type Ring } from './hierarchies/drawing';
import type { Place, Reply, Request, Row, Thing } from './hierarchies/job';
import { CAP, remove, strandsWith, type WalkProgress } from './hierarchies/outcomes';
import { CHOOSERS, MOST_ABOVE, afterPick, heightsOf, passing, readState, stackOf, writeState, type Chooser, type Filter } from './hierarchies/stacks';
import { addressHref } from './repeats/addressMachine';
import { MACHINE_LABEL } from './repeats/machine';
import { run } from './repeats/repeatsJob';
import { ComboPicker, type ComboChoice } from './shapes/ComboPicker';
import '../styles/shapes.css';
import '../styles/walker.css';
import '../styles/hierarchies.css';

const RULE = [0, 2, 3, 4, 6, 8];
const PRESETS: readonly { combo: string; circuits: readonly (readonly [level: number, tiles: number])[] }[] = [
  { combo: '140000001', circuits: [[3, 60], [5, 57], [4, 303], [6, 447]] },
  { combo: '120000001', circuits: [[5, 516]] },
];
const LEVELS = [2, 3, 4, 5, 6, 7];
/** Hierarchies whose outcomes are worked out before the page waits to be asked for the rest. */
const SAMPLE = 3000;

const count = (n: number): string => n.toLocaleString('en-US');
const plural = (n: number, one: string, many = `${one}s`): string => `${count(n)} ${n === 1 ? one : many}`;
const base = (): string => import.meta.env.BASE_URL;

interface Asked extends ComboChoice { readonly tiles: number }
const sameChoice = (a: ComboChoice, b: ComboChoice): boolean => a.subset.join('') === b.subset.join('') && a.combo === b.combo && a.level === b.level;

type Phase = 'finding' | 'walking' | 'working' | 'idle' | 'stopped' | 'error';

interface Job {
  readonly phase: Phase;
  readonly error: string | null;
  readonly circuit: { readonly leaf: HexType; readonly entry: number; readonly found: Place } | null;
  readonly progress: WalkProgress | null;
  readonly stacks: { readonly texts: readonly string[]; readonly lowest: number; readonly highest: number; readonly cut: number } | null;
  /** Rows by place in the list, and the things met; both grow in place, `version` with them. */
  readonly rows: Map<number, Row>;
  readonly things: Map<string, Thing>;
  readonly version: number;
}

const emptyJob = (): Job => ({ phase: 'finding', error: null, circuit: null, progress: null, stacks: null, rows: new Map(), things: new Map(), version: 0 });

/** The worker for one circuit, and what it has sent. */
function useJob(asked: Asked, above: number): { job: Job; send(r: Request): void } {
  const [job, setJob] = useState<Job>(emptyJob);
  const worker = useRef<Worker | null>(null);
  useEffect(() => {
    setJob(emptyJob());
    const w = new Worker(new URL('./hierarchies/hierarchies.worker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    w.onmessage = (e: MessageEvent<Reply>) => {
      const r = e.data;
      setJob((j) => {
        switch (r.type) {
          case 'circuit': return { ...j, circuit: r, phase: 'walking' };
          case 'progress': return { ...j, progress: r };
          case 'stacks': return { ...j, stacks: r, phase: 'working' };
          case 'rows':
            for (const row of r.rows) j.rows.set(row.at, row);
            for (const t of r.things) j.things.set(t.key, t);
            return { ...j, version: j.version + 1 };
          case 'idle': return { ...j, phase: r.stopped ? 'stopped' : 'idle' };
          case 'error': return { ...j, phase: 'error', error: r.error };
        }
      });
    };
    w.onerror = (e) => setJob((j) => ({ ...j, phase: 'error', error: e.message }));
    w.postMessage({ type: 'open', subset: asked.subset, combo: asked.combo, level: asked.level, tiles: asked.tiles, above, sample: SAMPLE } satisfies Request);
    return () => { w.terminate(); worker.current = null; };
  }, [asked, above]);
  const send = useCallback((r: Request) => {
    worker.current?.postMessage(r);
    if (r.type === 'more') setJob((j) => ({ ...j, phase: 'working' }));
  }, []);
  return { job, send };
}

/** A thing's name. */
function nameOf(t: Thing): string {
  if (t.kind === 'circuit') return plural(t.size, 'tile');
  if (t.kind === 'open') return 'leaves the top supertile';
  if (t.kind === 'cap') return `over ${count(CAP)} tiles`;
  return t.size ? `ring of ${count(t.size)}` : 'inside one supertile';
}

/** Each key once, with the most supertiles any strand of that key runs through. */
function mostOn(things: readonly (readonly [key: string, on: number])[]): [string, number][] {
  const out = new Map<string, number>();
  for (const [key, on] of things) out.set(key, Math.max(out.get(key) ?? 0, on));
  return [...out];
}

interface Tally { readonly key: string; readonly hierarchies: number; readonly on: number; readonly of: number }

/** Per thing that comes out with `layers` removed: how many of the rows give it, and the most supertiles of a ring it runs through. */
function tallyOf(rows: ReadonlyMap<number, Row>, things: ReadonlyMap<string, Thing>, layers: 1 | 2): Tally[] {
  const out = new Map<string, { hierarchies: number; on: number; of: number }>();
  const add = (key: string, on: number, of: number): void => {
    const t = out.get(key);
    if (!t) out.set(key, { hierarchies: 1, on, of });
    else { t.hierarchies++; if (on > t.on) { t.on = on; t.of = of; } }
  };
  for (const row of rows.values()) {
    const p = row.parts[layers - 1];
    add(p.ring, 0, 0);
    for (const [key, on] of mostOn(p.things)) add(key, on, p.supertiles);
  }
  const rank = (key: string): number => ({ ring: 0, circuit: 1, open: 2, cap: 3 })[things.get(key)?.kind ?? 'cap'];
  return [...out].map(([key, t]) => ({ key, ...t })).sort((a, b) => rank(a.key) - rank(b.key) || b.hierarchies - a.hierarchies || b.on - a.on || (things.get(a.key)?.size ?? 0) - (things.get(b.key)?.size ?? 0));
}

const boxView = (b: { min: { x: number; y: number }; max: { x: number; y: number } }): string => `${b.min.x} ${b.min.y} ${b.max.x - b.min.x} ${b.max.y - b.min.y}`;

function RingPicture({ ring, box, toned, over }: { ring: Ring; box?: Ring['box']; toned: boolean; over?: { d: string; tone: string } | null }): JSX.Element {
  return (
    <svg className="hy-ring" viewBox={boxView(box ?? ring.box)} style={{ ['--u' as string]: ring.size }} aria-hidden="true">
      {ring.hexes.map((h, i) => <path key={i} d={h.d} className={`hy-super${h.tone === null || !toned ? ' is-muted' : ''}`} style={h.tone === null || !toned ? undefined : ({ '--tone': circuitHueColor(h.tone) } as CSSProperties)} />)}
      <path d={ring.strand} className="hy-ring__strand" />
      <path d={ring.off} className="hy-ring__strand is-off" />
      {over && <path d={over.d} className="hy-ring__picked" style={{ stroke: over.tone }} data-testid="hy-picked" />}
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

function Outcomes(props: {
  layers: 1 | 2;
  job: Job;
  asked: Asked;
  tones: ReadonlyMap<string, string>;
  filter: Filter | null;
  onFilter(f: Filter | null): void;
}): JSX.Element {
  const { layers, job, asked, filter } = props;
  const tally = useMemo(() => tallyOf(job.rows, job.things, layers), [job.rows, job.things, job.version, layers]); // eslint-disable-line react-hooks/exhaustive-deps
  const worked = job.rows.size;
  return (
    <section className="hy-outcomes" data-testid={`hy-outcomes-${layers}`}>
      <h2>{layers === 1 ? '1 layer removed' : '2 layers removed'} <span className="shapes-note">{tally.length ? plural(tally.length, 'thing') : ''}</span></h2>
      <div className="hy-cards">
        {tally.map((t) => {
          const thing = job.things.get(t.key);
          if (!thing) return null;
          const on = filter?.layers === layers && filter.key === t.key;
          return (
            <div key={t.key} className={`hy-card is-${thing.kind}${on ? ' is-on' : ''}`} style={{ ['--tone' as string]: props.tones.get(t.key) }} data-testid="hy-card" data-key={t.key}>
              <button type="button" className="hy-card__pick" aria-pressed={on} onClick={() => props.onFilter(on ? null : { layers, key: t.key })} title="Show only the hierarchies that give this">
                {thing.ring ? <RingPicture ring={thing.ring} toned={false} /> : thing.thumb ? (
                  <svg className="hy-thumb" viewBox={boxView(thing.thumb.box)} aria-hidden="true"><path d={thing.thumb.d} style={{ strokeWidth: Math.max(0.25, thing.thumb.width / 110) }} /></svg>
                ) : <span className="hy-thumb is-none" aria-hidden="true">{thing.kind === 'open' ? '↗' : '…'}</span>}
                <span className="hy-card__name">{nameOf(thing)}</span>
                <span className="hy-card__n"><b>{count(t.hierarchies)}</b> {t.hierarchies === 1 ? 'hierarchy' : 'hierarchies'}</span>
                <span className="hy-card__bar"><i style={{ width: `${(100 * t.hierarchies) / Math.max(1, worked)}%` }} /></span>
                <span className="shapes-note">
                  {thing.kind === 'ring' ? (thing.size ? (thing.broken ? `${count(thing.broken)} off the pairing` : 'a strand') : '') : `on ${count(t.on)} of ${plural(t.of, 'supertile')}`}
                </span>
              </button>
              {thing.kind === 'circuit' && thing.place && (
                <span className="hy-card__links">
                  <a href={repeatsHref(asked, thing.place.level, thing.size)}>repeats</a>
                  <MachineLink subset={asked.subset} combo={asked.combo} place={thing.place} tiles={thing.size} />
                </span>
              )}
            </div>
          );
        })}
        {!tally.length && <span className="shapes-note">…</span>}
      </div>
    </section>
  );
}

interface Part { readonly raw: number; readonly visits: number; readonly broken: number; readonly original: Original; readonly ring: Ring | null }

/** The circuit in one hierarchy, drawn with one and with two layers removed; null for a part with more layers than the hierarchy has. */
function drawn(walker: Walker, first: StrandState, text: string, tiles: number): { place: Place; states: readonly StrandState[]; parts: (Part | null)[] } | null {
  const stack = stackOf(text);
  if (!stack) return null;
  const strand = placedIn(walker, first, stack, tiles + 1);
  if (strand.end !== 'circuit') return null;
  const states = strand.states;
  const parts = [1, 2].map((layers): Part | null => {
    if (layers > stack.length) return null;
    const f = forget(walker, states, layers);
    const original = originalOf(walker, states, layers, f.visits);
    return { raw: f.raw, visits: f.visits.length, broken: broken(walker, f.visits), original, ring: ringOf(walker, f.visits, supertilesOf(states, layers), original.centres) };
  });
  const a = states[0].address;
  return { place: { root: stack.length ? stack[stack.length - 1].parent : a.leaf, id: idOf(a), entry: first.entry, level: stack.length }, states, parts };
}

function OriginalPicture({ original, fitKey }: { original: Original; fitKey: string }): JSX.Element {
  return (
    <PanZoom className="hy-picture" fitBounds={original.box} fitKey={fitKey} padding={0.02} maxScale={200} showControls ariaLabel="Circuit: wheel or pinch to zoom, drag to pan">
      {(api) => {
        const k = api.camera.scale || 1;
        return (
          <svg data-testid="hy-picture" style={{ ['--hy-strand' as string]: Math.min(0.5, Math.max(0.2, 2.2 / k)), ['--hy-edge' as string]: Math.max(0.09, 1.6 / k) }}>
            <g transform={`translate(${api.camera.x} ${api.camera.y}) scale(${k})`}>
              {original.supertiles.map((s, i) => <path key={i} d={s.d} className={`hy-tiles${s.tone === null ? ' is-muted' : ''}`} style={s.tone === null ? undefined : ({ '--tone': circuitHueColor(s.tone) } as CSSProperties)} />)}
              <path d={original.boundary} className="hy-boundary" />
              <path d={original.strand} className="hy-strand" />
            </g>
          </svg>
        );
      }}
    </PanZoom>
  );
}

export default function HierarchiesPage(): JSX.Element {
  const first = useMemo(() => readState(typeof location === 'undefined' ? '' : location.search), []);
  const firstAsked = useMemo((): Asked => ({ subset: [...first.rule].map(Number), combo: first.combo, level: first.level, tiles: first.tiles }), [first]);
  const [choice, setChoice] = useState<ComboChoice>(firstAsked);
  const [asked, setAsked] = useState<Asked>(firstAsked);
  const [above, setAbove] = useState(first.above);
  const [sel, setSel] = useState(first.stack);
  const [layers, setLayers] = useState<1 | 2>(first.layers);
  const [chooser, setChooser] = useState<Chooser>(first.chooser);
  const [filter, setFilter] = useState<Filter | null>(first.filter);
  const [found, setFound] = useState<{ lengths: number[]; done: boolean }>({ lengths: [], done: false });
  const { job, send } = useJob(asked, above);

  // the circuit lengths of the combination chosen, as they are found
  useEffect(() => {
    setFound({ lengths: [], done: false });
    const listing = run({ type: 'list', choice }, (r) => {
      if (r.type === 'hit') setFound((f) => ({ ...f, lengths: [...f.lengths, r.length].sort((a, b) => a - b) }));
      else setFound((f) => ({ ...f, done: true }));
    });
    return () => listing.cancel();
  }, [choice]);

  const ask = (c: ComboChoice, tiles: number): void => {
    setChoice((was) => (sameChoice(was, c) ? was : c));
    setAsked({ ...c, tiles });
    setSel('');
    setFilter(null);
  };

  const texts = job.stacks?.texts ?? null;
  const index = useMemo(() => new Map((texts ?? []).map((t, i) => [t, i])), [texts]);
  const at = index.get(sel) ?? 0;
  const text = texts?.[at] ?? null;
  const walker = useMemo(() => walkerOf(asked.subset, asked.combo), [asked]);

  useEffect(() => {
    if (text === null) return;
    history.replaceState(null, '', `${location.pathname}?${writeState({ rule: asked.subset.join(''), combo: asked.combo, level: asked.level, tiles: asked.tiles, above, stack: text, layers, chooser, filter })}`);
  }, [asked, above, text, layers, chooser, filter]);

  // the row of the hierarchy shown, ahead of the rest
  const row = job.rows.get(at);
  useEffect(() => {
    if (texts && !row) send({ type: 'want', at });
  }, [texts, at, row, send]);

  const list = useMemo(
    () => passing(texts?.length ?? 0, (i, k) => { const p = job.rows.get(i)?.parts[k - 1]; return p && { ring: p.ring, things: p.things.map(([key]) => key) }; }, filter),
    [texts, filter, job.rows, job.version], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const tones = useMemo(() => new Map([...job.things.keys()].map((key, i) => [key, circuitHueColor(i)])), [job.things, job.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const choices = useMemo(
    () => ([1, 2] as const).flatMap((k) => tallyOf(job.rows, job.things, k).map((t): FilterChoice => ({ filter: { layers: k, key: t.key }, label: `${k} removed: ${nameOf(job.things.get(t.key)!)}`, count: t.hierarchies }))),
    [job.rows, job.things, job.version], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const pick = (f: Filter | null): void => {
    setFilter(f);
    if (!texts) return;
    const passes = passing(texts.length, (i, k) => { const p = job.rows.get(i)?.parts[k - 1]; return p && { ring: p.ring, things: p.things.map(([key]) => key) }; }, f);
    const next = afterPick({ at, layers }, f, passes);
    setLayers(next.layers);
    if (next.at !== at) setSel(texts[next.at]);
  };

  const circuit = job.circuit;
  const shown = useMemo(
    () => (circuit && text !== null ? drawn(walker, { address: { leaf: circuit.leaf, path: [] }, entry: circuit.entry }, text, asked.tiles) : null),
    [walker, circuit, text, asked.tiles],
  );
  const part = shown?.parts[layers - 1] ?? null;
  // the strand picked among the outcomes, drawn over the ring it runs through
  const picked = useMemo(() => {
    const ring = filter && shown?.parts[filter.layers - 1]?.ring;
    if (!filter || !shown || !ring || filter.key.startsWith('r')) return null;
    const d = strandsWith(walker, remove(walker, shown.states, filter.layers, 600000), filter.key).map((s) => circuitThumb(walker, s.states, 6000, ring.by, s.closed).d).join('');
    return d ? { d, tone: tones.get(filter.key) ?? 'currentColor' } : null;
  }, [walker, shown, filter, tones]);
  const heights = useMemo(() => (texts ? [...heightsOf(texts)] : []), [texts]);
  const isAsked = (c: ComboChoice, tiles: number): boolean => sameChoice(asked, c) && asked.tiles === tiles;
  const busy = job.phase === 'finding' || job.phase === 'walking' || job.phase === 'working';

  return (
    <div className="shapes-page hy" data-testid="hierarchies-page">
      <h1>Hierarchies</h1>
      <ComboPicker
        key={`${choice.subset.join('')}-${choice.combo}-${choice.level}`}
        busy={false}
        onAdd={setChoice}
        levels={LEVELS}
        verb="Find circuits of"
        count={false}
        initialRule={choice.subset.join('')}
        initialCombo={choice.combo}
        initialLevel={choice.level}
      />
      <div className="hy-lengths">
        <span className="shapes-note">{choice.subset.join('')} · {choice.combo}, level {choice.level}{found.done ? '' : ' …'}</span>
        <span className="length-chips" data-testid="hy-found">
          {found.lengths.map((tiles) => (
            <button key={tiles} type="button" className={`length-chip${isAsked(choice, tiles) ? ' is-active' : ''}`} onClick={() => ask(choice, tiles)}>{tiles}</button>
          ))}
        </span>
        {found.done && !found.lengths.length && <span className="shapes-note">no circuit found</span>}
        {PRESETS.map((p) => (
          <span key={p.combo} className="length-chips">
            <span className="shapes-note">{p.combo}</span>
            {p.circuits.map(([level, tiles]) => {
              const c = { subset: RULE, combo: p.combo, level };
              return <button key={tiles} type="button" className={`length-chip${isAsked(c, tiles) ? ' is-active' : ''}`} onClick={() => ask(c, tiles)}>{tiles}</button>;
            })}
          </span>
        ))}
      </div>

      <div className="hy-head">
        <p className="hy-count" data-testid="hy-count">
          {texts ? <><b>{count(texts.length)}</b> {texts.length === 1 ? 'hierarchy' : 'hierarchies'} <span>up to {job.stacks!.highest} levels high</span></> : job.phase === 'error' || job.phase === 'stopped' ? <b>–</b> : <b>…</b>}
        </p>
        <div className="hy-head__side">
          <span>{count(asked.tiles)} tiles · {asked.subset.join('')} · {asked.combo}</span>
          {heights.length > 0 && <span data-testid="hy-heights">{heights.map(([h, n]) => `${count(n)} of ${h} levels`).join(' · ')}{job.stacks!.cut ? ` · ${count(job.stacks!.cut)} cut off above level ${job.stacks!.highest}` : ''}</span>}
          {job.phase === 'walking' && job.progress && <span data-testid="hy-progress">tile {count(job.progress.step)} of {count(job.progress.of)} · {plural(job.progress.stacks, 'stack')} up to level {job.progress.maxLevel}</span>}
          {job.phase === 'finding' && <span>finding the circuit …</span>}
          {job.error && <span className="error">{job.error}</span>}
          <span className="hy-head__controls">
            <label>
              up to{' '}
              <select value={above} onChange={(e) => { setAbove(Number(e.target.value)); setSel(''); setFilter(null); }} data-testid="hy-above">
                {Array.from({ length: MOST_ABOVE + 1 }, (_, a) => a).map((a) => <option key={a} value={a}>{job.stacks ? `${job.stacks.lowest + a} levels` : a ? `lowest + ${a}` : 'lowest'}</option>)}
              </select>
            </label>
            {texts && (
              <span data-testid="hy-worked">
                outcomes from {job.rows.size >= texts.length ? `all ${count(texts.length)}` : `${count(job.rows.size)} of ${count(texts.length)}`}
                {job.phase === 'working' ? ' …' : ''}
              </span>
            )}
            {texts && !busy && job.rows.size < texts.length && <button type="button" onClick={() => send({ type: 'more' })} data-testid="hy-more">all {count(texts.length)}</button>}
            {busy && <button type="button" onClick={() => send({ type: 'stop' })} data-testid="hy-stop">Stop</button>}
          </span>
        </div>
      </div>

      {texts && (
        <div className="hy-sets">
          <Outcomes layers={1} job={job} asked={asked} tones={tones} filter={filter} onFilter={pick} />
          <Outcomes layers={2} job={job} asked={asked} tones={tones} filter={filter} onFilter={pick} />
        </div>
      )}

      {texts && text !== null && circuit && (
        <section className="hy-one" data-testid="hy-one">
          <div className="hy-bar">
            <h2>Hierarchy {count(at + 1)} of {count(texts.length)}</h2>
            <span className="hy-switch" role="group" aria-label="Choose by">
              {CHOOSERS.map((c) => <button key={c} type="button" aria-pressed={c === chooser} onClick={() => setChooser(c)} data-testid={`hy-by-${c}`}>{c}</button>)}
            </span>
            <span className="hy-spelt" data-testid="hy-spelt">{spelt(circuit.leaf, text)}</span>
            <a href={repeatsHref(asked, asked.level, asked.tiles)}>repeats</a>
            {shown && <MachineLink subset={asked.subset} combo={asked.combo} place={shown.place} tiles={asked.tiles} />}
          </div>
          {chooser === 'picker' && <LevelPicker texts={texts} text={text} highest={job.stacks!.highest} onChoose={setSel} />}
          {chooser === 'stack' && <NestedStack texts={texts} text={text} highest={job.stacks!.highest} onChoose={setSel} leaf={circuit.leaf} />}
          {chooser === 'scroller' && <Scroller texts={texts} at={at} list={list} filter={filter} worked={job.rows.size} choices={choices} onAt={(i) => setSel(texts[i])} onFilter={pick} />}

          {shown && (
            <div className="hy-pictures">
              <div className="hy-panel">
                <span className="hy-panel__name">{count(asked.tiles)} tiles, level-{layers} supertiles outlined</span>
                {part && <OriginalPicture original={part.original} fitKey={`${asked.combo}/${asked.tiles}/${text}/${layers}`} />}
              </div>
              {([1, 2] as const).map((k) => {
                const p = shown.parts[k - 1];
                const through = row?.parts[k - 1];
                return (
                  <div key={k} className={`hy-panel is-ring${k === layers ? ' is-on' : ''}`} data-testid={`hy-removed-${k}`}>
                    <button type="button" className="hy-panel__pick" aria-pressed={k === layers} onClick={() => setLayers(k)}>
                      <span className="hy-panel__name">{k === 1 ? '1 layer removed' : '2 layers removed'}</span>
                      {p?.ring ? <RingPicture ring={p.ring} box={p.original.box} toned={k === layers} over={filter?.layers === k ? picked : null} /> : <span className="hy-ring is-none">{p ? 'inside one supertile' : 'no such layer'}</span>}
                    </button>
                    {p && p.visits > 0 && (
                      <span className="shapes-note">
                        {plural(p.visits, 'supertile')} in the ring{p.raw > p.visits ? `, ${count(p.raw)} before cancelling` : ''}{p.broken ? `, ${count(p.broken)} off the pairing` : ''}
                      </span>
                    )}
                    <span className="hy-through" data-testid={`hy-through-${k}`}>
                      {through ? mostOn(through.things).map(([key, on]) => {
                        const thing = job.things.get(key);
                        return thing && <span key={key} className="hy-chip" style={{ ['--tone' as string]: tones.get(key) }}><i />{nameOf(thing)}, on {count(on)}</span>;
                      }) : p && p.visits > 0 ? <span className="shapes-note">…</span> : null}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
