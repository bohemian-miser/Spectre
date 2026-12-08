/**
 * The metatile grid of the Strong harmonics page: a row per tile type, with
 * the tile and its level-1, level-2 and level-3 metatiles. A metatile is the
 * supertile drawn as a plain hexagon, one line per strand between the edges
 * it enters and leaves by, in the strand's colour (`edgeSummary.ts`).
 *
 * Hovering a metatile opens its supertile in a large view, with the same
 * strands in the same colours; the view stays while the mouse is over the
 * metatile or the view, and zooms and pans (`ZoomPan`). Hovering an edge of
 * either lights that edge in both. Hovering a line of the metatile picks out
 * its strand in the view, the rest faded; a short one gets a ring round each
 * of its tiles.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { HEX_TYPES, type HexType } from '../../core';
import type { Unfolder } from '../harmonicProof/unfold';
import { edgePairs, strandColor, supertileStrands, type EdgePair } from './edgeSummary';
import { metaEdge } from './metaEdge';
import { Metatile, SupertilePicture, TypeIcon, type DrawnStrand, type HexLine } from './SupertilePicture';
import { ZoomPan } from './ZoomPan';
import '../../styles/metatile-grid.css';

/** The metatile levels drawn. */
export const META_LEVELS = [1, 2, 3] as const;

export interface MetatileGridProps {
  readonly u: Unfolder;
  readonly rule: readonly number[];
  /** per level 0 to 3, the strands the selected circuit runs along, as `${type}|${lower border position}`; null when not known */
  readonly used: readonly ReadonlySet<string>[] | null;
  /** changes when the combination does */
  readonly combo: string;
  /** the picked circuit's colour, drawn under the strands it runs along; null for an open strand */
  readonly halo?: string | null;
}

interface Look { readonly color: string; readonly bold: boolean; readonly thin: boolean; readonly faded: boolean; readonly halo?: string }

/** How strand i of a level-k T is drawn: its colour, thick if the circuit runs along it, faint if it misses the hovered edge or isn't the hovered line. */
function looks(pairs: readonly EdgePair[], k: number, T: HexType, used: MetatileGridProps['used'], halo: string | null, edge: number | null, line: number | null = null): Look[] {
  return pairs.map((x, i) => {
    const bold = !!used?.[k]?.has(`${T}|${x.p}`);
    const faded = line !== null ? i !== line : edge !== null && x.from.j !== edge && x.to.j !== edge;
    return { color: strandColor(i), bold, thin: !!used && !bold, faded, halo: bold && halo ? halo : undefined };
  });
}

const SHOW_DELAY = 200;
const HIDE_DELAY = 260;

