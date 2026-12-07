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
import { MetaView, type ViewState } from './metaExplorer/view/metaView';
import { findRepeat } from './metaExplorer/view/repeats';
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
  edgeWidth: 0.6,
  lineWidth: 1,
  openWidth: 1.7,
  edgeStrength: 0.6,
});

/** "level 3 → 4, 40%" */
export const readout = (L: number, t: number): string => `level ${L} → ${L + 1}, ${Math.min(99, Math.floor(t * 100 + 1e-7))}%`;

/** Outline colours for groups of metatiles that are the same. */
const GROUP_COLOURS = ['#2f7d6d', '#c2571a', '#5b5bd6', '#b0307a', '#8a7400', '#1b78b8', '#7a4fb5', '#3d8a2a', '#b83a3a'];

/** "L3", or "Delta L3" when it is another type's. */
const nameFor = (c: CachedMetatile, other: CachedMetatile): string => (other.type === c.type ? `L${other.level}` : `${other.type} L${other.level}`);

/**
 * One metatile of the panel. `first` is the earliest metatile this one is
 * the same as (itself if none); `original` says later ones are the same as
 * it; `mirror` is the earliest it is a mirror image of, when it is the same
 * as none.
 */
function CachedTile({ c, colour, first, original, mirror }: { c: CachedMetatile; colour: string | null; first: CachedMetatile; original: boolean; mirror: CachedMetatile | null }): JSX.Element {
  const hex = useMemo(() => {
    const pts: string[] = [];
    for (let i = 0; i < 12; i += 2) pts.push(`${c.corners[i]},${-c.corners[i + 1]}`);
    return pts.join(' ');
  }, [c]);
  const lines = useMemo(() => {
    const out: string[] = [];
    for (let l = 0; l < c.paths.length; l += 2 * PATH_POINTS) {
      let d = '';
      for (let k = 0; k < PATH_POINTS; k++) d += `${k ? 'L' : 'M'}${c.paths[l + 2 * k].toFixed(3)} ${(-c.paths[l + 2 * k + 1]).toFixed(3)}`;
      out.push(d);
    }
    return out.join('');
  }, [c]);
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
    <figure className={`mx-tile is-${kind}${!copy && mirror ? ' is-mirror' : ''}`} data-testid="mx-cached" data-key={c.key} data-type={c.type} data-level={c.level} data-kind={kind} data-same-as={copy ? first.key : ''} data-mirror-of={!copy && mirror ? mirror.key : ''} data-original={original ? 'yes' : 'no'} data-lines={count} data-pairs={pairs} style={style}>
      <svg className="metatile mx-tile__svg" viewBox="-1.12 -1.12 2.24 2.24" role="img" aria-label={`${c.type}, level ${c.level}: ${count} lines`}>
        <polygon points={hex} className="metatile__hex" />
        <path d={lines} className={`metatile__line${count > 40 ? ' is-thin' : ''}`} stroke="currentColor" />
      </svg>
      <figcaption style={copy && colour ? { color: colour } : undefined}>{label || ' '}</figcaption>
    </figure>
  );
}

