/**
 * Draws morph frames as SVG files, for checking by eye.
 *
 *   vite-node src/pages/metaExplorer/debug/frames.ts <out dir> <rule> <combination> <first level> <last level> [frames per level] [seed | line]
 *
 * The camera starts on the chain's supertile at the first level and zooms
 * out about the centre of the view; each frame is `frameAt` for that camera.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { seededChain } from '../address';
import { Borders } from '../borders';
import { lineChain } from '../line';
import { anchored, frameAt, resolve, zoomAnchored } from '../scene';
import { strandId, type StrandId } from '../strandId';
import { MetaTiling } from '../tiling';

const [out, rule, combo, first, last, per = '4', seed = '7'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const chain = seed === 'line' ? lineChain() : seededChain('Delta', Number(seed));
const borders = new Borders([...rule].map(Number), combo);
const tiling = new MetaTiling(chain, borders);
const W = 900, UNIT = 150;
const CLIMB = seed === 'line' ? 6 : 2;

const hue = (id: StrandId): string => {
  if (!id.closed) return '#111';
  let h = id.level * 97 + id.circuit * 57;
  for (const ch of id.type) h = (h * 31 + ch.charCodeAt(0)) % 3600;
  return `hsl(${h % 360} 75% 45%)`;
};
const path = (xy: ArrayLike<number>, close = false): string => {
  let d = '';
  for (let i = 0; i < xy.length; i += 2) d += `${i ? 'L' : 'M'}${xy[i].toFixed(3)} ${xy[i + 1].toFixed(3)}`;
  return close ? `${d}Z` : d;
};

let n = 0;
let cam = anchored(tiling, { level: Number(first), x: 0, y: 0 }, UNIT);
for (let L = Number(first); L < Number(last); L++) {
  for (let f = 0; f < Number(per) + (L === Number(last) - 1 ? 1 : 0); f++) {
    const level = L + f / Number(per);
    cam = zoomAnchored(tiling, cam, level);
    const fr = frameAt(tiling, resolve(tiling, cam, UNIT), W, W, UNIT);
    tiling.keep(L - 1, L + 1);
    // drawn in pixels, y up
    const k = fr.scale;
    const parts: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${W}" viewBox="${-W / 2} ${-W / 2} ${W} ${W}"><rect x="${-W / 2}" y="${-W / 2}" width="${W}" height="${W}" fill="#fff"/><text x="${-W / 2 + 10}" y="${-W / 2 + 22}" font-size="15" font-family="monospace">level ${level.toFixed(2)}  rule ${rule}  ${combo}</text><g transform="scale(${k} ${-k})" fill="none" stroke-linejoin="round" stroke-linecap="round">`];
    const sw = 1 / k;
    for (const e of fr.inner) parts.push(`<path d="${path(e.xy)}" stroke="#999" stroke-width="${sw}" opacity="${e.opacity}"/>`);
    for (const e of fr.outline) parts.push(`<path d="${path(e.xy)}" stroke="#444" stroke-width="${sw * 1.6}"/>`);
    for (const l of fr.lines) {
      const id = l.ends ? strandId(chain, borders, fr.level + 1, l.node, l.ends.p, CLIMB) : ({ closed: true, level: fr.level + 1, type: l.node.type, circuit: l.circuit, in: '' } as StrandId);
      parts.push(`<path d="${path(l.xy)}" stroke="${hue(id)}" stroke-width="${sw * 2.2}" opacity="${l.opacity}"/>`);
    }
    parts.push('</g></svg>');
    const name = `${out}/${rule}-${combo}-${String(n++).padStart(3, '0')}-level-${level.toFixed(2)}.svg`;
    writeFileSync(name, parts.join(''));
    console.log(name);
  }
}
