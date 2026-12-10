/**
 * The diffraction intensity drawn the way diffraction pictures of
 * quasicrystals are: a disc at each local maximum of the grid above
 * `FLOOR`, its area in proportion to I/N, so a peak twice as bright has
 * twice the ink. k = 0, where I/N = N, is left out; the largest disc is the
 * brightest point off it.
 */
import { useEffect, useRef, useState } from 'react';
import type { Diffraction } from './compute';

/** I/N at or below this is not drawn: the level of the scatter between peaks. */
const FLOOR = 10;
const PX = 600;

export function Heatmap(props: { data: Diffraction; dark: boolean }): JSX.Element {
  const { data, dark } = props;
  const ref = useRef<HTMLCanvasElement>(null);
  const [hover, setHover] = useState<{ kx: number; ky: number; v: number; x: number; y: number } | null>(null);
  const { n, kMax, values } = data;
  const dk = (2 * kMax) / (n - 1);
  const centre = ((n - 1) / 2) * n + (n - 1) / 2;
  const peaks: { r: number; c: number; v: number }[] = [];
  for (let r = 1; r < n - 1; r++) for (let c = 1; c < n - 1; c++) {
    const i = r * n + c, v = values[i];
    if (i === centre || v <= FLOOR) continue;
    let top = true;
    for (let a = -1; a <= 1 && top; a++) for (let b = -1; b <= 1; b++) if ((a || b) && values[i + a * n + b] > v) { top = false; break; }
    if (top) peaks.push({ r, c, v });
  }
  const peak = peaks.reduce((m, p) => Math.max(m, p.v), FLOOR + 1);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    cv.width = PX; cv.height = PX;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const css = getComputedStyle(cv);
    ctx.fillStyle = css.getPropertyValue('--canvas-bg').trim() || (dark ? '#161616' : '#ffffff');
    ctx.fillRect(0, 0, PX, PX);
    ctx.fillStyle = dark ? '#6aabf1' : '#1757ac';
    const cell = PX / (n - 1), rMax = 3 * cell;
    for (const p of peaks) {
      ctx.beginPath();
      ctx.arc(p.c * cell, PX - p.r * cell, Math.max(0.6, rMax * Math.sqrt(p.v / peak)), 0, 2 * Math.PI);
      ctx.fill();
    }
  }, [n, values, dark, peaks, peak]);
  return (
    <div className="sp-heat">
      <canvas
        ref={ref}
        className="sp-heat-canvas"
        aria-label={`Diffraction intensity of ${data.points} Spectres, k from −${kMax} to ${kMax} on each axis`}
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          const c = Math.round(((e.clientX - box.left) / box.width) * (n - 1));
          const r = n - 1 - Math.round(((e.clientY - box.top) / box.height) * (n - 1));
          if (c < 0 || r < 0 || c >= n || r >= n) return setHover(null);
          setHover({ kx: -kMax + c * dk, ky: -kMax + r * dk, v: values[r * n + c], x: e.clientX - box.left, y: e.clientY - box.top });
        }}
        onPointerLeave={() => setHover(null)}
      />
      {hover && (
        <div className="sp-tip" style={{ left: hover.x + 12, top: hover.y + 12 }}>
          k = ({hover.kx.toFixed(3)}, {hover.ky.toFixed(3)})<br />I/N = {hover.v.toFixed(2)}
        </div>
      )}
      <p className="bu-muted sp-heat-key">
        {peaks.length} grid maxima above I/N = {FLOOR}, as a disc each with area in proportion to I/N; the largest is {Math.round(peak).toLocaleString('en-US')}. The table climbs each peak to its top between grid points.
      </p>
    </div>
  );
}
