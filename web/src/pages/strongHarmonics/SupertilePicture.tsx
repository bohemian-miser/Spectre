/**
 * Small hexagon pictures shared by the Strong harmonics and Routing matrices
 * pages:
 *
 *  - `TypeIcon`: a tile type, a hexagon in its colour;
 *  - `EdgeIcon`: a tile type with one edge drawn thick;
 *  - `PairIcon`: a plain hexagon with a chord between two edges;
 *  - `SupertilePicture`: a level-k supertile on its tiles, with some of its
 *    edges drawn along it, the crossings on one edge (the matched one
 *    filled), strands drawn through it (`strandPathD`), and at level 0
 *    numbered edges that answer a hover (at higher levels, whole supertile
 *    edges);
 *  - `Metatile`: a supertile as a plain hexagon with one line per strand
 *    between the edges it crosses;
 *  - `EdgeNumbers`: an edge's index round the hexagon, and its edge number
 *    in the rule in a circle of its class colour.
 */
import { useMemo } from 'react';
import { HEX_TYPES, buildSystem, flatten, transPt, type Affine, type HexType, type Pt } from '../../core';
import { HEX_CENTRE, HEX_OUTLINE, pointOnEdge, strandPathD, tileCentre, tilePoints } from '../../lib/hexBoard';
import { tileColor } from '../certificate/Pictures';
import { crossingsOn, metaEdge } from './metaEdge';
import { edgeNumber, hexCorners, hexLineD, onSide } from './edgeSummary';
import { edgeClassColor } from '../../lib/palette';
import '../../styles/supertile-picture.css';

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

/**
 * Edge j's index, plain, at `at`, and further out along `out` (a unit
 * vector) its edge number in the rule, in a circle of the class colour,
 * filled when the rule uses that class (as on the combination picker).
 */
export function EdgeNumbers({ T, j, at, out, size, rule, testid }: { T: HexType; j: number; at: Pt; out: Pt; size: number; rule: readonly number[]; testid?: string }): JSX.Element {
  const n = edgeNumber(T, j);
  const c = { x: at.x + out.x * size * 1.25, y: at.y + out.y * size * 1.25 };
  const on = rule.includes(n);
  return (
    <g className="edgenums" data-testid={testid} data-index={j} data-number={n} pointerEvents="none">
      <text x={at.x} y={at.y} fontSize={size} className="edgenums__index">{j}</text>
      <circle cx={c.x} cy={c.y} r={size * 0.58} className={`edgenums__badge${on ? ' is-on' : ''}`} style={{ ['--c' as string]: edgeClassColor(n) }} strokeWidth={size * 0.1} />
      <text x={c.x} y={c.y} fontSize={size * 0.78} className={`edgenums__number${on ? ' is-on' : ''}`}>{n}</text>
    </g>
  );
}

export interface DrawnStrand {
  readonly steps: readonly { readonly type: HexType; readonly path: readonly number[]; readonly entry: number; readonly exit: number }[];
  /** drawn in the text colour, or in the accent */
  readonly tone?: 'main' | 'second';
  /** drawn in this colour instead */
  readonly color?: string;
  /** drawn faint */
  readonly faded?: boolean;
  /** drawn thicker, or thinner */
  readonly bold?: boolean;
  readonly thin?: boolean;
  /** drawn over a wider line of this colour: the picked circuit's */
  readonly halo?: string;
  /** the strand picked out: drawn thickest, on top, and if short with a ring round each of its tiles */
  readonly hot?: boolean;
}

/** A strand with fewer tiles than this gets a ring round each tile when picked out, so a one-tile strand in a corner shows. */
export const SHORT_STRAND = 5;

export interface SupertilePictureProps {
  readonly T: HexType;
  readonly k: number;
  readonly rule: readonly number[];
  /** edges drawn along the border */
  readonly edges?: readonly number[];
  /** the crossings on one edge, the matched one (by index) filled */
  readonly crossings?: { readonly edge: number; readonly matched: number | null } | null;
  readonly strands?: readonly DrawnStrand[];
  /** numbered edges that call this on hover, `edge` drawn as hovered (at level k > 0, the whole supertile edge) */
  readonly onEdge?: (j: number) => void;
  readonly edge?: number | null;
  /** test ids: the picture, each numbered edge (`${edgeId}-${j}`), and the matched crossing */
  readonly testid?: string;
  readonly edgeId?: string;
  readonly matchedId?: string;
  /** each edge's index and edge number (`EdgeNumbers`) */
  readonly numbers?: boolean;
}

