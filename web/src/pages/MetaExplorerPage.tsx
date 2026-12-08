/**
 * Meta Explorer: the hexagon tiling one level at a time, each supertile a
 * hexagon with one line per strand through it. Zooming out morphs every
 * cluster of hexagons into the hexagon of the next level
 * (`metaExplorer/SPEC.md`); the canvas is `metaExplorer/view/metaView.ts`.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HEX_TYPES, comboToMatchingIndices, leafOrder, matchingIndicesToCombo, normalizeMatchingVector, validEdgeSubsets, type HexType } from '../core';
import { ComboBar } from '../components/controls/ComboBar';
import { TypeIcon } from './strongHarmonics/SupertilePicture';
import { PATH_POINTS, type CachedMetatile } from './metaExplorer/view/engine';
import type { Look, Rgb } from './metaExplorer/view/glRenderer';
import { explorerZoomLevel, metaExplorerHref } from './metaExplorer/explorerLink';
import { drawMetatile } from './metaExplorer/view/metaDraw';
import { DEFAULT_PACE, MIN_PACE, MetaView, type Place, type ViewState } from './metaExplorer/view/metaView';
import { firstRepeat, shownLevel } from './metaExplorer/view/repeats';
import type { CacheLit } from './metaExplorer/view/protocol';
import '../styles/meta.css';

interface Choice { readonly rule: string; readonly combo: string }
/** Where the browser keeps whether the picker's tiles are shown. */
const TILES_KEY = 'spectre.meta.tiles';
const START: Choice = { rule: '023468', combo: '110000001' };
const LINE: Choice = { rule: '128', combo: '010100000' };

const HEX = ['hex'] as const;
const NINE = leafOrder('hex').length;
const TAIL_FREE = new Set(validEdgeSubsets('hex').map((v) => v.edges.join('')));

/** The picker's state for a combination: the rule's edge classes and a pairing index per tile. */
const pickerOf = (c: Choice): { subset: readonly number[]; matching: readonly number[] } => {
  const subset = [...c.rule].map(Number);
  return { subset, matching: comboToMatchingIndices('hex', subset, c.combo.padEnd(NINE, '0').slice(0, NINE)) };
};

function readChoice(search: string): Choice {
  const q = new URLSearchParams(search);
  const rule = q.get('rule') ?? '', combo = q.get('combo') ?? '';
  return /^[0-8]{1,9}$/.test(rule) && /^[0-9]{9}$/.test(combo) ? { rule, combo } : START;
}

/** A CSS colour of the page as 0 to 1 numbers. */
function cssRgb(host: HTMLElement, value: string): Rgb {
  const probe = document.createElement('span');
  probe.style.color = value;
  host.appendChild(probe);
  const m = getComputedStyle(probe).color.match(/[\d.]+/g) ?? ['0', '0', '0'];
  probe.remove();
  return [Number(m[0]) / 255, Number(m[1]) / 255, Number(m[2]) / 255];
}

const lookOf = (host: HTMLElement): Look => ({
  back: cssRgb(host, 'var(--canvas-bg, var(--bg))'),
  edge: cssRgb(host, 'var(--muted)'),
  open: cssRgb(host, 'var(--text)'),
  unknown: cssRgb(host, 'var(--muted)'),
  edgeWidth: 0.6,
  lineWidth: 1,
  openWidth: 1.7,
  edgeStrength: 0.6,
  trailWidth: 2.6,
  trail: cssRgb(host, 'var(--accent)'),
});

/** "level 3 → 4, 40%" */
export const readout = (L: number, t: number): string => `level ${L} → ${L + 1}, ${Math.min(99, Math.floor(t * 100 + 1e-7))}%`;

const MIN_DAMPING = 0.25, MAX_DAMPING = 30;

