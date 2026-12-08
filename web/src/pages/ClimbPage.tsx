/**
 * Climb: the metatiles of every type and level in a grid. Pick a line, and
 * every line it is part of in the levels above lights up, over every parent
 * a supertile can have or along one seeded chain of parents, until each
 * path closes. Pick a lit line or a closing to see one path to it in the
 * Meta Explorer's view, on a tiling whose supertiles are the path's: zoom
 * out and each supertile morphs into the next (`climb/model.ts`,
 * `lib/hierarchy/`, `metaExplorer/MetaCanvas.tsx`).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HEX_TYPES, comboToMatchingIndices, leafOrder, matchingIndicesToCombo, normalizeMatchingVector, validEdgeSubsets, type HexType } from '../core';
import { ComboBar } from '../components/controls/ComboBar';
import { LevelGrid, type GridMarks } from '../components/hierarchy/LevelGrid';
import type { Fate } from '../lib/hierarchy/fates';
import type { EndKind, LineAt, Step } from '../lib/hierarchy/graph';
import { TypeIcon } from './strongHarmonics/SupertilePicture';
import { pathPlace, type Column, type PathStep, type Pick, type Tile } from './climb/model';
import type { End, FromWorker, ToWorker } from './climb/protocol';
import { MetaCanvas } from './metaExplorer/MetaCanvas';
import type { MetaView } from './metaExplorer/view/metaView';
import '../styles/climb.css';

interface Choice { readonly rule: string; readonly combo: string }
const START: Choice = { rule: '023468', combo: '110000001' };
const LINE: Choice = { rule: '128', combo: '010100000' };
const HEX = ['hex'] as const;
const NINE = leafOrder('hex').length;
const TAIL_FREE = new Set(validEdgeSubsets('hex').map((v) => v.edges.join('')));
/** Levels built when a combination is picked; more are built on request. */
const FIRST_LEVELS = 6;
/** Climbing over every parent, the view's chain goes on above a path's end as this seeded chain. */
const ABOVE_SEED = 1;

const pickerOf = (c: Choice): { subset: readonly number[]; matching: readonly number[] } => {
  const subset = [...c.rule].map(Number);
  return { subset, matching: comboToMatchingIndices('hex', subset, c.combo.padEnd(NINE, '0').slice(0, NINE)) };
};

function readUrl(search: string): { choice: Choice; pick: Pick; depoked: boolean; corners: boolean } {
  const q = new URLSearchParams(search);
  const rule = q.get('rule') ?? '', combo = q.get('combo') ?? '';
  const choice = /^[0-8]{1,9}$/.test(rule) && /^[0-9]{9}$/.test(combo) ? { rule, combo } : START;
  const seed = Number(q.get('seed'));
  const pick: Pick = q.get('mode') === 'seed' ? { kind: 'seed', seed: Number.isInteger(seed) ? seed : 1 } : { kind: 'all' };
  return { choice, pick, depoked: q.get('depoke') === '1', corners: q.get('depoke') === '1' && q.get('corners') === '1' };
}

const levelName = (l: number): string => (l === 0 ? 'tile' : `L${l}`);

/** The kinds of end the paths can be filtered by: Stays open is split in two where the fates of the top lines are known. */
const KINDS: readonly { readonly kind: EndKind; readonly label: string; readonly title: string }[] = [
  { kind: 'all', label: 'All', title: 'Every path' },
  { kind: 'closes', label: 'Closes', title: 'Paths that end in a circuit closing, up to the top level built' },
  { kind: 'open', label: 'Stays open', title: 'Paths still open at the top level built' },
  { kind: 'never', label: 'Never closes', title: 'Paths still open at the top level built whose line there closes on no chain of parents' },
  { kind: 'sofar', label: 'Open so far', title: 'Paths still open at the top level built whose line there may yet close' },
];
const closesFor = (k: EndKind): boolean => k === 'all' || k === 'closes';
type Ways = ReadonlyMap<number, ReadonlyMap<string, bigint>>;
const fmt = (n: string): string => (n.length > 15 ? `${n.slice(0, 3)}e${n.length - 1}` : BigInt(n).toLocaleString('en-US'));

/** A way up as text: the slot, and each edge the line is handed across. */
const stepText = (s: Step): string => `slot ${s.link.slot} of ${s.link.parent}${s.hops.map((h) => `, across its edge ${h.edge} to a ${h.to}`).join('')}`;
const stepKey = (s: Step): string => stepText(s);

