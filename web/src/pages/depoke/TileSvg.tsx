/**
 * One metatile drawn large, as the Meta (depoke) page opens a cell: its
 * lines, those in `lit` lit, and `children` drawn over them.
 */
import { useMemo, type ReactNode } from 'react';
import type { GridTile } from '../../components/hierarchy/LevelGrid';
import { drawMetatile } from '../../lib/hierarchy/metatileDrawing';
import { POINTS, pathOf } from './model';

/** Path data of a metatile's lines, split into those in `lit` and the rest. */
function linePaths(t: GridTile, lit: ReadonlySet<number> | null): { rest: string; on: string } {
  const d = drawMetatile(t.perEdge, t.lines, POINTS);
  const rest: number[][] = [], on: number[][] = [];
  for (let l = 0; l * 2 * POINTS < d.paths.length; l++) (lit?.has(l) ? on : rest).push(d.paths.slice(l * 2 * POINTS, (l + 1) * 2 * POINTS));
  return { rest: pathOf(rest), on: pathOf(on) };
}

const HEXAGON = [0, 1, 2, 3, 4, 5].map((j) => `${Math.cos((j * Math.PI) / 3).toFixed(4)},${(-Math.sin((j * Math.PI) / 3)).toFixed(4)}`).join(' ');

/** The side of the hexagon a tap at (x, y) is nearest the middle of, or null near the centre. */
export const sideAt = (x: number, y: number): number | null => (Math.hypot(x, y) > 0.45 ? Math.floor(((Math.atan2(y, x) / (Math.PI / 3)) % 6 + 6) % 6) : null);

/** Side j of the hexagon, drawn heavy. */
export function SideMark({ j }: { j: number }): JSX.Element {
  const a = [Math.cos((j * Math.PI) / 3), Math.sin((j * Math.PI) / 3)], b = [Math.cos(((j + 1) * Math.PI) / 3), Math.sin(((j + 1) * Math.PI) / 3)];
  return <path className="dp-side" data-testid="dp-side-mark" d={`M${a[0].toFixed(4)} ${(-a[1]).toFixed(4)}L${b[0].toFixed(4)} ${(-b[1]).toFixed(4)}`} />;
}

export function TileSvg({ tile, lit, children, className, label, onClick }: { tile: GridTile; lit?: ReadonlySet<number> | null; children?: ReactNode; className?: string; label: string; onClick?: (x: number, y: number) => void }): JSX.Element {
  const paths = useMemo(() => linePaths(tile, lit ?? null), [tile, lit]);
  const thin = tile.lines.length / 4 > 40;
  return (
    <svg className={`dp-svg${className ? ` ${className}` : ''}`} viewBox="-1.12 -1.12 2.24 2.24" role="img" aria-label={label}
      onClick={onClick ? (e) => { const b = e.currentTarget.getBoundingClientRect(); onClick(((e.clientX - b.left) / b.width - 0.5) * 2.24, -((e.clientY - b.top) / b.height - 0.5) * 2.24); } : undefined}>
      <polygon points={HEXAGON} className="lg-hex" />
      <path d={paths.rest} className={`lg-line${thin ? ' is-thin' : ''}${paths.on ? ' is-dim' : ''}`} />
      {paths.on ? <path d={paths.on} className="lg-line is-on" /> : null}
      {children}
    </svg>
  );
}
