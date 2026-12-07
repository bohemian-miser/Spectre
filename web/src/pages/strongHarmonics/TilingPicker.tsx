/**
 * Pick a strand from the tiling: a level-`root` Delta of the combination on
 * its tiles, every chord drawn, zooming and panning (`ZoomPan`). Clicking a
 * tile picks the strand through it: the chord nearest the click when one is
 * clearly nearest, or else a choice of the tile's chords.
 */
import { useEffect, useMemo, useState } from 'react';
import { buildSystem, flatten, inv, orientCurve, strandCurve, transPt, type Affine, type HexType, type Pt, type TileTypeId } from '../../core';
import { HEX_OUTLINE, chordD, pointOnEdge, strandPathD, tilePoints } from '../../lib/hexBoard';
import { tileColor } from '../certificate/Pictures';
import { edgeOfPos, offsets } from '../harmonicProof/simulation';
import type { Border, State } from '../period/period';
import type { Step } from '../routing/routing';
import { PairIcon } from './SupertilePicture';
import { ZoomPan } from './ZoomPan';

/** The level of the Delta drawn. */
export const TILING_LEVEL = 4;

/** A tile's chords under the combination, as pairs of edges. */
export function chordsOf(tile: Border): [number, number][] {
  const o = offsets(tile);
  const out: [number, number][] = [];
  for (let p = 0; p < tile.mate.length; p++) if (tile.mate[p] > p) out.push([edgeOfPos(o, p).j, edgeOfPos(o, tile.mate[p]).j]);
  return out;
}

/** How far the point q (in the tile's own frame) is from the chord between edges a and b. */
export function chordDistance(type: HexType, rule: readonly number[], a: number, b: number, q: Pt): number {
  const p0 = pointOnEdge(type, rule, a), p3 = pointOnEdge(type, rule, b);
  if (!p0 || !p3) return Infinity;
  const [p1, p2] = orientCurve(strandCurve('hex', type as TileTypeId, p0, p3), p0);
  let best = Infinity;
  for (let i = 0; i <= 24; i++) {
    const t = i / 24, s = 1 - t;
    const x = s * s * s * p0.x + 3 * s * s * t * p1.x + 3 * s * t * t * p2.x + t * t * t * p3.x;
    const y = s * s * s * p0.y + 3 * s * s * t * p1.y + 3 * s * t * t * p2.y + t * t * t * p3.y;
    best = Math.min(best, Math.hypot(x - q.x, y - q.y));
  }
  return best;
}

/** Of the tile's chords, the one a click at q (tile frame) means: the nearest, when it is near and clearly nearer than the next; else null. */
export function chordAt(type: HexType, rule: readonly number[], chords: readonly [number, number][], q: Pt): number | null {
  if (chords.length === 1) return 0;
  const d = chords.map(([a, b]) => chordDistance(type, rule, a, b, q));
  const order = d.map((_, i) => i).sort((x, y) => d[x] - d[y]);
  return d[order[0]] < 0.22 && d[order[1]] - d[order[0]] > 0.08 ? order[0] : null;
}

export interface TilingPickerProps {
  readonly states: readonly State[];
  readonly rule: readonly number[];
  readonly label: string;
  /** the picked strand's tiles in the tiling, drawn over it */
  readonly strand: readonly Step[] | null;
  readonly onPick: (path: readonly number[], edge: number) => void;
  readonly onClose: () => void;
}

