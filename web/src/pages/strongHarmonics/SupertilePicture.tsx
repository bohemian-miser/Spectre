/**
 * Small hexagon pictures shared by the matrix pages:
 *
 *  - `TypeIcon`: a tile type, a hexagon in its colour;
 *  - `EdgeIcon`: a tile type with one edge drawn thick;
 *  - `PairIcon`: a plain hexagon with a chord between two edges;
 *  - `SupertilePicture`: a level-k supertile on its tiles, some of its edges
 *    drawn along it, strands drawn through it (`strandPathD`), and the
 *    crossings they start and end at.
 */
import { useMemo } from 'react';
import { HEX_TYPES, buildSystem, flatten, transPt, type Affine, type HexType, type Pt } from '../../core';
import { HEX_CENTRE, HEX_OUTLINE, strandPathD, tilePoints } from '../../lib/hexBoard';
import { tileColor } from '../certificate/Pictures';
import { metaEdge } from './metaEdge';

const ID: Affine = [1, 0, 0, 0, 1, 0];
const HEX_PTS = tilePoints(ID);

function box(pts: readonly Pt[], pad: number): string {
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const m = Math.max(x1 - x0, y1 - y0) * pad;
  return `${x0 - m} ${y0 - m} ${x1 - x0 + 2 * m} ${y1 - y0 + 2 * m}`;
}
const ICON_VB = box(HEX_OUTLINE, 0.08);
const mid = (e: number): Pt => { const a = HEX_OUTLINE[e], b = HEX_OUTLINE[(e + 1) % 6]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };

export function TypeIcon({ type, size = 18 }: { type: HexType; size?: number }): JSX.Element {
  return (
    <svg className="hexicon" width={size} height={size} viewBox={ICON_VB} role="img" aria-label={type}>
      <polygon points={HEX_PTS} fill={tileColor(type)} className="hexicon__hex" />
    </svg>
  );
}

export function EdgeIcon({ type, edge, size = 16 }: { type: HexType; edge: number; size?: number }): JSX.Element {
  const a = HEX_OUTLINE[edge], b = HEX_OUTLINE[(edge + 1) % 6];
  return (
    <svg className="hexicon" width={size} height={size} viewBox={ICON_VB} role="img" aria-label={`${type} edge ${edge}`}>
      <polygon points={HEX_PTS} fill={tileColor(type)} className="hexicon__hex" />
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="hexicon__edge" />
    </svg>
  );
}

export function PairIcon({ a, b, size = 20 }: { a: number; b: number; size?: number }): JSX.Element {
  const p = mid(a), q = mid(b);
  return (
    <svg className="hexicon" width={size} height={size} viewBox={ICON_VB} role="img" aria-label={`edges ${a} and ${b}`}>
      <polygon points={HEX_PTS} className="hexicon__hex is-plain" />
      <path d={`M ${p.x} ${p.y} Q ${HEX_CENTRE.x} ${HEX_CENTRE.y} ${q.x} ${q.y}`} className="hexicon__chord" />
    </svg>
  );
}

export interface DrawnStrand {
  readonly steps: readonly { readonly type: HexType; readonly path: readonly number[]; readonly entry: number; readonly exit: number }[];
  /** drawn in the accent, or second (lighter) */
  readonly tone?: 'main' | 'second';
}

/** A level-k T with `edges` drawn along its border and `strands` through it. */
export function SupertilePicture({ T, k, rule, edges = [], strands = [], testid }: { T: HexType; k: number; rule: readonly number[]; edges?: readonly number[]; strands?: readonly DrawnStrand[]; testid?: string }): JSX.Element {
  const tiles = useMemo(() => flatten(buildSystem('hex', k)[T]), [T, k]);
  const byId = useMemo(() => new Map(tiles.map((t) => [t.id, t])), [tiles]);
  const vb = useMemo(() => box(tiles.flatMap((t) => [0, 2, 4].map((j) => transPt(t.xform, HEX_OUTLINE[j]))), 0.04), [tiles]);
  const fill = useMemo(() => {
    const by = new Map<HexType, string>();
    for (const t of tiles) by.set(t.type as HexType, `${by.get(t.type as HexType) ?? ''}M${tilePoints(t.xform).replace(/ /g, 'L')}Z`);
    return HEX_TYPES.filter((x) => by.has(x)).map((x) => [x, by.get(x)!] as const);
  }, [tiles]);
  const size = Math.sqrt(tiles.length);
  const sw = 0.05 * Math.max(1, size / 2.5);
  const xf = (path: readonly number[]) => byId.get(path.join('.'))!.xform;
  const edgeD = edges.map((j) => metaEdge(T, j, k).map((p) => { const t = xf(p.path); const a = transPt(t, HEX_OUTLINE[p.edge]), b = transPt(t, HEX_OUTLINE[(p.edge + 1) % 6]); return `M${a.x} ${a.y}L${b.x} ${b.y}`; }).join('')).join('');
  return (
    <svg className="stp" viewBox={vb} data-testid={testid} data-level={k} data-type={T} data-strands={strands.length} data-strand-tiles={strands.reduce((a, s) => a + s.steps.length, 0)} role="img" aria-label={`A level-${k} ${T}`}>
      {fill.map(([type, d]) => <path key={type} d={d} fill={tileColor(type)} fillOpacity={0.35} stroke="var(--panel)" strokeWidth={sw * 0.5} />)}
      {edgeD && <path d={edgeD} className="stp__edge" strokeWidth={sw * 2.4} />}
      {strands.map((s, i) => {
        const d = strandPathD(s.steps.map((x) => ({ type: x.type, entry: x.entry, exit: x.exit, xform: xf(x.path) })), rule);
        return <path key={i} d={d} className={`stp__strand${s.tone === 'second' ? ' is-second' : ''}`} strokeWidth={sw * 2} />;
      })}
    </svg>
  );
}