/** The Explorer link for a place, and what it says of itself; null while the place is not known. */
export function explorerLink(base: string, choice: { rule: string; combo: string }, place: Place | null): { href: string; title: string } | null {
  const at = place?.trace ?? place?.view;
  if (!place || !at) return null;
  const level = explorerZoomLevel(place.level, place.width, place.height, place.unit);
  const href = metaExplorerHref(base, { rule: [...choice.rule].map(Number), combo: choice.combo, chain: at.chain, level, trace: place.trace?.seed });
  const L = Math.floor(place.level);
  const where = place.trace ? 'Opens on the tile you tapped and traces the strand from it.'
    : place.view?.exact ? 'Opens on the tile in the middle of this view.' : `Opens on a tile of the level-${L} supertile in the middle of this view.`;
  return { href, title: `${where} Explorer zoom level ${level}, the nearest to this view (${readout(L, place.level - L)}).` };
}

/** Outline colours for groups of metatiles that are the same. */
const GROUP_COLOURS = ['#2f7d6d', '#c2571a', '#5b5bd6', '#b0307a', '#8a7400', '#1b78b8', '#7a4fb5', '#3d8a2a', '#b83a3a'];

/** A column's heading: level 0 is the tile itself. */
const levelName = (level: number): string => (level === 0 ? 'tile' : `L${level}`);
/** "L3" or "tile", with the type when it is another type's. */
const nameFor = (c: CachedMetatile, other: CachedMetatile): string => (other.type === c.type ? levelName(other.level) : `${other.type} ${levelName(other.level)}`);

/**
 * One metatile of the panel, drawn from its pairing, always the same way
 * round. `first` is the earliest metatile with the same pairing (itself if
 * none is earlier); `original` says later ones are the same as it; `mirror`
 * is the earliest whose pairing is this one's read the other way round.
 * `lit`: the lines a traced strand passes through, by lower border
 * position; null with no trail.
 */
function CachedTile({ c, colour, first, original, mirror, lit }: { c: CachedMetatile; colour: string | null; first: CachedMetatile; original: boolean; mirror: CachedMetatile | null; lit: ReadonlySet<number> | null }): JSX.Element {
  const d = useMemo(() => drawMetatile(c.perEdge, c.lines, PATH_POINTS), [c]);
  const hex = useMemo(() => {
    const out: string[] = [];
    for (let i = 0; i < 12; i += 2) out.push(`${d.corners[i].toFixed(4)},${(-d.corners[i + 1]).toFixed(4)}`);
    return out.join(' ');
  }, [d]);
  const drawn = useMemo(() => {
    const start = [0];
    for (const n of c.perEdge) start.push(start[start.length - 1] + n);
    let lines = '', on = '', n = 0;
    for (let l = 0, at = 0; at < c.lines.length; l += 2 * PATH_POINTS, at += 4) {
      let path = '';
      for (let k = 0; k < PATH_POINTS; k++) path += `${k ? 'L' : 'M'}${d.paths[l + 2 * k].toFixed(3)} ${(-d.paths[l + 2 * k + 1]).toFixed(3)}`;
      const low = Math.min(start[c.lines[at]] + c.lines[at + 1], start[c.lines[at + 2]] + c.lines[at + 3]);
      if (lit?.has(low)) { on += path; n++; } else lines += path;
    }
    return { hex, lines, on, n };
  }, [c, d, hex, lit]);
  const pairs = useMemo(() => {
    const out: string[] = [];
    for (let i = 0; i < c.lines.length; i += 4) out.push(`${c.lines[i]}.${c.lines[i + 1]}-${c.lines[i + 2]}.${c.lines[i + 3]}`);
    return out.join(' ');
  }, [c]);
  const count = c.lines.length / 4;
  const copy = first.key !== c.key;
  const label = copy ? `same as ${nameFor(c, first)}` : mirror ? `mirror of ${nameFor(c, mirror)}` : '';
  const kind = copy ? 'same' : original ? 'original' : mirror ? 'mirror' : 'alone';
  const style = copy || original ? { borderColor: colour ?? undefined, boxShadow: original ? `0 0 0 2px ${colour}` : undefined } : undefined;
  return (
    <figure className={`mx-tile is-${kind}${!copy && mirror ? ' is-mirror' : ''}`} data-testid="mx-cached" data-lit={lit ? drawn.n : ''} data-key={c.key} data-type={c.type} data-level={c.level} data-kind={kind} data-same-as={copy ? first.key : ''} data-mirror-of={!copy && mirror ? mirror.key : ''} data-original={original ? 'yes' : 'no'} data-lines={count} data-pairs={pairs} style={style}>
      <svg className="metatile mx-tile__svg" viewBox="-1.12 -1.12 2.24 2.24" role="img" aria-label={`${c.type}, ${c.level === 0 ? 'the tile' : `level ${c.level}`}: ${count} lines`}>
        <polygon points={drawn.hex} className="metatile__hex" />
        <path d={drawn.lines} className={`metatile__line${count > 40 ? ' is-thin' : ''}${lit ? ' is-faded' : ''}`} stroke="currentColor" />
        {drawn.on ? <path d={drawn.on} className={`metatile__line mx-tile__lit${count > 40 ? ' is-thin' : ''}`} /> : null}
      </svg>
      <figcaption style={copy && colour ? { color: colour } : undefined}>{label || '\u00a0'}</figcaption>
    </figure>
  );
}