export function SupertilePicture({ T, k, rule, edges = [], crossings = null, strands = [], onEdge, edge = null, testid, edgeId = 'stp-edge', matchedId, numbers = false }: SupertilePictureProps): JSX.Element {
  const tiles = useMemo(() => flatten(buildSystem('hex', k)[T]), [T, k]);
  const byId = useMemo(() => new Map(tiles.map((t) => [t.id, t])), [tiles]);
  const vb = useMemo(() => box(tiles.flatMap((t) => [0, 1, 2, 3, 4, 5].map((j) => transPt(t.xform, HEX_OUTLINE[j]))), numbers ? (k === 0 ? 0.3 : 0.24) : k === 0 ? 0.1 : onEdge ? 0.12 : 0.04), [tiles, k, !onEdge, numbers]);
  const fill = useMemo(() => {
    const by = new Map<HexType, string>();
    for (const t of tiles) by.set(t.type as HexType, `${by.get(t.type as HexType) ?? ''}M${tilePoints(t.xform).replace(/ /g, 'L')}Z`);
    return HEX_TYPES.filter((x) => by.has(x)).map((x) => [x, by.get(x)!] as const);
  }, [tiles]);
  const sw = k === 0 ? 0.035 : 0.05 * Math.max(1, Math.sqrt(tiles.length) / 2.5);
  const xf = (path: readonly number[]) => byId.get(path.join('.'))!.xform;
  const pieces = edges.flatMap((j) => metaEdge(T, j, k));
  const pieceD = (ps: readonly { path: readonly number[]; edge: number }[]) => ps.map((p) => { const t = xf(p.path); const a = transPt(t, HEX_OUTLINE[p.edge]), b = transPt(t, HEX_OUTLINE[(p.edge + 1) % 6]); return `M${a.x} ${a.y}L${b.x} ${b.y}`; }).join('');
  const edgeD = pieceD(pieces);
  // at k > 0, each whole supertile edge as one hover target, numbered outside its middle
  const hoverable = !!onEdge;
  const metaEdges = useMemo(() => {
    if (k === 0 || !(hoverable || numbers)) return [];
    const all = tiles.flatMap((t) => [0, 2, 4].map((j) => transPt(t.xform, HEX_OUTLINE[j])));
    const c = { x: all.reduce((a, p) => a + p.x, 0) / all.length, y: all.reduce((a, p) => a + p.y, 0) / all.length };
    const xs = all.map((p) => p.x), span = Math.max(...xs) - Math.min(...xs);
    return [0, 1, 2, 3, 4, 5].map((j) => {
      const ps = metaEdge(T, j, k);
      let x = 0, y = 0;
      for (const p of ps) { const t = byId.get(p.path.join('.'))!.xform; const a = transPt(t, HEX_OUTLINE[p.edge]), b = transPt(t, HEX_OUTLINE[(p.edge + 1) % 6]); x += a.x + b.x; y += a.y + b.y; }
      const m = { x: x / (2 * ps.length), y: y / (2 * ps.length) };
      const d = Math.hypot(m.x - c.x, m.y - c.y) || 1, push = span * 0.09;
      const out = { x: (m.x - c.x) / d, y: (m.y - c.y) / d };
      return { j, d: pieceD(ps), out, num: { x: m.x + out.x * push, y: m.y + out.y * push } };
    });
  }, [T, k, tiles, byId, hoverable, numbers]);
  const dots = crossings === null ? [] : crossingsOn(T, crossings.edge, k, rule).flatMap((c, i) => {
    const p = pointOnEdge(c.type, rule, c.edge);
    return p ? [{ i, at: transPt(xf(c.path), p) }] : [];
  });
  return (
    <svg className="stp" viewBox={vb} data-testid={testid} data-level={k} data-type={T} data-edge={edge ?? ''} data-pieces={pieces.length} data-crossings={dots.length} data-strands={strands.length} data-strand-tiles={strands.reduce((a, s) => a + s.steps.length, 0)} role="img" aria-label={`A level-${k} ${T}`}>
      {fill.map(([type, d]) => <path key={type} d={d} fill={tileColor(type)} fillOpacity={k === 0 ? 0.6 : 0.38} stroke="var(--panel)" strokeWidth={sw * 0.6} />)}
      {k > 0 && edgeD && <path d={edgeD} className="stp__edge" strokeWidth={sw * 2.5} />}
      {[...strands.filter((s) => !s.hot), ...strands.filter((s) => s.hot)].map((s, i) => {
        const d = strandPathD(s.steps.map((x) => ({ type: x.type, entry: x.entry, exit: x.exit, xform: xf(x.path) })), rule);
        const line = <path key={i} d={d} className={`stp__strand${s.tone === 'second' ? ' is-second' : ''}${s.faded ? ' is-faded' : ''}${s.hot ? ' is-hot' : ''}`} style={{ stroke: s.color, strokeWidth: `calc(${sw * (s.hot ? 5.5 : s.bold ? 3.4 : s.thin ? 1.3 : 2)}px * var(--zp-thin, 1))` }} data-testid={s.hot ? `${testid}-hot` : undefined} data-tiles={s.hot ? s.steps.length : undefined} />;
        return s.halo && !s.faded ? [<path key={`h${i}`} d={d} className="stp__halo" style={{ stroke: s.halo, strokeWidth: `calc(${sw * 7}px * var(--zp-thin, 1))` }} />, line] : line;
      })}
      {strands.filter((s) => s.hot && s.steps.length < SHORT_STRAND).flatMap((s) => s.steps.map((x, i) => {
        const c = tileCentre(xf(x.path));
        return <circle key={`${x.path.join('.')}.${i}`} cx={c.x} cy={c.y} r={k === 0 ? 0.62 : Math.max(0.95, sw * 9)} className="stp__mark" style={{ stroke: s.color, strokeWidth: `calc(${k === 0 ? 0.06 : sw * 1.6}px * var(--zp-thin, 1))` }} data-testid={testid && `${testid}-mark`} data-path={x.path.join('.')} data-type={x.type} />;
      }))}
      {k === 0 && (onEdge || numbers) && [0, 1, 2, 3, 4, 5].map((j) => {
        const a = HEX_OUTLINE[j], b = HEX_OUTLINE[(j + 1) % 6], m = mid(j);
        const out = { x: HEX_CENTRE.x + (m.x - HEX_CENTRE.x) * (numbers ? 1.24 : 1.28), y: HEX_CENTRE.y + (m.y - HEX_CENTRE.y) * (numbers ? 1.24 : 1.28) };
        const len = Math.hypot(m.x - HEX_CENTRE.x, m.y - HEX_CENTRE.y);
        return (
          <g key={j} className={`stp-edge${edge === j ? ' is-on' : ''}`} data-testid={`${edgeId}-${j}`} tabIndex={onEdge ? 0 : undefined} role={onEdge ? 'button' : undefined} aria-label={`Edge ${j}`} onMouseEnter={onEdge && (() => onEdge(j))} onFocus={onEdge && (() => onEdge(j))}>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="stp-edge__hit" />
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="stp-edge__line" />
            {numbers
              ? <EdgeNumbers T={T} j={j} at={out} out={{ x: (m.x - HEX_CENTRE.x) / len, y: (m.y - HEX_CENTRE.y) / len }} size={0.22} rule={rule} testid={testid && `${testid}-num-${j}`} />
              : <text x={out.x} y={out.y} className="stp-edge__num">{j}</text>}
          </g>
        );
      })}
      {metaEdges.map((m) => (
        <g key={m.j} className={`stp-medge${edge === m.j ? ' is-on' : ''}`} data-testid={`${edgeId}-${m.j}`} tabIndex={onEdge ? 0 : undefined} role={onEdge ? 'button' : undefined} aria-label={`Edge ${m.j}`} onMouseEnter={onEdge && (() => onEdge(m.j))} onFocus={onEdge && (() => onEdge(m.j))}>
          <path d={m.d} className="stp-medge__hit" strokeWidth={sw * 9} />
          <path d={m.d} className="stp-medge__line" strokeWidth={sw * (edge === m.j ? 3 : 1)} />
          {numbers
            ? <EdgeNumbers T={T} j={m.j} at={m.num} out={m.out} size={sw * 9} rule={rule} testid={testid && `${testid}-num-${m.j}`} />
            : <text x={m.num.x} y={m.num.y} className="stp-medge__num" fontSize={sw * 9}>{m.j}</text>}
        </g>
      ))}
      {dots.map((c) => {
        const matched = k === 0 || c.i === crossings!.matched;
        return <circle key={c.i} cx={c.at.x} cy={c.at.y} r={k === 0 ? 0.07 : sw * 2.2} className={`stp__cross${matched ? ' is-matched' : ''}`} data-testid={matched && k > 0 ? matchedId : undefined} />;
      })}
    </svg>
  );
}

