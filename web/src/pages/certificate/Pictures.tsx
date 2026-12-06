/**
 * The Certificate page's pictures: tiles and strands in SVG, a matrix grid,
 * strips of coloured blocks, and bars of counts.
 */
import { PALETTE_BRIGHT, rgbToCss } from '../../core';

export interface Tile { readonly t: string; readonly p: readonly number[]; readonly piece: string }

/** One colour per index, spread round the wheel, readable on light and dark. */
export const hue = (i: number, n: number): string => `hsl(${Math.round((360 * i) / Math.max(1, n) + 20) % 360} 70% 52%)`;
export const tileColor = (t: string): string => rgbToCss(PALETTE_BRIGHT[t] ?? [128, 128, 128]);

function boxOf(points: Iterable<readonly [number, number]>, pad = 0.04): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of points) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  const w = x1 - x0, h = y1 - y0, m = Math.max(w, h) * pad;
  return [x0 - m, y0 - m, w + 2 * m, h + 2 * m];
}

/**
 * Tiles filled by the piece they lie in (or by type), and strands drawn
 * through tile centres, each run of one colour as its own polyline.
 */
export function TilePicture(props: {
  tiles: readonly Tile[];
  strands: readonly { readonly points: readonly (readonly [number, number])[]; readonly colors: readonly string[]; readonly width?: number }[];
  fill: (t: Tile) => string;
  label: string;
  testid?: string;
  height?: number;
  /** Fit the view to the strands (with a margin) rather than to everything. */
  fitStrands?: boolean;
}): JSX.Element {
  const pts: [number, number][] = [];
  if (!props.fitStrands) for (const t of props.tiles) for (let i = 0; i < t.p.length; i += 2) pts.push([t.p[i], t.p[i + 1]]);
  for (const s of props.strands) for (const p of s.points) pts.push([p[0], p[1]]);
  const [x, y, w, h] = boxOf(pts, props.fitStrands ? 0.15 : 0.04);
  const sw = Math.max(w, h) / 300;
  return (
    <svg className="ce-pic" viewBox={`${x} ${y} ${w} ${h}`} role="img" aria-label={props.label} data-testid={props.testid} style={{ height: props.height ?? 320 }} data-tiles={props.tiles.length}>
      <g transform={`translate(0 ${2 * y + h}) scale(1 -1)`}>
        {props.tiles.map((t, i) => (
          <polygon key={i} points={Array.from({ length: t.p.length / 2 }, (_, k) => `${t.p[2 * k]},${t.p[2 * k + 1]}`).join(' ')} fill={props.fill(t)} stroke="var(--bg)" strokeWidth={sw * 0.4} />
        ))}
        {props.strands.map((s, si) => {
          // split into runs of one colour, each run overlapping the next by a point
          const runs: { c: string; pts: (readonly [number, number])[] }[] = [];
          s.points.forEach((p, i) => {
            const c = s.colors[i];
            const last = runs[runs.length - 1];
            if (last && last.c === c) last.pts.push(p);
            else { if (last) last.pts.push(p); runs.push({ c, pts: [p] }); }
          });
          return (
            <g key={si} fill="none" strokeLinejoin="round" strokeLinecap="round">
              {runs.map((r, i) => <polyline key={i} points={r.pts.map((p) => `${p[0]},${p[1]}`).join(' ')} stroke={r.c} strokeWidth={sw * (s.width ?? 2.2)} />)}
            </g>
          );
        })}
      </g>
    </svg>
  );
}

/** A matrix of small integers as a grid, darker for larger entries. */
export function MatrixGrid(props: { rows: readonly string[]; cols: readonly string[]; values: readonly (readonly bigint[])[]; testid?: string }): JSX.Element {
  const max = props.values.reduce((m, r) => r.reduce((a, x) => (x > a ? x : a), m), 1n);
  return (
    <table className="ce-matrix" data-testid={props.testid}>
      <thead>
        <tr><th />{props.cols.map((c) => <th key={c} scope="col"><span className="ce-swatch" style={{ background: tileColor(c) }} />{c.slice(0, 2)}</th>)}</tr>
      </thead>
      <tbody>
        {props.values.map((r, i) => (
          <tr key={i}>
            <th scope="row"><span className="ce-swatch" style={{ background: tileColor(props.rows[i]) }} />{props.rows[i]}</th>
            {r.map((x, j) => (
              <td key={j} style={{ background: x ? `color-mix(in srgb, var(--accent) ${Math.round((90 * Number(x)) / Number(max)) + 10}%, transparent)` : undefined }}>{x ? String(x) : ''}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A sequence as a strip of blocks, one colour per value. */
export function Strip(props: { items: readonly string[]; color: (s: string) => string; label: string; testid?: string; titles?: readonly string[] }): JSX.Element {
  return (
    <div className="ce-strip" role="img" aria-label={props.label} data-testid={props.testid} data-count={props.items.length}>
      {props.items.map((s, i) => <span key={i} style={{ background: props.color(s) }} title={props.titles?.[i] ?? s} />)}
    </div>
  );
}

/** Counts, largest first, as bars on a log scale. */
export function CountBars(props: { counts: readonly number[]; testid?: string }): JSX.Element {
  const max = Math.max(1, ...props.counts);
  const w = Math.max(2, Math.min(14, 600 / Math.max(1, props.counts.length)));
  return (
    <svg className="ce-bars" viewBox={`0 0 ${props.counts.length * w} 60`} preserveAspectRatio="none" data-testid={props.testid} role="img" aria-label={`${props.counts.length} symbols`}>
      {props.counts.map((c, i) => {
        const h = (60 * Math.log1p(c)) / Math.log1p(max);
        return <rect key={i} x={i * w} y={60 - h} width={w * 0.85} height={h} fill="var(--accent)" />;
      })}
    </svg>
  );
}