export function TilingPicker({ states, rule, label, strand, onPick, onClose }: TilingPickerProps): JSX.Element {
  const tiles = useMemo(() => flatten(buildSystem('hex', TILING_LEVEL).Delta), []);
  const byId = useMemo(() => new Map(tiles.map((t) => [t.id, t])), [tiles]);
  const vb = useMemo(() => {
    const pts = tiles.flatMap((t) => [0, 2, 4].map((j) => transPt(t.xform, HEX_OUTLINE[j])));
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const x0 = Math.min(...xs) - 1, y0 = Math.min(...ys) - 1;
    return `${x0} ${y0} ${Math.max(...xs) + 1 - x0} ${Math.max(...ys) + 1 - y0}`;
  }, [tiles]);
  const chordsD = useMemo(() => tiles.map((t) => {
    const type = t.type as HexType;
    return chordsOf(states[0][type]).map(([a, b]) => {
      const p = pointOnEdge(type, rule, a), q = pointOnEdge(type, rule, b);
      return p && q ? chordD(t.xform as Affine, type, p, q) : '';
    }).join(' ');
  }).join(' '), [tiles, states, rule]);
  const strandD = useMemo(() => (strand ? strandPathD(strand.map((x) => ({ type: x.type, entry: x.entry, exit: x.exit, xform: byId.get(x.path.join('.'))!.xform as Affine })), rule) : ''), [strand, byId, rule]);
  const [choice, setChoice] = useState<{ id: string; at: { x: number; y: number }; chords: [number, number][] } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { if (choice) setChoice(null); else onClose(); } };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [choice, onClose]);

  const pathOf = (id: string) => (id === '' ? [] : id.split('.').map(Number));
  const click = (e: React.MouseEvent<SVGSVGElement>) => {
    setChoice(null);
    const el = (e.target as Element).closest('[data-tile]');
    if (!el) return;
    const id = el.getAttribute('data-tile')!;
    const t = byId.get(id)!;
    const type = t.type as HexType;
    const chords = chordsOf(states[0][type]);
    if (!chords.length) { setNote(`No strand crosses this ${type}.`); return; }
    const svg = e.currentTarget;
    const m = svg.getScreenCTM();
    if (!m) return;
    const sp = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    const q = transPt(inv(t.xform as Affine), { x: sp.x, y: sp.y });
    const i = chordAt(type, rule, chords, q);
    if (i !== null) { setNote(null); onPick(pathOf(id), chords[i][0]); return; }
    const box = (e.currentTarget.closest('.tp') as HTMLElement).getBoundingClientRect();
    setChoice({ id, at: { x: e.clientX - box.left, y: e.clientY - box.top }, chords });
  };

  return (
    <div className="tp-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="tp" role="dialog" aria-label="Pick a strand from the tiling" data-testid="tp">
        <div className="tp__head">
          <span>{label}</span>
          {note && <span className="bu-muted" data-testid="tp-note">{note}</span>}
          <button type="button" className="tp__close" onClick={onClose} aria-label="Close" data-testid="tp-close">×</button>
        </div>
        <ZoomPan testid="tp-zoom" className="tp__zoom">
          <svg className="tp__svg" viewBox={vb} onClick={click} data-testid="tp-svg" data-tiles={tiles.length} data-strand={strand ? strand.length : 0}>
            {tiles.map((t) => <path key={t.id} d={`M${tilePoints(t.xform).replace(/ /g, 'L')}Z`} fill={tileColor(t.type as HexType)} className="tp__tile" data-tile={t.id} />)}
            <path d={chordsD} className="tp__chords" />
            {strandD && <path d={strandD} className="tp__strand" />}
          </svg>
        </ZoomPan>
        {choice && (
          <div className="tp-choice" style={{ left: choice.at.x, top: choice.at.y }} data-testid="tp-choice">
            {choice.chords.map(([a, b], i) => (
              <button key={i} type="button" onClick={() => { setChoice(null); onPick(pathOf(choice.id), a); }} data-testid={`tp-choice-${i}`} aria-label={`The strand from edge ${a} to edge ${b}`}>
                <PairIcon a={a} b={b} size={26} /> {a}–{b}
              </button>
            ))}
          </div>
        )}
        <p className="tp__foot bu-muted">Click a strand. Wheel to zoom, drag to pan.</p>
      </div>
    </div>
  );
}
