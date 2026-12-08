/**
 * Climb: the metatiles of every type and level in a grid. Pick a line, and
 * every line it is part of in the levels above lights up, over every parent
 * a supertile can have or along one seeded chain of parents, until each
 * path closes. Pick a lit line or a closing to see one path to it, a
 * supertile at a time (`climb/model.ts`, `lib/hierarchy/`).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HEX_TYPES, comboToMatchingIndices, leafOrder, matchingIndicesToCombo, normalizeMatchingVector, validEdgeSubsets, type HexType } from '../core';
import { ComboBar } from '../components/controls/ComboBar';
import { LevelGrid, type GridMarks } from '../components/hierarchy/LevelGrid';
import type { Fate } from '../lib/hierarchy/fates';
import type { LineAt } from '../lib/hierarchy/graph';
import { TypeIcon } from './strongHarmonics/SupertilePicture';
import type { Column, PathStep, Pick, Supertile, Tile } from './climb/model';
import type { End, FromWorker, ToWorker } from './climb/protocol';
import { PathView } from './climb/PathView';
import '../styles/climb.css';

interface Choice { readonly rule: string; readonly combo: string }
const START: Choice = { rule: '023468', combo: '110000001' };
const LINE: Choice = { rule: '128', combo: '010100000' };
const HEX = ['hex'] as const;
const NINE = leafOrder('hex').length;
const TAIL_FREE = new Set(validEdgeSubsets('hex').map((v) => v.edges.join('')));
/** Levels built when a combination is picked; more are built on request. */
const FIRST_LEVELS = 4;

const pickerOf = (c: Choice): { subset: readonly number[]; matching: readonly number[] } => {
  const subset = [...c.rule].map(Number);
  return { subset, matching: comboToMatchingIndices('hex', subset, c.combo.padEnd(NINE, '0').slice(0, NINE)) };
};

function readUrl(search: string): { choice: Choice; pick: Pick } {
  const q = new URLSearchParams(search);
  const rule = q.get('rule') ?? '', combo = q.get('combo') ?? '';
  const choice = /^[0-8]{1,9}$/.test(rule) && /^[0-9]{9}$/.test(combo) ? { rule, combo } : START;
  const seed = Number(q.get('seed'));
  const pick: Pick = q.get('mode') === 'seed' ? { kind: 'seed', seed: Number.isInteger(seed) ? seed : 1 } : { kind: 'all' };
  return { choice, pick };
}

const levelName = (l: number): string => (l === 0 ? 'tile' : `L${l}`);
const fmt = (n: string): string => (n.length > 15 ? `${n.slice(0, 3)}e${n.length - 1}` : BigInt(n).toLocaleString('en-US'));

function fateText(f: Fate): string {
  if (f.kind === 'always') return `Closes on every chain of parents, within ${f.within} ${f.within === 1 ? 'level' : 'levels'}.`;
  if (f.kind === 'never') return 'Closes on no chain of parents.';
  const links = (ls: readonly { slot: number; parent: string }[]): string => ls.map((l) => `slot ${l.slot} of ${l.parent}`).join(', ');
  const { prefix } = f.escape;
  // the cycle as its shortest repeating word
  const all = f.escape.cycle;
  const p = all.findIndex((_, n) => n > 0 && all.length % n === 0 && all.every((l, i) => l.slot === all[i % n].slot && l.parent === all[i % n].parent));
  const cycle = p > 0 ? all.slice(0, p) : all;
  return `Closes on some chains of parents. One that never closes: ${prefix.length ? `${links(prefix)}, then ` : ''}${links(cycle)}, repeating.`;
}

