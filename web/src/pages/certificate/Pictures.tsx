/**
 * The Certificate page's pictures: tiles and strands in SVG, a matrix grid,
 * strips of coloured blocks, and bars of counts.
 */
import { PALETTE_BRIGHT, rgbToCss, type Affine, type HexType } from '../../core';
import { strandPathD, tileCentre, tilePoints } from '../../lib/hexBoard';

export interface Tile { readonly t: string; readonly x: readonly number[]; readonly piece?: string }
/** A tile pass of a strand: the tile and the edges it enters and leaves by. */
export interface Pass extends Tile { readonly a: number; readonly b: number }

/** One colour per index, spread round the wheel, readable on light and dark. */
export const hue = (i: number, n: number): string => `hsl(${Math.round((360 * i) / Math.max(1, n) + 20) % 360} 70% 52%)`;
export const tileColor = (t: string): string => rgbToCss(PALETTE_BRIGHT[t] ?? [128, 128, 128]);

const RULE = [0, 2, 3, 4, 6, 8];
const asAffine = (x: readonly number[]): Affine => [x[0], x[1], x[2], x[3], x[4], x[5]];

function boxOf(points: Iterable<{ x: number; y: number }>, pad: number): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const { x, y } of points) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  const w = x1 - x0, h = y1 - y0, m = Math.max(w, h) * pad + 1;
  return [x0 - m, y0 - m, w + 2 * m, h + 2 * m];
}

/**
 * Tiles filled by the piece they lie in (or by type), and strands drawn as
 * the rest of the site draws them (`strandPathD`: curved chords between edge
 * midpoints), each run of one colour as its own path.
 */
export function TilePicture(props: {
  tiles: readonly Tile[];
  strands: readonly { readonly passes: readonly Pass[]; readonly colors: readonly string[]; readonly width?: number }[];
  fill: (t: Tile) => string;
  label: string;
  testid?: string;
  height?: number;
  /** Fit the view to the strands (with a margin) rather than to everything. */
  fitStrands?: boolean;
}): JSX.Element {
  const pts: { x: number; y: number }[] = [];
  if (!props.fitStrands) for (const t of props.tiles) pts.push(tileCentre(asAffine(t.x)));
  for (const s of props.strands) for (const p of s.passes) pts.push(tileCentre(asAffine(p.x)));
  const [x, y, w, h] = boxOf(pts, props.fitStrands ? 0.12 : 0.03);
  const sw = Math.max(w, h) / 320;
  const runs = props.strands.flatMap((s) => {
    const out: { c: string; d: string; width: number }[] = [];
    let i = 0;
    while (i < s.passes.length) {
      let j = i;
      while (j < s.passes.length && s.colors[j] === s.colors[i]) j++;
      const d = strandPathD(s.passes.slice(i, j).map((p) => ({ type: p.t as HexType, entry: p.a, exit: p.b, xform: asAffine(p.x) })), RULE);
      out.push({ c: s.colors[i], d, width: s.width ?? 2.2 });
      i = j;
    }
    return out;
  });
  return (
    <svg className="ce-pic" viewBox={`${x} ${y} ${w} ${h}`} role="img" aria-label={props.label} data-testid={props.testid} style={{ height: props.height ?? 320 }} data-tiles={props.tiles.length} data-passes={props.strands.reduce((a, s) => a + s.passes.length, 0)}>
      <g transform={`translate(0 ${2 * y + h}) scale(1 -1)`}>
        {props.tiles.map((t, i) => (
          <polygon key={i} points={tilePoints(asAffine(t.x))} fill={props.fill(t)} stroke="var(--bg)" strokeWidth={sw * 0.4} />
        ))}
        <g fill="none" strokeLinejoin="round" strokeLinecap="round">
          {runs.map((r, i) => <path key={i} d={r.d} stroke={r.c} strokeWidth={sw * r.width} />)}
        </g>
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