export interface HexLine {
  readonly from: { readonly j: number; readonly i: number };
  readonly to: { readonly j: number; readonly i: number };
  readonly color: string;
  readonly faded?: boolean;
  readonly bold?: boolean;
  readonly thin?: boolean;
  /** drawn over a wider line of this colour: the picked circuit's */
  readonly halo?: string;
}

export interface MetatileProps {
  readonly T: HexType;
  readonly k: number;
  /** crossings on each of the six edges */
  readonly perEdge: readonly number[];
  readonly lines: readonly HexLine[];
  readonly edge?: number | null;
  readonly onEdge?: (j: number) => void;
  readonly testid?: string;
  /** with each edge's index and edge number (`EdgeNumbers`) */
  readonly rule?: readonly number[];
  /** The hexagon's corners, if already known; left out, `hexCorners(T, k)`, which builds the level-k supertile. */
  readonly corners?: readonly Pt[];
  /** lines that call this on hover (null on leaving), line `line` drawn as hovered */
  readonly onLine?: (i: number | null) => void;
  readonly line?: number | null;
}

/**
 * A level-k supertile's metatile: a plain hexagon where side j is its edge j (turned to
 * point the way edge j does in the supertile's picture), and each strand
 * that crosses the border is one line between the sides it crosses, its ends
 * spaced along each side in the order of the crossings on the real edge.
 */
