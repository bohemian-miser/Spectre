/**
 * Draws one supertile's morph as a strip of SVG panels: the morph as the
 * page draws it on the top row, the isotopy (`isotopy/isotopy.ts`) below,
 * at the same times. A ring marks every place two lines cross or a line
 * crosses itself.
 *
 *   vite-node src/pages/metaExplorer/debug/isotopyFrames.ts -- <out.svg> <rule> <combination> <level> <type> [t,t,…]
 */
import { writeFileSync } from 'node:fs';
import type { HexType } from '../../../core';
import { Borders } from '../borders';
import type { MorphCluster } from '../cluster';
import { hitsAmong, mixed, type Polyline } from '../isotopy/crossings';
import { FIRST_PART, buildIsotopy, loopsAt, strandsAt } from '../isotopy/isotopy';
import { SAMPLES } from '../isotopy/measure';
import { ownCluster } from '../isotopy/own';

const [out, rule, combo, level, type, times = '0,0.25,0.5,0.6,0.7,0.8,0.9,1'] = process.argv.slice(2).filter((a) => a !== '--');
const ts = times.split(',').map(Number);
const c: MorphCluster = ownCluster(new Borders([...rule].map(Number), combo), Number(level), type as HexType, SAMPLES);
const iso = buildIsotopy(c);

const SIZE = 230, PAD = 12, LABEL = 22;
let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
for (const p of [c.from, c.to]) for (let i = 0; i < p.length; i += 2) {
  minX = Math.min(minX, p[i]); maxX = Math.max(maxX, p[i]); minY = Math.min(minY, p[i + 1]); maxY = Math.max(maxY, p[i + 1]);
}
const scale = (SIZE - 2 * PAD) / Math.max(maxX - minX, maxY - minY);
const X = (x: number): string => (PAD + (x - minX) * scale).toFixed(2), Y = (y: number): string => (SIZE - PAD - (y - minY) * scale).toFixed(2);
const path = (xy: ArrayLike<number>): string => {
  let d = '';
  for (let i = 0; i < xy.length; i += 2) d += `${i ? 'L' : 'M'}${X(xy[i])} ${Y(xy[i + 1])}`;
  return d;
};

function panel(col: number, row: number, mesh: Float64Array, fade: number, strands: Float64Array[], loops: Float64Array[]): string {
  const lines: Polyline[] = [...strands.map((xy, id) => ({ xy, id })), ...(fade > 0 ? loops.map((xy, i) => ({ xy, id: strands.length + i })) : [])];
  const hits = [...hitsAmong(lines), ...hitsAmong(lines, true)];
  let s = `<g transform="translate(${col * SIZE} ${LABEL + row * (SIZE + LABEL)})">`;
  for (let i = 0; i < c.inner.length; i += 2) {
    const a = c.inner[i], b = c.inner[i + 1];
    s += `<path d="M${X(mesh[2 * a])} ${Y(mesh[2 * a + 1])}L${X(mesh[2 * b])} ${Y(mesh[2 * b + 1])}" stroke="#999" stroke-opacity="${(0.6 * fade).toFixed(2)}" fill="none"/>`;
  }
  for (const side of c.sides) s += `<path d="${path(side.flatMap((v) => [mesh[2 * v], mesh[2 * v + 1]]))}" stroke="#999" fill="none"/>`;
  if (fade > 0) for (const l of loops) s += `<path d="${path(l)}" stroke="#222" stroke-opacity="${fade.toFixed(2)}" fill="none"/>`;
  for (const l of strands) s += `<path d="${path(l)}" stroke="#222" stroke-width="1.3" fill="none"/>`;
  for (const h of hits) s += `<circle cx="${X(h.x)}" cy="${Y(h.y)}" r="5" stroke="#d11" stroke-width="1.5" fill="none"/>`;
  s += `<text x="${PAD}" y="${SIZE - 2}" font-size="11" fill="${hits.length ? '#d11' : '#666'}">${hits.length} crossing${hits.length === 1 ? '' : 's'}</text>`;
  return `${s}</g>`;
}

let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${ts.length * SIZE} ${2 * (SIZE + LABEL)}" font-family="sans-serif"><rect width="100%" height="100%" fill="#fff"/>`;
ts.forEach((t, col) => {
  svg += `<text x="${col * SIZE + PAD}" y="15" font-size="12" fill="#222">t = ${t}${col === 0 ? ', as drawn now' : ''}</text>`;
  svg += `<text x="${col * SIZE + PAD}" y="${SIZE + LABEL + 15}" font-size="12" fill="#222">t = ${t}${col === 0 ? ', isotopy' : ''}</text>`;
  svg += panel(col, 0, mixed(c.from, c.to, t), 1 - t, c.strands.map((l) => mixed(l.from, l.to, t)), c.loops.map((l) => mixed(l.from, l.to, t)));
  const l = loopsAt(iso, t);
  svg += panel(col, 1, mixed(c.from, c.to, Math.min(1, t / FIRST_PART)), l.opacity, strandsAt(iso, t), l.lines);
});
writeFileSync(out, `${svg}</svg>\n`);
console.log(`${out}: ${iso.stats.pieces} pieces`);