export function MetatileGrid({ u, rule, used, combo, halo = null }: MetatileGridProps): JSX.Element {
  const states = u.states;
  const levels = META_LEVELS.filter((k) => k < states.length);
  const [hot, setHot] = useState<{ T: HexType; k: number; el: Element } | null>(null);
  const [, setTick] = useState(0);
  const [edge, setEdge] = useState<number | null>(null);
  // the hovered metatile line: its metatile and its index among the strands
  const [hotLine, setLine] = useState<{ T: HexType; k: number; i: number } | null>(null);
  const lineOf = (T: HexType, k: number) => (hotLine && hotLine.T === T && hotLine.k === k ? hotLine.i : null);
  const timers = useRef<{ show?: number; hide?: number }>({});
  const gridRef = useRef<HTMLDivElement>(null);
  const clear = () => { window.clearTimeout(timers.current.show); window.clearTimeout(timers.current.hide); };
  useEffect(() => () => clear(), []);
  useEffect(() => { clear(); setHot(null); setEdge(null); setLine(null); }, [combo]);
  useEffect(() => {
    if (!hot) return;
    // the view follows its metatile when the page scrolls
    const move = () => setTick((t) => t + 1);
    window.addEventListener('scroll', move, { passive: true });
    window.addEventListener('resize', move);
    return () => { window.removeEventListener('scroll', move); window.removeEventListener('resize', move); };
  }, [hot]);

  const enter = (T: HexType, k: number, el: Element) => {
    clear();
    const show = () => { setHot((h) => (h && h.T === T && h.k === k ? h : { T, k, el })); setEdge(null); setLine(null); };
    // a view already open moves to another metatile only when the mouse rests there, so the mouse can cross metatiles on its way into the view
    if (hot && (hot.T !== T || hot.k !== k)) timers.current.show = window.setTimeout(show, SHOW_DELAY);
    else show();
  };
  const leave = () => {
    window.clearTimeout(timers.current.show);
    timers.current.hide = window.setTimeout(() => { setHot(null); setEdge(null); setLine(null); }, HIDE_DELAY);
  };

  const pairsOf = useMemo(() => {
    const m = new Map<string, EdgePair[]>();
    for (const T of HEX_TYPES) for (const k of levels) m.set(`${k}.${T}`, edgePairs(states, k, T));
    return m;
  }, [states, levels.length]);

  return (
    <div className="mtg" data-testid="mtg" data-combo={combo} data-used={used ? 'yes' : 'no'}>
      <div ref={gridRef} className="mtg__grid" style={{ gridTemplateColumns: `max-content repeat(${1 + levels.length}, minmax(0, 150px))` }}>
        <div />
        <div className="mtg__head">tile</div>
        {levels.map((k) => <div key={k} className="mtg__head">L{k}</div>)}
        {HEX_TYPES.map((T) => {
          const tile = supertileStrands(u, 0, T);
          const tileLooks = looks(tile.pairs, 0, T, used, halo, null);
          return (
            <div key={T} className="mtg__row" data-testid={`mtg-row-${T}`}>
              <div className="mtg__type"><TypeIcon type={T} size={16} />{T}</div>
              <div className="mtg__cell">
                <SupertilePicture T={T} k={0} rule={rule} numbers strands={tile.pairs.map((x, i): DrawnStrand => ({ steps: x.steps, color: tileLooks[i].color, bold: tileLooks[i].bold, thin: tileLooks[i].thin, halo: tileLooks[i].halo }))} testid={`mtg-tile-${T}`} edgeId={`mtg-tile-${T}-edge`} />
              </div>
              {levels.map((k) => {
                const pairs = pairsOf.get(`${k}.${T}`)!;
                const on = hot?.T === T && hot.k === k;
                const line = lineOf(T, k);
                const lk = looks(pairs, k, T, used, halo, on ? edge : null, line);
                const lines = pairs.map((x, i): HexLine => ({ from: x.from, to: x.to, ...lk[i] }));
                return (
                  <div key={k} className={`mtg__cell mtg__meta${on ? ' is-on' : ''}`} data-testid={`mtg-${T}-${k}`} data-bold={lk.filter((l) => l.bold).length} onMouseEnter={(e) => enter(T, k, e.currentTarget)} onMouseLeave={leave}>
                    <Metatile T={T} k={k} perEdge={states[k][T].perEdge} lines={lines} edge={on ? edge : null} onEdge={on ? (j) => { setLine(null); setEdge(j); } : undefined} line={line} onLine={(i) => { setEdge(null); setLine(i === null ? null : { T, k, i }); }} rule={rule} testid={`mtg-meta-${T}-${k}`} />
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
      {hot && <BigView key={`${hot.T}.${hot.k}`} u={u} rule={rule} used={used} halo={halo} T={hot.T} k={hot.k} at={hot.el.getBoundingClientRect()} gridRight={gridRef.current?.getBoundingClientRect().right ?? 0} edge={edge} line={lineOf(hot.T, hot.k)} onEdge={(j) => { setLine(null); setEdge(j); }} onEnter={clear} onLeave={leave} />}
    </div>
  );
}

function BigView({ u, rule, used, halo, T, k, at, gridRight, edge, line, onEdge, onEnter, onLeave }: { u: Unfolder; rule: readonly number[]; used: MetatileGridProps['used']; halo: string | null; T: HexType; k: number; at: DOMRect; gridRight: number; edge: number | null; line: number | null; onEdge: (j: number) => void; onEnter: () => void; onLeave: () => void }): JSX.Element {
  const st = supertileStrands(u, k, T);
  const lk = looks(st.pairs, k, T, used, halo, edge, line);
  const strands: DrawnStrand[] = [
    ...st.inside.map((x): DrawnStrand => ({ steps: [x], color: 'var(--muted)', thin: true, faded: edge !== null || line !== null })),
    ...st.pairs.map((x, i): DrawnStrand => ({ steps: x.steps, ...lk[i], hot: i === line })),
  ];
  const picked = line === null ? null : st.pairs[line];
  // beside the grid, where it covers no metatile; on a narrow screen, beside the metatile
  const room = window.innerWidth - gridRight - 20;
  const W = room >= 360 ? Math.min(560, room) : Math.min(560, window.innerWidth - 24);
  const H = W + 34;
  const left = room >= 360 ? gridRight + 12 : at.right + 8 + W <= window.innerWidth - 8 ? at.right + 8 : Math.max(8, at.left - 8 - W);
  const top = Math.min(Math.max(8, at.top - 40), window.innerHeight - H - 8);
  return (
    <div className="mtg-big" style={{ left, top, width: W }} data-testid="mtg-big" data-type={T} data-level={k} data-strands={st.pairs.length} data-line={picked ? `${picked.from.j}.${picked.from.i}-${picked.to.j}.${picked.to.i}` : ''} data-line-tiles={picked ? picked.steps.length : ''} onMouseEnter={onEnter} onMouseLeave={onLeave}>
      <div className="mtg-big__head">
        <TypeIcon type={T} size={14} /> {T}, level {k} supertile: {picked
          ? `edge ${picked.from.j} to edge ${picked.to.j}, ${picked.steps.length} ${picked.steps.length === 1 ? 'tile' : 'tiles'}${picked.steps.length === 1 ? ` (${picked.steps[0].type} at ${picked.steps[0].path.join('.')})` : ''}`
          : `${st.pairs.length} strands${edge !== null ? `; edge ${edge} is ${metaEdge(T, edge, k).length} tile edges` : ''}`}
      </div>
      <ZoomPan testid="mtg-zoom">
        <SupertilePicture T={T} k={k} rule={rule} strands={strands} edge={edge} edges={edge === null ? [] : [edge]} onEdge={onEdge} numbers testid="mtg-big-pic" edgeId="mtg-big-edge" />
      </ZoomPan>
    </div>
  );
}