export default function ClimbPage(): JSX.Element {
  const first = useMemo(() => readUrl(window.location.search), []);
  const [choice, setChoice] = useState<Choice>(first.choice);
  const [picker, setPicker] = useState(() => pickerOf(first.choice));
  const show = useCallback((c: Choice) => { setPicker(pickerOf(c)); setChoice(c); }, []);
  const [pick, setPick] = useState<Pick>(first.pick);
  const [built, setBuilt] = useState(FIRST_LEVELS);
  const [tiles, setTiles] = useState<ReadonlyMap<number, readonly Tile[]>>(new Map());
  const [size, setSize] = useState(110);
  const [start, setStart] = useState<LineAt | null>(null);
  const [columns, setColumns] = useState<ReadonlyMap<number, Column>>(new Map());
  const [climbed, setClimbed] = useState<{ top: number; done: boolean; fate: Fate | null } | null>(null);
  const [end, setEnd] = useState<End | null>(null);
  const [pathIndex, setPathIndex] = useState(0n);
  const [path, setPath] = useState<readonly PathStep[] | null>(null);
  /** The step of the path shown below: the level of the supertile drawn. */
  const [step, setStep] = useState<number | null>(null);
  const [supertile, setSupertile] = useState<Supertile | null>(null);
  const [t, setT] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const climbId = useRef(0);
  const tileId = useRef(0);
  const comboRef = useRef(choice.combo);
  comboRef.current = choice.combo;

  const send = (m: ToWorker): void => workerRef.current?.postMessage(m);

  useEffect(() => {
    const w = new Worker(new URL('./climb/climb.worker.ts', import.meta.url), { type: 'module' });
    workerRef.current = w;
    w.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data;
      if (m.type === 'tiles') {
        if (m.combo === comboRef.current) setTiles((prev) => new Map(prev).set(m.level, m.tiles));
      } else if (m.type === 'column') {
        if (m.id === climbId.current) setColumns((prev) => new Map(prev).set(m.column.level, m.column));
      } else if (m.type === 'climbed') {
        if (m.id === climbId.current) setClimbed({ top: m.top, done: m.done, fate: m.fate });
      } else if (m.type === 'path') {
        if (m.id === climbId.current) setPath(m.steps);
      } else if (m.type === 'supertile') {
        if (m.id === tileId.current) setSupertile(m.supertile);
      } else if (m.type === 'error') setError(m.message);
    };
    return () => { w.terminate(); workerRef.current = null; };
  }, []);

  // a new combination: everything starts again
  useEffect(() => {
    setTiles(new Map()); setStart(null); setBuilt(FIRST_LEVELS); setError(null);
    send({ type: 'combo', rule: [...choice.rule].map(Number), combo: choice.combo });
    send({ type: 'build', upTo: FIRST_LEVELS });
  }, [choice]);
  useEffect(() => { send({ type: 'build', upTo: built }); }, [built]);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    q.set('rule', choice.rule); q.set('combo', choice.combo);
    if (pick.kind === 'seed') { q.set('mode', 'seed'); q.set('seed', String(pick.seed)); } else { q.delete('mode'); q.delete('seed'); }
    window.history.replaceState(null, '', `${window.location.pathname}?${q}`);
  }, [choice, pick]);

  // a new start or way of picking parents: a new climb
  useEffect(() => {
    climbId.current++;
    setColumns(new Map()); setClimbed(null); setEnd(null); setPath(null); setStep(null); setSupertile(null);
    if (start) send({ type: 'climb', id: climbId.current, start, pick, top: built });
  }, [start, pick]);
  // more levels built: the same climb goes on
  useEffect(() => { if (start) send({ type: 'climb', id: climbId.current, start, pick, top: built }); }, [built]);

  useEffect(() => {
    setPath(null); setStep(null); setSupertile(null);
    if (end) send({ type: 'path', id: climbId.current, end, index: pathIndex.toString() });
  }, [end, pathIndex]);

  useEffect(() => { if (path && end) setStep(end.level); }, [path]);

  // the supertile of the path at the step shown
  useEffect(() => {
    if (!path || !end || step === null) return;
    const i = step - 1 - path[0].line.level;
    const below = path[i];
    const at = step === end.level ? { closes: end.closes, index: end.index } : { closes: false, index: path[i + 1].line.low };
    const parent = step === end.level ? end.type : path[i + 1].line.type;
    tileId.current++;
    send({ type: 'supertile', id: tileId.current, level: step - 1, parent, end: at, from: { slot: below.link.slot, low: below.line.low }, unit: 400 });
  }, [path, step]);

  const levels = useMemo(() => [...tiles.keys()].sort((a, b) => a - b), [tiles]);
  const tileAt = useCallback((T: string, l: number) => tiles.get(l)?.[HEX_TYPES.indexOf(T as HexType)], [tiles]);

  const marks = useMemo(() => {
    const out = new Map<string, { lit: Set<number>; closes: number }>();
    for (const c of columns.values()) {
      for (const x of c.lines) {
        const tile = tiles.get(c.level)?.[HEX_TYPES.indexOf(x.type)];
        if (!tile) continue;
        const key = `${x.type}|${c.level}`;
        const m = out.get(key) ?? { lit: new Set<number>(), closes: 0 };
        m.lit.add(tile.lows.indexOf(x.low));
        out.set(key, m);
      }
      for (const x of c.closes) {
        const key = `${x.type}|${c.level}`;
        const m = out.get(key) ?? { lit: new Set<number>(), closes: 0 };
        m.closes++;
        out.set(key, m);
      }
    }
    return out;
  }, [columns, tiles]);

  const marksAt = useCallback((T: string, l: number): GridMarks | undefined => {
    const m = marks.get(`${T}|${l}`);
    const tile = tileAt(T, l);
    const isStart = start && start.type === T && start.level === l;
    const isEnd = end && !end.closes && end.type === T && end.level === l;
    const picked = isEnd && tile ? tile.lows.indexOf(end.index) : isStart && tile ? tile.lows.indexOf(start.low) : null;
    if (!m && picked === null) return undefined;
    return { lit: m?.lit, closes: m?.closes ?? 0, picked, closePicked: !!end?.closes && end.type === T && end.level === l };
  }, [marks, tileAt, start, end]);

  const onLine = (T: string, l: number, i: number): void => {
    const tile = tileAt(T, l);
    if (!tile) return;
    const low = tile.lows[i];
    const m = marks.get(`${T}|${l}`);
    // a lit line above the start: show a path to it; anything else starts a new climb
    if (start && l > start.level && m?.lit.has(i)) { setPathIndex(0n); setEnd({ level: l, type: T as HexType, closes: false, index: low }); return; }
    setStart({ level: l, type: T as HexType, low });
  };

  const closesIn = (T: string, l: number): Column['closes'] => columns.get(l)?.closes.filter((x) => x.type === T) ?? [];
  const onCloses = (T: string, l: number): void => {
    const list = closesIn(T, l);
    if (list.length === 0) return;
    // the next circuit of the cell each time
    const now = end?.closes && end.type === T && end.level === l ? list.findIndex((x) => x.circuit === end.index) : -1;
    setPathIndex(0n);
    setEnd({ level: l, type: T as HexType, closes: true, index: list[(now + 1) % list.length].circuit });
  };

  const endPaths = useMemo(() => {
    if (!end) return null;
    const c = columns.get(end.level);
    const x = end.closes ? c?.closes.find((y) => y.type === end.type && y.circuit === end.index) : c?.lines.find((y) => y.type === end.type && y.low === end.index);
    return x ? BigInt(x.paths) : null;
  }, [end, columns]);

  const head = (l: number): JSX.Element => {
    const c = columns.get(l);
    const lines = c?.lines.length ?? 0, closes = c?.closes.length ?? 0;
    const paths = c ? c.lines.reduce((a, x) => a + BigInt(x.paths), 0n) : 0n;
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
        <button type="button" data-testid="cl-more" disabled={building} onClick={() => setBuilt((b) => b + 1)}>Build level {built + 1}</button>
        <label className="cl-check">
          Size
          <input type="range" data-testid="cl-size" min={60} max={400} step={10} value={size} onChange={(e) => setSize(Number(e.target.value))} />
        </label>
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
        {climbed?.fate ? <span className="cl-note" data-testid="cl-fate" data-kind={climbed.fate.kind}>{fateText(climbed.fate)}</span> : null}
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
              {path.map((s, i) => {
                const level = s.line.level + 1;
                const parent = i + 1 < path.length ? path[i + 1].line : null;
                return (
                  <li key={i}>
                    <button type="button" data-testid="cl-step" data-level={level} aria-pressed={step === level} onClick={() => setStep(level)}>
                      {s.line.type} {levelName(s.line.level)} line {s.line.low} → slot {s.link.slot} of {s.link.parent} {levelName(level)}{parent ? `, line ${parent.low}` : end.closes ? `, circuit ${end.index}` : `, line ${end.index}`}
                    </button>
                  </li>
                );
              })}
            </ol>
          ) : <p className="cl-note">Finding the path…</p>}
          {supertile ? (
            <>
              <label className="cl-check cl-morph">
                Children
                <input type="range" data-testid="cl-t" min={0} max={1} step={0.01} value={t} onChange={(e) => setT(Number(e.target.value))} />
                Supertile
              </label>
              <PathView supertile={supertile} t={t} />
            </>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