function CachePanel({ items }: { items: readonly CachedMetatile[] }): JSX.Element {
  const [showAll, setShowAll] = useState(false);
  const allLevels = useMemo(() => [...new Set(items.map((c) => c.level))].sort((a, b) => a - b), [items]);
  const byKey = useMemo(() => new Map(items.map((c) => [c.key, c])), [items]);
  const groups = useMemo(() => {
    const size = new Map<string, number>();
    for (const c of items) size.set(c.sameAs, (size.get(c.sameAs) ?? 0) + 1);
    const colour = new Map<string, string>();
    for (const [k, n] of size) if (n > 1) colour.set(k, GROUP_COLOURS[colour.size % GROUP_COLOURS.length]);
    return { size, colour };
  }, [items]);
  // once whole levels repeat, the pattern is settled: the columns stop one level after the first repetition
  const repeat = useMemo(() => findRepeat(items), [items]);
  // a column with an original in it is never hidden
  const keep = useMemo(() => new Set(items.filter((c) => c.sameAs === c.key && (groups.size.get(c.key) ?? 1) > 1).map((c) => c.level)), [items, groups]);
  const shown = (l: number): boolean => !repeat || showAll || l <= repeat.showTo || keep.has(l);
  const hidden = allLevels.filter((l) => !(!repeat || l <= repeat.showTo || keep.has(l))).length;
  const levels = allLevels.filter(shown);
  const at = useMemo(() => new Map(items.map((c) => [`${c.type}|${c.level}`, c])), [items]);
  const same = items.filter((c) => c.sameAs !== c.key).length;
  const mirrored = items.filter((c) => c.sameAs === c.key && c.mirrorOf !== '').length;
  return (
    <div className="mx-cache" data-testid="mx-cache" data-count={items.length} data-compared={items.length} data-same={same} data-mirrors={mirrored} data-groups={groups.colour.size} data-levels={allLevels.length} data-columns={levels.length} data-period={repeat ? repeat.period : ''} data-repeats-from={repeat ? repeat.from : ''}>
      <p className="mx-cache__sum" data-testid="mx-cache-sum">
        {items.length} metatiles, each compared with every other: {same === 0 ? 'no two are the same' : `${same} repeat an earlier one`}{mirrored > 0 ? `, ${mirrored} more are mirror images of one` : ''}.
      </p>
      {repeat ? (
        <p className="mx-cache__sum" data-testid="mx-cache-repeat">
          Repeats from L{repeat.from} every {repeat.period === 1 ? 'level' : `${repeat.period} levels`}; settled.
          {hidden > 0 ? (
            <>
              {' '}{showAll ? `All ${allLevels.length} levels shown.` : `${hidden} more ${hidden === 1 ? 'level' : 'levels'} hidden.`}{' '}
              <label className="mx-cache__all"><input type="checkbox" data-testid="mx-cache-all" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Show all</label>
            </>
          ) : null}
        </p>
      ) : null}
      <p className="mx-cache__key">
        <span className="mx-cache__swatch is-original" /> first of its kind <span className="mx-cache__swatch is-same" /> same as an earlier one <span className="mx-cache__swatch is-mirror" /> mirror image of an earlier one
      </p>
      <div className="mx-cache__scroll">
        <div className="mx-cache__grid" style={{ gridTemplateColumns: `max-content repeat(${levels.length}, 104px)` }}>
          <span />
          {levels.map((l) => <span key={l} className="mx-cache__head">L{l}</span>)}
          {HEX_TYPES.map((T: HexType) => (
            <div key={T} className="mx-cache__row">
              <span className="mx-cache__type"><TypeIcon type={T} />{T}</span>
              {levels.map((l) => {
                const c = at.get(`${T}|${l}`);
                if (!c) return <span key={l} />;
                const first = byKey.get(c.sameAs) ?? c;
                return <CachedTile key={l} c={c} colour={groups.colour.get(c.sameAs) ?? null} first={first} original={first.key === c.key && (groups.size.get(c.key) ?? 1) > 1} mirror={c.mirrorOf ? byKey.get(c.mirrorOf) ?? null : null} />;
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function MetaExplorerPage(): JSX.Element {
  const [choice, setChoice] = useState<Choice>(() => readChoice(window.location.search));
  // what the picker shows; the canvas follows it whenever it is a combination with a code
  const [picker, setPicker] = useState(() => pickerOf(readChoice(window.location.search)));
  const show = useCallback((c: Choice) => { setPicker(pickerOf(c)); setChoice(c); }, []);
  const [edges, setEdges] = useState(true);
  const [state, setState] = useState<ViewState | null>(null);
  const [cached, setCached] = useState<readonly CachedMetatile[]>([]);
  const [showCache, setShowCache] = useState(false);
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
  const hostRef = useRef<HTMLDivElement>(null);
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
      if (!last || last.webgl !== s.webgl || last.busy !== s.busy || last.building !== s.building || last.openAt !== s.openAt || last.open !== s.open || last.closed !== s.closed || last.error !== s.error) setState(s);
      last = s;
    }, setCached);
    viewRef.current = view;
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

  const pickedRule = picker.subset.join('');
  const pickedCombo = matchingIndicesToCombo('hex', picker.subset, picker.matching);
  const drawable = picker.subset.length > 0 && TAIL_FREE.has(pickedRule) && pickedCombo !== null;
  const isLine = choice.rule === LINE.rule && choice.combo === LINE.combo;
  const isStart = choice.rule === START.rule && choice.combo === START.combo;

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
        <div className="mx-tools" data-testid="mx-tools">
          <button type="button" data-testid="mx-in" title="Zoom in" aria-label="Zoom in" onClick={() => viewRef.current?.zoomBy(-0.5)}>+</button>
          <button type="button" data-testid="mx-out" title="Zoom out" aria-label="Zoom out" onClick={() => viewRef.current?.zoomBy(0.5)}>−</button>
          <button type="button" data-testid="mx-reset" onClick={() => viewRef.current?.reset()}>Reset</button>
          <label className="mx-check">
            <input type="checkbox" data-testid="mx-edges" checked={edges} onChange={(e) => setEdges(e.target.checked)} />
            Hexagon edges
          </label>
          <span className="mx-readout" data-testid="mx-readout" ref={readoutRef}>{readout(0, 0)}</span>
          {state?.building != null ? <span className="mx-note" data-testid="mx-building" data-level={state.building}>Building level {state.building}…</span> : null}
        </div>
        <div className="mx-notes">
          {state && !state.webgl ? <p className="mx-note is-warn" data-testid="mx-nowebgl">This page needs WebGL2.</p> : null}
          {state?.error ? <p className="mx-note is-warn" data-testid="mx-error">{state.error}</p> : null}
        </div>
        {state && (state.open || state.closed) ? (
          <p className="mx-key" data-testid="mx-key" data-open={state.open} data-closed={state.closed}>
            {state.closed ? 'Each closed loop has its own colour.' : null}
            {state.open && state.closed ? ' ' : null}
            {state.open ? `Thick lines are still open at level ${state.openAt}.` : null}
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
        {showCache ? <CachePanel items={cached} /> : null}
      </section>
    </div>
  );
}