function fateText(f: Fate, depoked: boolean): string {
  // on depoked metatiles a line can be handed to a neighbour, and every neighbour that can lie there is taken
  const chains = depoked ? 'chain of parents and neighbours' : 'chain of parents';
  const some = depoked ? 'chains of parents and neighbours' : 'chains of parents';
  if (f.kind === 'always') return `Closes on every ${chains}, within ${f.within} ${f.within === 1 ? 'level' : 'levels'}.`;
  if (f.kind === 'never') return `Closes on no ${chains}.`;
  const steps = (ls: readonly Step[]): string => ls.map(stepText).join(', ');
  const { prefix } = f.escape;
  // the cycle as its shortest repeating word
  const all = f.escape.cycle;
  const p = all.findIndex((_, n) => n > 0 && all.length % n === 0 && all.every((l, i) => stepKey(l) === stepKey(all[i % n])));
  const cycle = p > 0 ? all.slice(0, p) : all;
  return `Closes on some ${some}. One that never closes: ${prefix.length ? `${steps(prefix)}, then ` : ''}${steps(cycle)}, repeating.`;
}

export default function ClimbPage(): JSX.Element {
  const first = useMemo(() => readUrl(window.location.search), []);
  const [choice, setChoice] = useState<Choice>(first.choice);
  const [picker, setPicker] = useState(() => pickerOf(first.choice));
  const show = useCallback((c: Choice) => { setPicker(pickerOf(c)); setChoice(c); }, []);
  const [pick, setPick] = useState<Pick>(first.pick);
  const [depoked, setDepoked] = useState(first.depoked);
  const [corners, setCorners] = useState(first.corners);
  /** How many full lines the depoked line picked is made of, by `level|type|low`. */
  const [full, setFull] = useState<{ key: string; lines: number } | null>(null);
  const [built, setBuilt] = useState(FIRST_LEVELS);
  const [tiles, setTiles] = useState<ReadonlyMap<number, readonly Tile[]>>(new Map());
  const [size, setSize] = useState(110);
  const [start, setStart] = useState<LineAt | null>(null);
  const [columns, setColumns] = useState<ReadonlyMap<number, Column>>(new Map());
  const [climbed, setClimbed] = useState<{ top: number; done: boolean; fate: Fate | null } | null>(null);
  const [end, setEnd] = useState<End | null>(null);
  const [pathIndex, setPathIndex] = useState(0n);
  /** The whole path through `end` found last, the end picked and where the path ends: the view keeps showing it while the next one is found. */
  const [path, setPath] = useState<{ steps: readonly PathStep[]; end: End; last: End } | null>(null);
  const [filter, setFilter] = useState<EndKind>('all');
  /** Ways on from each line to an end of each kind, once the climb has reached its top. */
  const [onward, setOnward] = useState<{ top: number; kinds: ReadonlyMap<EndKind, Ways> } | null>(null);
  /** What the selected line is made of below it: by `type|level`, the lines and how many pieces. */
  const [pieces, setPieces] = useState<{ line: LineAt; at: ReadonlyMap<string, { lows: ReadonlySet<number>; count: bigint }> } | null>(null);
  const [follow, setFollow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const viewRef = useRef<MetaView | null>(null);
  const climbId = useRef(0);
  /** The line whose pieces are wanted, as `level|type|low`. */
  const piecesFor = useRef('');
  const comboRef = useRef({ combo: choice.combo, depoked, corners });
  comboRef.current = { combo: choice.combo, depoked, corners };

  const send = (m: ToWorker): void => workerRef.current?.postMessage(m);

  useEffect(() => {
    const w = new Worker(new URL('./climb/climb.worker.ts', import.meta.url), { type: 'module' });
    workerRef.current = w;
    w.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data;
      if (m.type === 'tiles') {
        if (m.combo === comboRef.current.combo && m.depoked === comboRef.current.depoked && m.corners === comboRef.current.corners) setTiles((prev) => new Map(prev).set(m.level, m.tiles));
      } else if (m.type === 'column') {
        if (m.id === climbId.current) setColumns((prev) => new Map(prev).set(m.column.level, m.column));
      } else if (m.type === 'climbed') {
        if (m.id === climbId.current) setClimbed({ top: m.top, done: m.done, fate: m.fate });
      } else if (m.type === 'path') {
        if (m.id === climbId.current) setPath({ steps: m.steps, end: m.end, last: m.last });
      } else if (m.type === 'onward') {
        if (m.id === climbId.current) setOnward({ top: m.top, kinds: new Map(Object.entries(m.kinds).map(([k, v]) => [k as EndKind, new Map(v!.map(([l, list]) => [l, new Map(list.map(([key, n]) => [key, BigInt(n)]))]))])) });
      } else if (m.type === 'pieces') {
        if (`${m.line.level}|${m.line.type}|${m.line.low}` !== piecesFor.current) return;
        const at = new Map<string, { lows: Set<number>; count: bigint }>();
        for (const { level, lines } of m.levels) for (const x of lines) {
          const key = `${x.type}|${level}`;
          const c = at.get(key) ?? { lows: new Set<number>(), count: 0n };
          c.lows.add(x.low);
          c.count += BigInt(x.count);
          at.set(key, c);
        }
        setPieces({ line: m.line, at });
      } else if (m.type === 'full') {
        setFull({ key: `${m.line.level}|${m.line.type}|${m.line.low}`, lines: m.lines });
      } else if (m.type === 'error') setError(m.message);
    };
    return () => { w.terminate(); workerRef.current = null; };
  }, []);

  // a new combination, or full or depoked metatiles: everything starts again
  useEffect(() => {
    setTiles(new Map()); setStart(null); setBuilt(FIRST_LEVELS); setError(null);
    send({ type: 'combo', rule: [...choice.rule].map(Number), combo: choice.combo, depoked, corners });
    send({ type: 'build', upTo: FIRST_LEVELS });
  }, [choice, depoked, corners]);
  useEffect(() => { send({ type: 'build', upTo: built }); }, [built]);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    q.set('rule', choice.rule); q.set('combo', choice.combo);
    if (pick.kind === 'seed') { q.set('mode', 'seed'); q.set('seed', String(pick.seed)); } else { q.delete('mode'); q.delete('seed'); }
    if (depoked) q.set('depoke', '1'); else q.delete('depoke');
    if (depoked && corners) q.set('corners', '1'); else q.delete('corners');
    window.history.replaceState(null, '', `${window.location.pathname}?${q}`);
  }, [choice, pick, depoked, corners]);

  // a new start or way of picking parents: a new climb
  useEffect(() => {
    climbId.current++;
    setColumns(new Map()); setClimbed(null); setEnd(null); setPath(null); setOnward(null);
    if (start) send({ type: 'climb', id: climbId.current, start, pick, top: built });
  }, [start, pick]);
  // more levels built: the same climb goes on
  useEffect(() => { if (start) send({ type: 'climb', id: climbId.current, start, pick, top: built }); }, [built]);

  // Never closes and Open so far need the fates of the top lines; without them they are Stays open
  const fates = !!onward?.kinds.has('never');
  const kind: EndKind = (filter === 'never' || filter === 'sofar') && !fates ? 'open' : filter;
  const ways: Ways | null = onward?.kinds.get(kind) ?? null;
  /** Whether a line or closing is on a path of the kind shown; everything is while the climb is still going. */
  const onPath = useCallback((level: number, key: string, closes: boolean): boolean => {
    if (closes) return closesFor(kind);
    const n = ways?.get(level)?.get(key);
    return n === undefined || n > 0n;
  }, [kind, ways]);

  /** Whole paths through the end picked that end in the kind shown: paths to it times ways on from it. */
  const endPaths = useMemo(() => {
    if (!end || !ways) return null;
    const c = columns.get(end.level);
    const x = end.closes ? c?.closes.find((y) => y.type === end.type && y.circuit === end.index) : c?.lines.find((y) => y.type === end.type && y.low === end.index);
    if (!x) return null;
    const on = end.closes ? (closesFor(kind) ? 1n : 0n) : ways.get(end.level)?.get(`${end.type}|${end.index}`) ?? 0n;
    return BigInt(x.paths) * on;
  }, [end, columns, ways, kind]);

  // a filter the end picked is not on takes the end away; a filter or a new top starts the stepping again
  useEffect(() => {
    if (end && endPaths === 0n) setEnd(null);
    setPathIndex((i) => (endPaths !== null && i < endPaths ? i : 0n));
  }, [endPaths]);
  useEffect(() => { setPathIndex(0n); }, [kind]);

  useEffect(() => {
    if (!end) { setPath(null); return; }
    if (endPaths !== null && endPaths > 0n && pathIndex < endPaths) send({ type: 'path', id: climbId.current, end, index: pathIndex.toString(), kind });
  }, [end, pathIndex, kind, endPaths]);

  // the line picked last, a lit line above or the start, and what it is made of below
  const selected: LineAt | null = end && !end.closes ? { level: end.level, type: end.type, low: end.index } : start;
  const selectedKey = selected ? `${selected.level}|${selected.type}|${selected.low}` : '';
  useEffect(() => {
    setPieces(null);
    piecesFor.current = selectedKey;
    if (selected) send({ type: 'pieces', id: climbId.current, line: selected });
    if (selected && depoked) send({ type: 'full', line: selected });
  }, [selectedKey]);
  const fullHere = depoked && full?.key === selectedKey ? full.lines : null;

  // the whole path in the Meta Explorer's view: its chain, and the line picked lit
  const shown = useMemo(() => (path && start ? pathPlace(start, path.steps, path.end, pick, ABOVE_SEED, depoked) : null), [path]);

  const levels = useMemo(() => [...tiles.keys()].sort((a, b) => a - b), [tiles]);
  const tileAt = useCallback((T: string, l: number) => tiles.get(l)?.[HEX_TYPES.indexOf(T as HexType)], [tiles]);

  const marks = useMemo(() => {
    const out = new Map<string, { lit: Set<number>; closes: number }>();
    for (const c of columns.values()) {
      for (const x of c.lines) {
        if (!onPath(c.level, `${x.type}|${x.low}`, false)) continue;
        const tile = tiles.get(c.level)?.[HEX_TYPES.indexOf(x.type)];
        if (!tile) continue;
        const key = `${x.type}|${c.level}`;
        const m = out.get(key) ?? { lit: new Set<number>(), closes: 0 };
        m.lit.add(tile.lows.indexOf(x.low));
        out.set(key, m);
      }
      for (const x of c.closes) {
        if (!onPath(c.level, '', true)) continue;
        const key = `${x.type}|${c.level}`;
        const m = out.get(key) ?? { lit: new Set<number>(), closes: 0 };
        m.closes++;
        out.set(key, m);
      }
    }
    return out;
  }, [columns, tiles, onPath]);

  const marksAt = useCallback((T: string, l: number): GridMarks | undefined => {
    const m = marks.get(`${T}|${l}`);
    const tile = tileAt(T, l);
    const isStart = start && start.type === T && start.level === l;
    const isEnd = end && !end.closes && end.type === T && end.level === l;
    const picked = isEnd && tile ? tile.lows.indexOf(end.index) : isStart && tile ? tile.lows.indexOf(start.low) : null;
    const p = pieces?.at.get(`${T}|${l}`);
    const below = p && tile ? new Set([...p.lows].map((low) => tile.lows.indexOf(low))) : undefined;
    if (!m && picked === null && !below) return undefined;
    return { lit: m?.lit, below, pieces: p ? p.count.toString() : undefined, closes: m?.closes ?? 0, picked, closePicked: !!end?.closes && end.type === T && end.level === l };
  }, [marks, tileAt, start, end, pieces]);

  const onLine = (T: string, l: number, i: number): void => {
    const tile = tileAt(T, l);
    if (!tile) return;
    const low = tile.lows[i];
    const m = marks.get(`${T}|${l}`);
    // a lit line above the start: show a path to it; anything else starts a new climb
    if (start && l > start.level && m?.lit.has(i)) { setPathIndex(0n); setEnd({ level: l, type: T as HexType, closes: false, index: low }); return; }
    setStart({ level: l, type: T as HexType, low });
  };

  const closesIn = (T: string, l: number): Column['closes'] => (closesFor(kind) ? columns.get(l)?.closes.filter((x) => x.type === T) ?? [] : []);
  const onCloses = (T: string, l: number): void => {
    const list = closesIn(T, l);
    if (list.length === 0) return;
    // the next circuit of the cell each time
    const now = end?.closes && end.type === T && end.level === l ? list.findIndex((x) => x.circuit === end.index) : -1;
    setPathIndex(0n);
    setEnd({ level: l, type: T as HexType, closes: true, index: list[(now + 1) % list.length].circuit });
  };

  const head = (l: number): JSX.Element => {
    const c = columns.get(l);
    const shownLines = c?.lines.filter((x) => onPath(l, `${x.type}|${x.low}`, false)) ?? [];
    const lines = shownLines.length, closes = c && closesFor(kind) ? c.closes.length : 0;
    // paths reaching this level that go on to an end of the kind shown
    const paths = shownLines.reduce((a, x) => a + BigInt(x.paths), 0n);
    return (
      <span data-lines={lines} data-closes={closes} data-paths={paths.toString()}>
        <b>{levelName(l)}</b>
        {c && start && l > start.level ? <small>{lines} {lines === 1 ? 'line' : 'lines'}{closes > 0 ? `, ${closes} closed` : ''}{pick.kind === 'all' ? `, ${fmt(paths.toString())} paths` : ''}</small> : null}
      </span>
    );
  };

  const pickedRule = picker.subset.join('');
  const pickedCombo = matchingIndicesToCombo('hex', picker.subset, picker.matching);
  const drawable = picker.subset.length > 0 && TAIL_FREE.has(pickedRule) && pickedCombo !== null;
  const building = levels.length > 0 && levels[levels.length - 1] < built;
  const climbing = start !== null && climbed === null;

  return (
    <div className="cl-page">
      <div className="cl-top">
        <h1>Climb</h1>
        <span className="cl-now" data-testid="cl-now">{choice.rule} · {choice.combo}</span>
        <button type="button" data-testid="cl-preset-start" aria-pressed={choice.rule === START.rule && choice.combo === START.combo} onClick={() => show(START)}>{START.rule} · {START.combo}</button>
        <button type="button" data-testid="cl-preset-line" aria-pressed={choice.rule === LINE.rule && choice.combo === LINE.combo} onClick={() => show(LINE)}>Infinite line: {LINE.rule} · {LINE.combo}</button>
        {drawable ? null : <span className="cl-note is-warn" data-testid="cl-undrawn">{picker.subset.length > 0 && !TAIL_FREE.has(pickedRule) ? 'This rule leaves loose ends; the grid stays on the last combination.' : 'Some tile has no pairing yet; the grid stays on the last combination.'}</span>}
      </div>
      <div className="cl-combo">
        <ComboBar
          family="hex"
          subset={picker.subset}
          matching={picker.matching}
          families={HEX}
          nonCrossingOnly
          tilesInRow
          onChange={(next) => {
            const matching = normalizeMatchingVector('hex', next.subset, next.matching);
            setPicker({ subset: next.subset, matching });
            const rule = next.subset.join(''), combo = matchingIndicesToCombo('hex', next.subset, matching);
            if (next.subset.length > 0 && TAIL_FREE.has(rule) && combo !== null) setChoice({ rule, combo });
          }}
        />
      </div>

      <div className="cl-controls" data-testid="cl-controls">
        <span className="cl-pair" role="group" aria-label="Parents">
          <button type="button" data-testid="cl-mode-all" aria-pressed={pick.kind === 'all'} onClick={() => setPick({ kind: 'all' })}>All parents</button>
          <button type="button" data-testid="cl-mode-seed" aria-pressed={pick.kind === 'seed'} onClick={() => setPick({ kind: 'seed', seed: pick.kind === 'seed' ? pick.seed : 1 })}>Fixed seed</button>
        </span>
        {pick.kind === 'seed' ? (
          <label className="cl-check">
            Seed
            <input type="number" data-testid="cl-seed" value={pick.seed} step={1} onChange={(e) => { const v = Math.trunc(Number(e.target.value)); if (Number.isFinite(v)) setPick({ kind: 'seed', seed: v }); }} />
          </label>
        ) : null}
        <label className="cl-check">
          Size
          <input type="range" data-testid="cl-size" min={60} max={400} step={10} value={size} onChange={(e) => setSize(Number(e.target.value))} />
        </label>
        <span className="cl-pair" role="group" aria-label="Paths">
          {KINDS.filter((k) => (fates ? k.kind !== 'open' : k.kind !== 'never' && k.kind !== 'sofar')).map((k) => (
            <button key={k.kind} type="button" data-testid={`cl-filter-${k.kind}`} aria-pressed={kind === k.kind} title={k.title} onClick={() => setFilter(k.kind)}>{k.label}</button>
          ))}
        </span>
        <span className="cl-pair" role="group" aria-label="Metatiles">
          <button type="button" data-testid="cl-raw" aria-pressed={!depoked} title="The full metatiles" onClick={() => { setDepoked(false); setCorners(false); }}>Raw</button>
          <button type="button" data-testid="cl-depoked" aria-pressed={depoked} title="The metatiles with every poke moved across its edge (depoke)" onClick={() => setDepoked(true)}>Depoked</button>
          <button type="button" data-testid="cl-corners" aria-pressed={depoked && corners} disabled={!depoked} title="Also take off the circles of three arcs round a corner" onClick={() => setCorners(!corners)}>Corner circles removed</button>
        </span>
        <button type="button" data-testid="cl-clear" disabled={!start} onClick={() => setStart(null)}>Clear</button>
      </div>
      <div className="cl-status" data-testid="cl-status">
        {building ? <span className="cl-note" data-testid="cl-building">Building level {(levels[levels.length - 1] ?? -1) + 1}…</span> : null}
        {climbing ? <span className="cl-note" data-testid="cl-climbing">Climbing…</span> : null}
        {start ? (
          <span className="cl-note" data-testid="cl-start" data-level={start.level} data-type={start.type} data-low={start.low}>
            From {start.type} {levelName(start.level)}, line {start.low}{climbed ? (climbed.done ? `: every path has closed by L${climbed.top}.` : `: paths still open at L${climbed.top}.`) : ''}
          </span>
        ) : <span className="cl-note" data-testid="cl-hint">Tap a line.</span>}
        {selected && fullHere !== null ? <span className="cl-note" data-testid="cl-full" data-lines={fullHere}>{selected.type} {levelName(selected.level)} line {selected.low} is {fullHere.toLocaleString('en-US')} full {fullHere === 1 ? 'line' : 'lines'}.</span> : null}
        {climbed?.fate ? <span className="cl-note" data-testid="cl-fate" data-kind={climbed.fate.kind}>{fateText(climbed.fate, depoked)}</span> : null}
        {error ? <span className="cl-note is-warn" data-testid="cl-error">{error}</span> : null}
      </div>

      <LevelGrid
        testid="cl-grid"
        types={HEX_TYPES}
        levels={levels}
        tile={tileAt}
        marks={marksAt}
        head={head}
        rowLabel={(T) => <><TypeIcon type={T as HexType} size={16} />{T}</>}
        size={size}
        onLine={onLine}
        onCloses={onCloses}
        after={<button type="button" className="cl-more" data-testid="cl-more" disabled={building} title={`Build level ${built + 1}`} onClick={() => setBuilt((b) => b + 1)}>+ {levelName(built + 1)}</button>}
      />

      {end ? (
        <section className="cl-path" data-testid="cl-path" data-level={end.level} data-type={end.type} data-closes={end.closes} data-index={end.index}>
          <div className="cl-path__head">
            <b>{end.type} {levelName(end.level)}, {end.closes ? `circuit ${end.index}` : `line ${end.index}`}</b>
            {endPaths !== null ? (
              <span className="cl-pathpick">
                <button type="button" data-testid="cl-path-prev" disabled={pathIndex === 0n} onClick={() => setPathIndex((i) => i - 1n)}>◀</button>
                <span data-testid="cl-path-index" data-index={pathIndex.toString()} data-of={endPaths.toString()}>path {fmt((pathIndex + 1n).toString())} of {fmt(endPaths.toString())}</span>
                <button type="button" data-testid="cl-path-next" disabled={pathIndex + 1n >= endPaths} onClick={() => setPathIndex((i) => i + 1n)}>▶</button>
              </span>
            ) : null}
          </div>
          {path ? (
            <ol className="cl-steps" data-testid="cl-steps">
              {path.steps.map((s, i) => {
                const level = s.line.level + 1;
                const parent = i + 1 < path.steps.length ? path.steps[i + 1].line : null;
                const last = path.last;
                return (
                  <li key={i}>
                    <button type="button" data-testid="cl-step" data-level={level} title={`Zoom to level ${level}`} onClick={() => viewRef.current?.zoomTo(level)}>
                      {s.line.type} {levelName(s.line.level)} line {s.line.low} → slot {s.link.slot} of {s.link.parent} {levelName(level)}{s.hops.map((h) => `, across its edge ${h.edge} to a ${h.to}`).join('')}{parent ? `, line ${parent.low}` : last.closes ? `, circuit ${last.index}` : `, line ${last.index}`}
                    </button>
                  </li>
                );
              })}
            </ol>
          ) : <p className="cl-note">Finding the path…</p>}
          {shown ? <MetaCanvas rule={choice.rule} combo={choice.combo} place={shown.place} line={shown.line} depoke={depoked} follow={follow} onFollow={setFollow} viewRef={viewRef} className="cl-meta" /> : null}
        </section>
      ) : null}
    </div>
  );
}