export function Metatile({ T, k, perEdge, lines, edge = null, onEdge, testid, rule, corners: given, onLine, line = null }: MetatileProps): JSX.Element {
  const corners = useMemo(() => given ?? hexCorners(T, k), [given, T, k]);
  const r = rule ? 1.72 : 1.3;
  const vb = `${HEX_CENTRE.x - r} ${HEX_CENTRE.y - r} ${2 * r} ${2 * r}`;
  const at = (e: { j: number; i: number }) => onSide(corners, e.j, e.i, perEdge[e.j]);
  const drawn = lines.map((l) => ({ l, a: at(l.from), b: at(l.to) }));
  const uTurns = lines.filter((l) => l.from.j === l.to.j).length;
  return (
    <svg className="metatile" viewBox={vb} data-testid={testid} data-type={T} data-level={k} data-edge={edge ?? ''} data-lines={lines.length} data-uturns={uTurns} data-ends={2 * lines.length} data-crossings={perEdge.reduce((a, x) => a + x, 0)} data-pairs={lines.map((l) => `${l.from.j}.${l.from.i}-${l.to.j}.${l.to.i}`).join(' ')} role="img" aria-label={`The level-${k} ${T} metatile: ${lines.length} strands between its edges`}>
      <polygon points={corners.map((p) => `${p.x},${p.y}`).join(' ')} className="metatile__hex" />
      {drawn.map(({ l, a, b }, n) => l.halo && !l.faded && <path key={`h${n}`} d={hexLineD(a, b, l.from.j === l.to.j)} className="metatile__halo" stroke={l.halo} />)}
      {drawn.map(({ l, a, b }, n) => (
        <path key={n} d={hexLineD(a, b, l.from.j === l.to.j)} className={`metatile__line${l.faded ? ' is-faded' : ''}${line === n ? ' is-hot' : l.bold ? ' is-bold' : l.thin ? ' is-thin' : ''}`} stroke={l.color} data-testid={testid ? `${testid}-line` : undefined} />
      ))}
      {onLine && drawn.map(({ l, a, b }, n) => (
        <path key={`hit${n}`} d={hexLineD(a, b, l.from.j === l.to.j)} className="metatile__hit" data-testid={testid ? `${testid}-hit-${l.from.j}.${l.from.i}-${l.to.j}.${l.to.i}` : undefined} onMouseEnter={() => onLine(n)} onMouseLeave={() => onLine(null)} />
      ))}
      {[0, 1, 2, 3, 4, 5].map((j) => {
        const a = corners[j], b = corners[(j + 1) % 6];
        const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const out = { x: HEX_CENTRE.x + (m.x - HEX_CENTRE.x) * 1.22, y: HEX_CENTRE.y + (m.y - HEX_CENTRE.y) * 1.22 };
        const len = Math.hypot(m.x - HEX_CENTRE.x, m.y - HEX_CENTRE.y);
        return (
          <g key={j} className={`metatile-side${edge === j ? ' is-on' : ''}`} data-testid={testid ? `${testid}-side-${j}` : undefined} tabIndex={onEdge ? 0 : undefined} role={onEdge ? 'button' : undefined} aria-label={`Edge ${j}`} onMouseEnter={onEdge && (() => onEdge(j))} onFocus={onEdge && (() => onEdge(j))}>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="metatile-side__hit" />
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="metatile-side__line" />
            {rule
              ? <EdgeNumbers T={T} j={j} at={out} out={{ x: (m.x - HEX_CENTRE.x) / len, y: (m.y - HEX_CENTRE.y) / len }} size={0.21} rule={rule} testid={testid && `${testid}-num-${j}`} />
              : <text x={out.x} y={out.y} className="metatile-side__num">{j}</text>}
          </g>
        );
      })}
      {drawn.flatMap(({ l, a, b }, n) => [a, b].map((p, e) => <circle key={`${n}.${e}`} cx={p.x} cy={p.y} r={0.022} className="metatile__end" fill={l.color} fillOpacity={l.faded ? 0.3 : 1} />))}
    </svg>
  );
}