function CachePanel({ items: all, lit }: { items: readonly CachedMetatile[]; lit: readonly CacheLit[] | null }): JSX.Element {
  // once a whole column is an earlier column, the state has come round and the rest is determined: the table stops there
  const repeat = useMemo(() => firstRepeat(all), [all]);
  const items = useMemo(() => (repeat ? all.filter((c) => c.level <= repeat.level) : all), [all, repeat]);
  const levels = useMemo(() => [...new Set(items.map((c) => c.level))].sort((a, b) => a - b), [items]);
  const byKey = useMemo(() => new Map(items.map((c) => [c.key, c])), [items]);
  const groups = useMemo(() => {
    const size = new Map<string, number>();
    for (const c of items) size.set(c.sameAs, (size.get(c.sameAs) ?? 0) + 1);
    const colour = new Map<string, string>();
    for (const [k, n] of size) if (n > 1) colour.set(k, GROUP_COLOURS[colour.size % GROUP_COLOURS.length]);
    return { size, colour };
  }, [items]);
  const at = useMemo(() => new Map(items.map((c) => [`${c.type}|${c.level}`, c])), [items]);
  // a level past the last column is lit in the column it repeats
  const litAt = useMemo(() => {
    if (!lit) return null;
    const out = new Map<string, Set<number>>();
    for (const { level, type, lows } of lit) {
      const key = `${type}|${shownLevel(level, repeat)}`;
      let set = out.get(key);
      if (!set) out.set(key, (set = new Set()));
      for (const p of lows) set.add(p);
    }
    return out;
  }, [lit, repeat]);
  const empty = useMemo(() => new Set<number>(), []);
  let litTotal = 0;
  if (litAt) for (const c of items) litTotal += litAt.get(`${c.type}|${c.level}`)?.size ?? 0;
  const same = items.filter((c) => c.sameAs !== c.key).length;
  const mirrored = items.filter((c) => c.sameAs === c.key && c.mirrorOf !== '').length;
  return (
    <div className="mx-cache" data-testid="mx-cache" data-count={items.length} data-compared={items.length} data-same={same} data-mirrors={mirrored} data-groups={groups.colour.size} data-columns={levels.length} data-repeat-level={repeat ? repeat.level : ''} data-repeat-same={repeat ? repeat.same : ''} data-period={repeat ? repeat.period : ''} data-lit={litAt ? litTotal : ''}>
      <p className="mx-cache__sum" data-testid="mx-cache-sum">
        {items.length} metatiles, each compared with every other: {same === 0 ? 'no two are the same' : `${same} repeat an earlier one`}{mirrored > 0 ? `, ${mirrored} more are an earlier one the other way round` : ''}.
      </p>
      <div className="mx-cache__scroll">
        <div className="mx-cache__grid" style={{ gridTemplateColumns: `max-content repeat(${levels.length}, 104px)` }}>
          <span />
          {levels.map((l) => (
            <span key={l} className="mx-cache__head" data-testid="mx-cache-head">
              {levelName(l)}{repeat && l === repeat.level ? `: same as ${levelName(repeat.same)}` : ''}
            </span>
          ))}
          {HEX_TYPES.map((T: HexType) => (
            <div key={T} className="mx-cache__row">
              <span className="mx-cache__type"><TypeIcon type={T} />{T}</span>
              {levels.map((l) => {
                const c = at.get(`${T}|${l}`);
                if (!c) return <span key={l} />;
                const first = byKey.get(c.sameAs) ?? c;
                return <CachedTile key={l} c={c} colour={groups.colour.get(c.sameAs) ?? null} first={first} original={first.key === c.key && (groups.size.get(c.key) ?? 1) > 1} mirror={c.mirrorOf ? byKey.get(c.mirrorOf) ?? null : null} lit={litAt ? litAt.get(`${T}|${l}`) ?? empty : null} />;
              })}
            </div>
          ))}
        </div>
      </div>
      {repeat ? (
        <p className="mx-cache__sum" data-testid="mx-cache-repeat">From here it repeats every {repeat.period === 1 ? 'level' : `${repeat.period} levels`}.</p>
      ) : null}
    </div>
  );
}

