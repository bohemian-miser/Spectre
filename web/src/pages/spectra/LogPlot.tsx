/**
 * The circular average of a circuit's diffraction against |k|, log on both
 * axes, with the least-squares line over the fitted range and a line of
 * slope −D through the same middle point.
 */
import { useState } from 'react';
import type { CircuitScattering } from './compute';

const W = 560, H = 300, PAD = { l: 52, r: 16, t: 12, b: 40 };

export function LogPlot(props: { data: CircuitScattering; predicted: number }): JSX.Element {
  const { data, predicted } = props;
  const [hover, setHover] = useState<number | null>(null);
  const pts = data.profile.filter((p) => p.intensity > 0);
  const lx = pts.map((p) => Math.log10(p.k)), ly = pts.map((p) => Math.log10(p.intensity));
  const x0 = Math.min(...lx), x1 = Math.max(...lx), y0 = Math.floor(Math.min(...ly)), y1 = Math.ceil(Math.max(...ly));
  const X = (v: number) => PAD.l + ((v - x0) / (x1 - x0)) * (W - PAD.l - PAD.r);
  const Y = (v: number) => H - PAD.b - ((v - y0) / (y1 - y0)) * (H - PAD.t - PAD.b);
  const fit = pts.filter((p) => p.k >= data.kLo && p.k <= data.kHi);
  const mx = fit.reduce((a, p) => a + Math.log10(p.k), 0) / Math.max(1, fit.length);
  const my = fit.reduce((a, p) => a + Math.log10(p.intensity), 0) / Math.max(1, fit.length);
  const a = Math.log10(data.kLo), b = Math.log10(data.kHi);
  const line = (s: number) => `M${X(a)},${Y(my + s * (a - mx))}L${X(b)},${Y(my + s * (b - mx))}`;
  const xticks: number[] = [];
  for (let e = Math.ceil(x0); e <= Math.floor(x1); e++) xticks.push(e);
  const yticks: number[] = [];
  for (let e = y0; e <= y1; e++) yticks.push(e);
  return (
    <figure className="sp-plot">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Circular average of the diffraction of the largest circuit at level ${data.level}, log–log, fitted slope ${data.slope.toFixed(2)}`}>
        {yticks.map((e) => <line key={`gy${e}`} className="sp-grid" x1={PAD.l} x2={W - PAD.r} y1={Y(e)} y2={Y(e)} />)}
        {xticks.map((e) => <line key={`gx${e}`} className="sp-grid" x1={X(e)} x2={X(e)} y1={PAD.t} y2={H - PAD.b} />)}
        {yticks.map((e) => <text key={`ty${e}`} className="sp-axis" x={PAD.l - 6} y={Y(e) + 4} textAnchor="end">10{e < 0 ? '⁻' : ''}{String(Math.abs(e)).replace(/\d/g, (c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(c)])}</text>)}
        {xticks.map((e) => <text key={`tx${e}`} className="sp-axis" x={X(e)} y={H - PAD.b + 16} textAnchor="middle">10{e < 0 ? '⁻' : ''}{String(Math.abs(e)).replace(/\d/g, (c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(c)])}</text>)}
        <text className="sp-axis" x={(PAD.l + W - PAD.r) / 2} y={H - 6} textAnchor="middle">|k|, cycles per unit length</text>
        <rect className="sp-band" x={X(a)} y={PAD.t} width={X(b) - X(a)} height={H - PAD.t - PAD.b} />
        <path className="sp-series" d={pts.map((_, i) => `${i ? 'L' : 'M'}${X(lx[i])},${Y(ly[i])}`).join('')} />
        <path className="sp-fit" d={line(data.slope)} />
        <path className="sp-pred" d={line(-predicted)} />
        {pts.map((p, i) => (
          <circle key={i} cx={X(lx[i])} cy={Y(ly[i])} r={hover === i ? 5 : 2.5} className="sp-dot" onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
            <title>|k| = {p.k.toPrecision(3)}, average I/N = {p.intensity.toPrecision(3)}</title>
          </circle>
        ))}
        <text className="sp-label" x={X(b) + 4} y={Y(my + data.slope * (b - mx)) - 4}>fit {data.slope.toFixed(2)}</text>
        <text className="sp-label" x={X(b) + 4} y={Y(my - predicted * (b - mx)) + 12}>−D = {(-predicted).toFixed(2)}</text>
      </svg>
      <figcaption className="bu-muted">
        Average I/N over 96 directions at each |k|, for the {data.points} crossings of the largest circuit at level {data.level}. Shaded: the fitted range, 1/R to 1/10. Solid: the least-squares line. Dashed: slope −D from the spectrum.
      </figcaption>
    </figure>
  );
}
