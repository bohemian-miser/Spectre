/**
 * Metatiles by type and level: a row per type, a column per level, each
 * cell the metatile drawn from its pairing (`lib/hierarchy/metatileDrawing`).
 * Lines can be lit, one can be marked as the start, and a cell can be
 * marked as one in which a circuit closes. Tapping a cell picks the line
 * nearest the tap, which is also how a crossing on an edge is picked.
 * A cell can carry more drawing of its own (`overlay`, in the hexagon's
 * units, y down) and an outline colour with a caption.
 */
import { useMemo, type ReactNode } from 'react';
import { drawMetatile } from '../../lib/hierarchy/metatileDrawing';
import '../../styles/levelGrid.css';

/** Points along each drawn line. */
const POINTS = 9;

export interface GridTile {
  readonly perEdge: readonly number[];
  /** Per line: side and crossing of each end (j, i, j, i). */
  readonly lines: readonly number[];
}

export interface GridMarks {
  /** Lines lit, by index. */
  readonly lit?: ReadonlySet<number>;
  /** Lines lit in the second colour (pieces of a line above), by index, and a count shown on the cell. */
  readonly below?: ReadonlySet<number>;
  readonly pieces?: string;
  /** The line picked, by index. */
  readonly picked?: number | null;
  /** Circuits closing in this cell; 0 or left out for none. */
  readonly closes?: number;
  /** The closing in this cell is the one picked. */
  readonly closePicked?: boolean;
  /** Outline colour, and a line of text under the cell. */
  readonly ring?: string;
  readonly caption?: string;
}

export interface LevelGridProps {
  readonly types: readonly string[];
  readonly levels: readonly number[];
  readonly tile: (type: string, level: number) => GridTile | undefined;
  readonly marks?: (type: string, level: number) => GridMarks | undefined;
  /** Column heading. */
  readonly head: (level: number) => ReactNode;
  readonly rowLabel: (type: string) => ReactNode;
  /** Cell width in pixels. */
  readonly size: number;
  readonly onLine?: (type: string, level: number, line: number) => void;
  readonly onCloses?: (type: string, level: number) => void;
  /** Any tap on a cell, after `onLine`. */
  readonly onCell?: (type: string, level: number) => void;
  /** More drawing in a cell, over its lines. */
  readonly overlay?: (type: string, level: number) => ReactNode;
  /** Put after the last column heading, in a column of its own. */
  readonly after?: ReactNode;
  readonly testid?: string;
}

interface Drawn { readonly hex: string; readonly paths: readonly string[]; readonly xy: readonly number[] }

function draw(t: GridTile): Drawn {
  const d = drawMetatile(t.perEdge, t.lines, POINTS);
  const hex: string[] = [];
  for (let i = 0; i < 12; i += 2) hex.push(`${d.corners[i].toFixed(4)},${(-d.corners[i + 1]).toFixed(4)}`);
  const paths: string[] = [];
  for (let l = 0; l < d.paths.length; l += 2 * POINTS) {
    let s = '';
    for (let k = 0; k < POINTS; k++) s += `${k ? 'L' : 'M'}${d.paths[l + 2 * k].toFixed(3)} ${(-d.paths[l + 2 * k + 1]).toFixed(3)}`;
    paths.push(s);
  }
  return { hex: hex.join(' '), paths, xy: d.paths };
}

/** The line nearest a point (x, y up), or −1 if none is within `reach`. */
export function nearestLine(xy: readonly number[], x: number, y: number, reach: number): number {
  let best = -1, bestD = reach;
  for (let l = 0; l < xy.length / (2 * POINTS); l++) {
    const o = l * 2 * POINTS;
    for (let k = 0; k + 1 < POINTS; k++) {
      const ax = xy[o + 2 * k], ay = xy[o + 2 * k + 1], bx = xy[o + 2 * k + 2], by = xy[o + 2 * k + 3];
      const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
      const u = len > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len)) : 0;
      const d = Math.hypot(x - ax - u * dx, y - ay - u * dy);
      if (d < bestD) { bestD = d; best = l; }
    }
  }
  return best;
}

