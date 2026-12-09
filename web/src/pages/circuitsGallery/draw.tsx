/** The gallery's two pictures of a circuit: drawn in the tiling (`Shape`), and its reduced-metatile form (`FormPiece`s). */
import { useMemo } from 'react';
import { drawMetatile } from '../../lib/hierarchy/metatileDrawing';
import type { FormPiece, Metatile, Shape } from './gallery';

export function CircuitDrawing(props: { shape: Shape | undefined; size: number; missing?: string }): JSX.Element {
  const { shape, size } = props;
  const pts = useMemo(() => {
    if (!shape) return '';
    const out: string[] = [];
    for (let i = 0; i < shape.pts.length; i += 2) out.push(`${shape.pts[i]},${shape.pts[i + 1]}`);
    return out.join(' ');
  }, [shape]);
  if (!shape) return <div className="cg-wait" style={{ width: size, height: size }} data-testid="cg-wait">{props.missing ?? ''}</div>;
  const w = shape.w * 4095, h = shape.h * 4095, pad = 0.06 * 4095;
  const s = Math.max(w, h) + 2 * pad;
  return (
    <svg className="cg-circuit" width={size} height={size} viewBox={`${(w - s) / 2} ${(h - s) / 2} ${s} ${s}`} role="img" aria-label="circuit" data-testid="cg-circuit" data-points={shape.pts.length / 2}>
      <polygon points={pts} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

const POINTS = 14;

/** A form: each metatile turned and moved into place, the circuit's lines lit and the rest faint, framed on the lit lines. */
export function FormDrawing(props: { form: readonly FormPiece[]; metatiles: readonly Metatile[]; size: number; frame?: 'lit' | 'all' }): JSX.Element {
  const { form, metatiles, size } = props;
  const drawn = useMemo(() => {
    const pieces = form.map(([m, r, cx, cy, hi]) => {
      const t = metatiles[m], d = drawMetatile(t.e, t.l, POINTS);
      const a = (r * Math.PI) / 3, c = Math.cos(a), s = Math.sin(a);
      const at = (x: number, y: number): [number, number] => [c * x - s * y + cx, -(s * x + c * y + cy)];
      const hex = Array.from({ length: 6 }, (_, j) => at(d.corners[2 * j], d.corners[2 * j + 1]).map((v) => v.toFixed(3)).join(',')).join(' ');
      const lit = new Set(hi);
      const lines: { d: string; lit: boolean; pts: [number, number][] }[] = [];
      for (let l = 0; l < t.l.length / 4; l++) {
        const pts: [number, number][] = [];
        for (let k = 0; k < POINTS; k++) pts.push(at(d.paths[2 * (l * POINTS + k)], d.paths[2 * (l * POINTS + k) + 1]));
        lines.push({ d: `M${pts.map((p) => `${p[0].toFixed(3)},${p[1].toFixed(3)}`).join('L')}`, lit: lit.has(l), pts });
      }
      return { hex, lines };
    });
    // frame: the lit lines (or every metatile), padded
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const take = (p: [number, number]): void => { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); };
    for (const p of pieces) for (const l of p.lines) if (props.frame === 'all' || l.lit) l.pts.forEach(take);
    if (props.frame === 'all' || x0 === Infinity) for (const p of pieces) for (const xy of p.hex.split(' ')) take(xy.split(',').map(Number) as [number, number]);
    const span = Math.max(x1 - x0, y1 - y0, 0.5) * (props.frame === 'all' ? 1.08 : 1.8);
    return { pieces, box: [(x0 + x1) / 2 - span / 2, (y0 + y1) / 2 - span / 2, span, span] };
  }, [form, metatiles, props.frame]);
  return (
    <svg className="cg-form" width={size} height={size} viewBox={drawn.box.map((v) => v.toFixed(3)).join(' ')} role="img" aria-label="reduced metatiles" data-testid="cg-form" data-pieces={form.length} data-lit={form.reduce((s, f) => s + f[4].length, 0)}>
      {drawn.pieces.map((p, i) => (
        <g key={i}>
          <polygon className="cg-hex" points={p.hex} vectorEffect="non-scaling-stroke" />
          {p.lines.filter((l) => !l.lit).map((l, k) => <path key={k} className="cg-line" d={l.d} vectorEffect="non-scaling-stroke" />)}
        </g>
      ))}
      {drawn.pieces.map((p, i) => <g key={`lit${i}`}>{p.lines.filter((l) => l.lit).map((l, k) => <path key={k} className="cg-line is-lit" d={l.d} vectorEffect="non-scaling-stroke" />)}</g>)}
    </svg>
  );
}