export default function MetaExplorerPage(): JSX.Element {
  const [choice, setChoice] = useState<Choice>(() => readChoice(window.location.search));
  // what the picker shows; the canvas follows it whenever it is a combination with a code
  const [picker, setPicker] = useState(() => pickerOf(readChoice(window.location.search)));
  const show = useCallback((c: Choice) => { setPicker(pickerOf(c)); setChoice(c); }, []);
  const [edges, setEdges] = useState(true);
  const [plain, setPlain] = useState(false);
  const [straight, setStraight] = useState(false);
  const [state, setState] = useState<ViewState | null>(null);
  const [cached, setCached] = useState<readonly CachedMetatile[]>([]);
  const [showCache, setShowCache] = useState(false);
  const [lit, setLit] = useState<readonly CacheLit[] | null>(null);
  // the picker's tiles can be folded away; the choice is kept for next time where the browser allows
  const [tiles, setTiles] = useState<boolean>(() => {
    try { return window.localStorage.getItem(TILES_KEY) !== 'hidden'; } catch { return true; }
  });
  const toggleTiles = useCallback(() => {
    setTiles((on) => {
      try { window.localStorage.setItem(TILES_KEY, on ? 'hidden' : 'shown'); } catch { /* not kept: the picker still folds */ }
      return !on;
    });
  }, []);
  const [follow, setFollow] = useState(true);
  const [pace, setPace] = useState<number | null>(DEFAULT_PACE);
  const [hold, setHold] = useState(0);
  const [damping, setDamping] = useState(1);
  const [place, setPlace] = useState<Place | null>(null);
  const followRef = useRef(follow);
  followRef.current = follow;
  const hostRef = useRef<HTMLDivElement>(null);
  // full screen: the canvas and what lies on it
  const [full, setFull] = useState(false);
  const [fullFailed, setFullFailed] = useState(false);
  useEffect(() => {
    const changed = (): void => setFull(document.fullscreenElement === hostRef.current && hostRef.current !== null);
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);
  const toggleFull = (): void => {
    const host = hostRef.current;
    if (!host) return;
    setFullFailed(false);
    try {
      const done = document.fullscreenElement ? document.exitFullscreen() : host.requestFullscreen ? host.requestFullscreen() : Promise.reject(new Error('no full screen'));
      done.catch(() => setFullFailed(true));
    } catch { setFullFailed(true); }
  };
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const readoutRef = useRef<HTMLSpanElement>(null);
  const viewRef = useRef<MetaView | null>(null);

  useEffect(() => {
    const host = hostRef.current, canvas = canvasRef.current;
    if (!host || !canvas) return;
    let last: ViewState | null = null;
    const view = new MetaView(host, canvas, lookOf(host), (s) => {
      if (readoutRef.current) {
        readoutRef.current.textContent = readout(s.L, s.t);
        readoutRef.current.dataset.level = String(s.level);
      }
      // the level changes every frame of a zoom; the rest of the page hears only of the other changes
      if (!last || last.webgl !== s.webgl || last.busy !== s.busy || last.building !== s.building || last.plain !== s.plain || last.drawing !== s.drawing || last.many !== s.many || last.openAt !== s.openAt || last.unknown !== s.unknown || last.working !== s.working || last.open !== s.open || last.closed !== s.closed || last.error !== s.error || (last.trail === null) !== (s.trail === null)) setState(s);
      last = s;
    }, setCached);
    viewRef.current = view;
    view.setPlaceListener(setPlace);
    const scheme = window.matchMedia('(prefers-color-scheme: dark)');
    const relook = (): void => view.setLook(lookOf(host));
    scheme.addEventListener('change', relook);
    return () => { scheme.removeEventListener('change', relook); view.dispose(); viewRef.current = null; };
  }, []);

  useEffect(() => {
    viewRef.current?.setCombination([...choice.rule].map(Number), choice.combo);
    const q = new URLSearchParams(window.location.search);
    q.set('rule', choice.rule); q.set('combo', choice.combo);
    window.history.replaceState(null, '', `${window.location.pathname}?${q}`);
  }, [choice]);

  useEffect(() => { viewRef.current?.setEdges(edges); }, [edges]);
  useEffect(() => {
    viewRef.current?.setLitListener(showCache ? setLit : null);
    if (!showCache) setLit(null);
  }, [showCache]);
  useEffect(() => { viewRef.current?.setFollow(follow); }, [follow]);
  useEffect(() => { viewRef.current?.setPace(pace); }, [pace]);
  useEffect(() => { viewRef.current?.setHold(hold); }, [hold]);
  useEffect(() => { viewRef.current?.setDamping(damping); }, [damping]);
  useEffect(() => { viewRef.current?.setPlain(plain); }, [plain]);
  useEffect(() => { viewRef.current?.setStraight(straight); }, [straight]);

  const pickedRule = picker.subset.join('');
  const pickedCombo = matchingIndicesToCombo('hex', picker.subset, picker.matching);
  const drawable = picker.subset.length > 0 && TAIL_FREE.has(pickedRule) && pickedCombo !== null;
  const isLine = choice.rule === LINE.rule && choice.combo === LINE.combo;
  const isStart = choice.rule === START.rule && choice.combo === START.combo;
  const explorer = useMemo(() => explorerLink(import.meta.env.BASE_URL, choice, place), [choice, place]);

  return (
    <div className="mx-page">
      <div className="mx-stage">
      <div className="mx-top">
        <h1>Meta Explorer</h1>
        <span className="mx-now" data-testid="mx-now">{choice.rule} · {choice.combo}</span>
        <button type="button" data-testid="mx-preset-start" aria-pressed={isStart} onClick={() => show(START)}>{START.rule} · {START.combo}</button>
        <button type="button" data-testid="mx-preset-line" aria-pressed={isLine} onClick={() => show(LINE)}>Infinite line: {LINE.rule} · {LINE.combo}</button>
        <button type="button" data-testid="mx-tiles-toggle" aria-expanded={tiles} onClick={toggleTiles}>{tiles ? 'Hide tiles' : 'Show tiles'}</button>
        {drawable ? null : (
          <span className="mx-undrawn" data-testid="mx-undrawn">
            {picker.subset.length > 0 && !TAIL_FREE.has(pickedRule) ? 'This rule leaves loose ends; the picture stays on the last combination.' : 'Some tile has no pairing yet; the picture stays on the last combination.'}
          </span>
        )}
      </div>
      <div className="mx-combo" data-testid="mx-combo">
        <ComboBar
          family="hex"
          subset={picker.subset}
          matching={picker.matching}
          families={HEX}
          nonCrossingOnly
          tilesInRow
          tiles={tiles}
          onChange={(next) => {
            const matching = normalizeMatchingVector('hex', next.subset, next.matching);
            setPicker({ subset: next.subset, matching });
            const rule = next.subset.join(''), combo = matchingIndicesToCombo('hex', next.subset, matching);
            if (next.subset.length > 0 && TAIL_FREE.has(rule) && combo !== null) setChoice({ rule, combo });
          }}
        />
      </div>

      <div className="mx-host" ref={hostRef} data-testid="mx-host" data-busy={state?.busy ?? true} data-rule={choice.rule} data-combo={choice.combo}>
        <canvas ref={canvasRef} className="mx-canvas" data-testid="mx-canvas" aria-label="The tiling: drag to pan, wheel or pinch to zoom" />
        {/* on the canvas: the zoom buttons, the level, and following a line */}
        <div className="mx-tools" data-testid="mx-tools">
          <button type="button" data-testid="mx-in" title="Zoom in" aria-label="Zoom in" onClick={() => viewRef.current?.zoomBy(-0.5)}>+</button>
          <button type="button" data-testid="mx-out" title="Zoom out" aria-label="Zoom out" onClick={() => viewRef.current?.zoomBy(0.5)}>−</button>
          <span className="mx-readout" data-testid="mx-readout" ref={readoutRef}>{readout(0, 0)}</span>
          <label className="mx-check">
            <input type="checkbox" data-testid="mx-follow" checked={follow} onChange={(e) => setFollow(e.target.checked)} />
            Follow
          </label>
          <button type="button" className="mx-full" data-testid="mx-full" aria-pressed={full} title={full ? 'Leave full screen' : 'Full screen'} aria-label={full ? 'Leave full screen' : 'Full screen'} onClick={toggleFull}>{full ? '⤡' : '⤢'}</button>
          {full ? <span className="mx-note" data-testid="mx-full-hint">Esc to leave</span> : null}
          {fullFailed ? <span className="mx-note is-warn" data-testid="mx-full-failed">Full screen is not available here.</span> : null}
        </div>
      </div>

      {/* under the canvas: everything else */}
      <div className="mx-controls" data-testid="mx-controls">
        <button type="button" data-testid="mx-reset" onClick={() => viewRef.current?.reset()}>Reset</button>
        <span className="mx-pair" role="group" aria-label="Zoom">
          <button type="button" data-testid="mx-zoom-simplify" aria-pressed={!plain} title="Zooming out turns each cluster of hexagons into one hexagon" onClick={() => setPlain(false)}>Simplify</button>
          <button type="button" data-testid="mx-zoom-plain" aria-pressed={plain} title="Zooming only makes this picture larger or smaller" onClick={() => setPlain(true)}>Plain zoom</button>
        </span>
        <span className="mx-pair" role="group" aria-label="Lines">
          <button type="button" data-testid="mx-lines-curved" aria-pressed={!straight} onClick={() => setStraight(false)}>Curved</button>
          <button type="button" data-testid="mx-lines-straight" aria-pressed={straight} onClick={() => setStraight(true)}>Straight</button>
        </span>
        <label className="mx-check">
          <input type="checkbox" data-testid="mx-edges" checked={edges} onChange={(e) => setEdges(e.target.checked)} />
          Hexagon edges
        </label>
        <label className="mx-check">
          <input type="checkbox" data-testid="mx-pace-full" checked={pace === null} onChange={(e) => setPace(e.target.checked ? null : DEFAULT_PACE)} />
          Full speed
        </label>
        {pace !== null ? (
          <label className="mx-check">
            Pace
            <input type="range" data-testid="mx-pace" aria-label="Pace in lines per second" min={MIN_PACE} max={240} step={1} value={Math.min(pace, 240)} onChange={(e) => setPace(Number(e.target.value))} />
            <span data-testid="mx-pace-value">{pace} lines/s</span>
          </label>
        ) : null}
        <button type="button" data-testid="mx-trace-clear" disabled={!state?.trail} onClick={() => viewRef.current?.clearTrail()}>Clear</button>
        <label className="mx-check" title="Most lines of trail kept behind the head while following; 0 keeps all of it">
          Hold
          <input type="number" data-testid="mx-hold" aria-label="Most lines of trail held while following, 0 for all of it" min={0} step={50} value={hold} disabled={!follow} onChange={(e) => setHold(Math.max(0, Number(e.target.value) || 0))} />
        </label>
        <label className="mx-check">
          Damping
          <input type="range" data-testid="mx-damping" aria-label="Follow damping" min={Math.log(MIN_DAMPING)} max={Math.log(MAX_DAMPING)} step="any" value={Math.log(damping)} disabled={!follow} onChange={(e) => setDamping(Math.exp(Number(e.target.value)))} />
          <span>{damping >= 10 ? damping.toFixed(1) : damping.toFixed(2)}×</span>
        </label>
        {explorer
          ? <a className="mx-open" data-testid="mx-open-explorer" data-traced={place?.trace ? 'yes' : 'no'} href={explorer.href} title={explorer.title}>Open in Explorer</a>
          : <span className="mx-open is-off" data-testid="mx-open-explorer" aria-disabled="true">Open in Explorer</span>}
        {state && !state.webgl ? <p className="mx-note is-warn" data-testid="mx-nowebgl">This page needs WebGL2.</p> : null}
        {state?.error ? <p className="mx-note is-warn" data-testid="mx-error">{state.error}</p> : null}
        {state?.many ? <p className="mx-note is-warn" data-testid="mx-many">This view takes in so many supertiles that the browser may run out of memory.</p> : null}
      </div>
      {/* what is being done, and what the lines mean: a slot of one height, so that nothing moves when a note comes or goes */}
      <div className="mx-status" data-testid="mx-status">
        {state?.building != null ? <span className="mx-note" data-testid="mx-building" data-level={state.building}>Building level {state.building}…</span> : null}
        {state?.drawing != null ? <span className="mx-note" data-testid="mx-drawing" data-count={state.drawing}>Drawing {state.drawing.toLocaleString('en-US')} supertiles…</span> : null}
        {state && state.working > 0 ? <span className="mx-note" data-testid="mx-working" data-count={state.working}>Working out {state.working.toLocaleString('en-US')} {state.working === 1 ? 'strand' : 'strands'}…</span> : null}
        {state && (state.open || state.closed || state.unknown) ? (
          <p className="mx-key" data-testid="mx-key" data-open={state.open} data-closed={state.closed} data-unknown={state.unknown}>
            {[
              state.closed ? 'Each closed loop has its own colour.' : '',
              state.open ? 'Thick lines never close.' : '',
              state.unknown ? 'Dotted grey lines are not worked out yet.' : '',
            ].filter(Boolean).join(' ')}
          </p>
        ) : null}
      </div>

      </div>

      <section className="mx-cache-sec" aria-labelledby="mx-cache-h">
        <h2 id="mx-cache-h">
          <button type="button" data-testid="mx-cache-toggle" aria-expanded={showCache} onClick={() => setShowCache((v) => !v)}>
            {showCache ? '▾' : '▸'} Cached metatiles ({cached.filter((c) => c.level > 0).length})
          </button>
        </h2>
        {showCache ? <CachePanel items={cached} lit={lit} /> : null}
      </section>
    </div>
  );
}