function Cell({ type, level, tile, marks, size, onLine, onCloses, onCell, overlay }: { type: string; level: number; tile: GridTile; marks: GridMarks | undefined; size: number; onLine?: LevelGridProps['onLine']; onCloses?: LevelGridProps['onCloses']; onCell?: LevelGridProps['onCell']; overlay?: ReactNode }): JSX.Element {
  const drawn = useMemo(() => draw(tile), [tile]);
  const count = drawn.paths.length;
  const lit = marks?.lit;
  const below = marks?.below;
  const rest = useMemo(() => drawn.paths.filter((_, i) => !lit?.has(i) && !below?.has(i) && i !== marks?.picked).join(''), [drawn, lit, below, marks?.picked]);
  const on = useMemo(() => (lit ? drawn.paths.filter((_, i) => lit.has(i) && i !== marks?.picked).join('') : ''), [drawn, lit, marks?.picked]);
  const under = useMemo(() => (below ? drawn.paths.filter((_, i) => below.has(i) && !lit?.has(i) && i !== marks?.picked).join('') : ''), [drawn, below, lit, marks?.picked]);
  const dim = (lit && lit.size > 0) || (below && below.size > 0);
  const picked = marks?.picked != null && marks.picked >= 0 ? drawn.paths[marks.picked] : null;
  const closes = marks?.closes ?? 0;
  const click = (e: React.MouseEvent<SVGSVGElement>): void => {
    if (!onLine) { onCell?.(type, level); return; }
    const box = e.currentTarget.getBoundingClientRect();
    // the view box is 2.24 units wide and high, centred on the origin
    const x = ((e.clientX - box.left) / box.width - 0.5) * 2.24, y = -((e.clientY - box.top) / box.height - 0.5) * 2.24;
    // within about six pixels of a line, however large the cell is drawn
    const i = nearestLine(drawn.xy, x, y, Math.max(0.06, (6 / box.width) * 2.24));
    if (i >= 0) onLine(type, level, i);
    onCell?.(type, level);
  };
  return (
    <figure className={`lg-cell${lit && lit.size > 0 ? ' is-lit' : ''}${below && below.size > 0 ? ' is-below' : ''}${closes > 0 ? ' is-closes' : ''}${marks?.closePicked ? ' is-close-picked' : ''}`} style={{ width: size, ...(marks?.ring ? { borderColor: marks.ring, boxShadow: `0 0 0 1px ${marks.ring}` } : {}) }} data-testid="lg-cell" data-type={type} data-level={level} data-lines={count} data-lit={lit?.size ?? 0} data-below={below?.size ?? 0} data-pieces={marks?.pieces ?? ''} data-closes={closes} data-picked={marks?.picked ?? ''}>
      <svg className="lg-svg" viewBox="-1.12 -1.12 2.24 2.24" role="img" aria-label={`${type}, ${level === 0 ? 'the tile' : `level ${level}`}: ${count} lines`} onClick={click}>
        <polygon points={drawn.hex} className="lg-hex" />
        <path d={rest} className={`lg-line${count > 40 ? ' is-thin' : ''}${dim ? ' is-dim' : ''}`} />
        {on ? <path d={on} className="lg-line is-on" /> : null}
        {under ? <path d={under} className="lg-line is-below" /> : null}
        {picked ? <path d={picked} className="lg-line is-picked" /> : null}
        {overlay}
      </svg>
      {marks?.caption ? <figcaption className="lg-caption" style={marks.ring ? { color: marks.ring } : undefined}>{marks.caption}</figcaption> : null}
      {marks?.pieces ? <span className="lg-pieces" data-testid="lg-pieces" title={`${marks.pieces} pieces of the line picked`}>×{marks.pieces.length > 9 ? `${marks.pieces.slice(0, 2)}e${marks.pieces.length - 1}` : marks.pieces}</span> : null}
      {closes > 0 ? (
        <button type="button" className="lg-closes" data-testid="lg-closes" aria-pressed={!!marks?.closePicked} onClick={() => onCloses?.(type, level)}>
          closes{closes > 1 ? ` ×${closes}` : ''}
        </button>
      ) : null}
    </figure>
  );
}

export function LevelGrid({ types, levels, tile, marks, head, rowLabel, size, onLine, onCloses, onCell, overlay, after, testid = 'level-grid' }: LevelGridProps): JSX.Element {
  return (
    <div className="lg-scroll" data-testid={testid}>
      <div className="lg-grid" style={{ gridTemplateColumns: `max-content repeat(${levels.length}, ${size}px)${after ? ' max-content' : ''}` }}>
        <span />
        {levels.map((l) => <div key={l} className="lg-head" data-testid="lg-head" data-level={l}>{head(l)}</div>)}
        {after ? <div className="lg-head lg-after">{after}</div> : null}
        {types.map((T) => (
          <div key={T} className="lg-row">
            <span className="lg-type">{rowLabel(T)}</span>
            {levels.map((l) => {
              const t = tile(T, l);
              return t ? <Cell key={l} type={T} level={l} tile={t} marks={marks?.(T, l)} size={size} onLine={onLine} onCloses={onCloses} onCell={onCell} overlay={overlay?.(T, l)} /> : <span key={l} />;
            })}
            {after ? <span /> : null}
          </div>
        ))}
      </div>
    </div>
  );
}
