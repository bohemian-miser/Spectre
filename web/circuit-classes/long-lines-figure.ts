/**
 * Draws the metatiles of one combination at several levels as an SVG: one
 * row per type, one column per level, every line that joins two edges, and
 * the widest U-turns. The lines `recurrence` finds again from two levels
 * down are drawn in the accent colour.
 *
 *   NODE_OPTIONS=--max-old-space-size=2500 node_modules/.bin/vite-node circuit-classes/long-lines-figure.ts -- 01234568 400420040 5,6,7,8 out.svg
 */
import { writeFileSync } from 'node:fs';
import { HEX_TYPES } from '../src/core';
import { linesOf, placeOf, recurrence } from '../src/pages/substructure/longLines';
import { levelsOf, matchedAgain } from '../src/pages/substructure/report';

const [rule, combo, levelList, out] = process.argv.slice(2).filter((a) => a !== '--');
const levels = levelList.split(',').map(Number);
const st = levelsOf([...rule].map(Number), combo, Math.max(...levels));

const R = 78, CELL_W = 190, CELL_H = 190, LEFT = 70, TOP = 46;
const corner = (j: number): [number, number] => [R * Math.cos((j * Math.PI) / 3), -R * Math.sin((j * Math.PI) / 3)];
const along = (j: number, u: number): [number, number] => {
  const [x0, y0] = corner(j), [x1, y1] = corner(j + 1);
  return [x0 + (x1 - x0) * u, y0 + (y1 - y0) * u];
};
const f = (v: number): string => v.toFixed(1);

const parts: string[] = [];
const W = LEFT + CELL_W * levels.length, H = TOP + CELL_H * HEX_TYPES.length + 24;
parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="sans-serif" font-size="12">`);
parts.push(`<rect width="${W}" height="${H}" fill="#ffffff"/>`);
levels.forEach((n, c) => parts.push(`<text x="${LEFT + CELL_W * (c + 0.5)}" y="24" text-anchor="middle" fill="#222">level ${n}</text>`));
HEX_TYPES.forEach((T, r) => {
  const cy = TOP + CELL_H * (r + 0.5) - 8;
  parts.push(`<text x="10" y="${cy}" fill="#222">${T}</text>`);
  levels.forEach((n, c) => {
    const cx = LEFT + CELL_W * (c + 0.5), b = st[n][T];
    const again = matchedAgain(st, n, T);
    const g: string[] = [`<g transform="translate(${f(cx)},${f(cy)})">`];
    g.push(`<polygon points="${[0, 1, 2, 3, 4, 5].map((j) => corner(j).map(f).join(',')).join(' ')}" fill="none" stroke="#bbb"/>`);
    const all = linesOf(b);
    const seg = (l: typeof all[number], stroke: string, width: number): string => {
      const [x0, y0] = along(l.a, placeOf(b, l.p)), [x1, y1] = along(l.b, placeOf(b, l.q));
      return `<line x1="${f(x0)}" y1="${f(y0)}" x2="${f(x1)}" y2="${f(y1)}" stroke="${stroke}" stroke-width="${width}"/>`;
    };
    const turns = all.filter((l) => l.a === l.b).sort((x, y) => y.span - x.span).slice(0, 40);
    for (const l of turns) g.push(seg(l, '#d5d5d5', 0.6));
    const through = all.filter((l) => l.a !== l.b);
    for (const l of through) if (!again.has(l.p)) g.push(seg(l, '#555', 0.9));
    for (const l of through) if (again.has(l.p)) g.push(seg(l, '#d2452d', 1.8));
    g.push('</g>');
    parts.push(g.join(''));
    const rec = n >= 2 ? recurrence(st[n - 2][T], st[n][T]) : null;
    parts.push(`<text x="${f(cx)}" y="${f(cy + R + 14)}" text-anchor="middle" fill="#555" font-size="10">${rec ? `${rec.k} of ${rec.before} found again; ${through.length} through` : ''}</text>`);
  });
});
parts.push(`<text x="10" y="${H - 8}" fill="#555" font-size="10">${rule} · ${combo}. Red: through lines of level n − 2 found again, widest first. Dark: other through lines. Pale: the 40 widest U-turns.</text>`);
parts.push('</svg>');
writeFileSync(out, parts.join('\n'));
console.log(`${out}: ${levels.length} levels, ${HEX_TYPES.length} types`);
