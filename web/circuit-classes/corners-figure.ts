/**
 * Draws each type's depoked metatile (left) next to the metatile after corner
 * removal (right), at one level of a combination. Left: red lines are corner
 * arcs that close into circles, orange lines are corner arcs a neighbour's join
 * takes in, grey lines are removed by depoking; the other lines have the colour
 * of the line they become on the right.
 *
 *   NODE_OPTIONS=--max-old-space-size=2500 node_modules/.bin/vite-node circuit-classes/corners-figure.ts -- 023468 110000001 6 cornerLoops out.svg
 */
import { writeFileSync } from 'node:fs';
import { HEX_TYPES, type HexType } from '../src/core';
import { reduceAll, depokedState } from '../src/lib/hierarchy/depoke';
import { isCornerStep } from '../src/lib/hierarchy/corners';
import { lineShape, sidesApart } from '../src/pages/metaExplorer/curves';
import type { Border } from '../src/pages/period/period';

const [rule, combo, levelArg, modeArg, out] = process.argv.slice(2).filter((a) => a !== '--');
const R = [...rule].map(Number), level = Number(levelArg), mode = modeArg as 'circles' | 'cornerLoops';
const before = depokedState(R, combo, level);
const { steps, state: after } = reduceAll(before, { corners: mode });

const S = 170, GAP = 50, CELL_W = 4 * S + GAP + 50, CELL_H = 2 * S + 90, COLS = 3, TOP = 90;
const HUES = ['#1f6fd0', '#1a936f', '#8e5bd0', '#0f8fa8', '#6b7a1e', '#c0569a', '#55606e'];
const CIRCLE = '#d2452d', TAKEN = '#b97f00', DEPOKED = '#8a8a8a';

const corner = (j: number): [number, number] => [S * Math.cos((j * Math.PI) / 3), -S * Math.sin((j * Math.PI) / 3)];
const f = (v: number): string => v.toFixed(2);

/** Where the crossings of a border are, and the inward normal of each edge. */
function frame(b: Border): { at: (p: number) => [number, number]; edgeOf: Int32Array; normal: [number, number][] } {
  const o = [0];
  for (const m of b.perEdge) o.push(o[o.length - 1] + m);
  const edgeOf = new Int32Array(b.mate.length);
  for (let j = 0; j < 6; j++) for (let p = o[j]; p < o[j + 1]; p++) edgeOf[p] = j;
  const normal = [0, 1, 2, 3, 4, 5].map((j): [number, number] => {
    const [x0, y0] = corner(j), [x1, y1] = corner(j + 1), x = -(x0 + x1) / 2, y = -(y0 + y1) / 2, len = Math.hypot(x, y);
    return [x / len, y / len];
  });
  const at = (p: number): [number, number] => {
    const j = edgeOf[p], u = (p - o[j] + 1) / (b.perEdge[j] + 1), [x0, y0] = corner(j), [x1, y1] = corner(j + 1);
    return [x0 + (x1 - x0) * u, y0 + (y1 - y0) * u];
  };
  return { at, edgeOf, normal };
}

/** The curve between crossings p and q of a border, inside the hexagon. */
function curve(fr: ReturnType<typeof frame>, p: number, q: number): string {
  const [px, py] = fr.at(p), [qx, qy] = fr.at(q), na = fr.normal[fr.edgeOf[p]], nb = fr.normal[fr.edgeOf[q]];
  const l = lineShape(px, py, qx, qy, na[0], na[1], nb[0], nb[1], sidesApart(fr.edgeOf[p], fr.edgeOf[q]));
  return `M${f(px)} ${f(py)}C${f(l.c[0])} ${f(l.c[1])} ${f(l.c[2])} ${f(l.c[3])} ${f(qx)} ${f(qy)}`;
}

const hexagon = `<polygon points="${[0, 1, 2, 3, 4, 5].map((j) => corner(j).map(f).join(',')).join(' ')}" fill="none" stroke="#b5b5b5" stroke-width="1"/>`;
const stroke = (d: string[], colour: string, width: number): string => (d.length ? `<path d="${d.join('')}" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linecap="round"/>` : '');

const rows = Math.ceil(HEX_TYPES.length / COLS);
const W = CELL_W * COLS, H = TOP + CELL_H * rows + 20;
const parts: string[] = [];
parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="sans-serif" font-size="22">`);
parts.push(`<rect width="${W}" height="${H}" fill="#ffffff"/>`);
parts.push(`<text x="24" y="38" fill="#222" font-size="26">${rule} · ${combo}, level ${level}: depoked, and with corner ${mode} removed</text>`);
[[CIRCLE, 'corner arc closing a circle'], [TAKEN, 'corner arc taken in by a join'], [DEPOKED, 'removed by depoking']].forEach(([c, label], i) => {
  const x = 24 + i * 330;
  parts.push(`<line x1="${x}" y1="64" x2="${x + 30}" y2="64" stroke="${c}" stroke-width="3" stroke-linecap="round"/><text x="${x + 38}" y="70" fill="#555" font-size="18">${label}</text>`);
});
let totalBefore = 0, totalAfter = 0;
HEX_TYPES.forEach((T: HexType, k) => {
  const x0 = CELL_W * (k % COLS) + S + 20, y0 = TOP + CELL_H * Math.floor(k / COLS) + S + 30;
  const b = before[T], d = after[T], n = b.mate.length;
  // cur[p]: the position of left line p's crossing in the current state, or −1 / −2 once removed; tag: why it was removed
  const cur = Int32Array.from({ length: n }, (_, p) => p);
  const at0 = Int32Array.from({ length: n }, (_, p) => p);
  let at = at0;
  const tag = new Map<number, string>();
  for (const s of steps) {
    const it = s.types[T];
    if (isCornerStep(s)) {
      for (const c of (it as typeof it & { corners: any[] }).corners) {
        if (c.kind !== 'arc') continue;
        const p = at[c.lines[0]];
        tag.set(p, c.cases.every((x: any) => x.circle) ? CIRCLE : TAKEN);
      }
    } else {
      for (let p = 0; p < at.length; p++) if (it.into[p] < 0) tag.set(at[p], DEPOKED);
    }
    for (let p = 0; p < n; p++) if (cur[p] >= 0) cur[p] = it.into[cur[p]];
    at = it.from.map((q) => at[q]);
  }
  const colourOfRight = new Map<number, string>();
  let hue = 0;
  for (let q = 0; q < d.mate.length; q++) if (d.mate[q] > q) colourOfRight.set(q, HUES[hue++ % HUES.length]);
  const fl = frame(b), fr = frame(d);
  const byColour = new Map<string, string[]>();
  for (let p = 0; p < n; p++) {
    if (b.mate[p] < p) continue;
    let colour = tag.get(p) ?? tag.get(b.mate[p]);
    if (!colour) {
      const c = cur[p] >= 0 ? cur[p] : cur[b.mate[p]];
      colour = c >= 0 ? colourOfRight.get(Math.min(c, d.mate[c])) : DEPOKED;
    }
    if (!colour) colour = DEPOKED;
    (byColour.get(colour) ?? byColour.set(colour, []).get(colour)!).push(curve(fl, p, b.mate[p]));
  }
  const w = Math.max(0.4, Math.min(1.4, 300 / n));
  const g: string[] = [`<g transform="translate(${x0},${y0})">`, hexagon];
  for (const [colour, ds] of byColour) if (colour !== CIRCLE) g.push(stroke(ds, colour, colour === TAKEN || colour === DEPOKED ? w : Math.max(w, 0.6)));
  g.push(stroke(byColour.get(CIRCLE) ?? [], CIRCLE, Math.max(w * 1.8, 1.2)), '</g>');
  g.push(`<g transform="translate(${x0 + 2 * S + GAP},${y0})">`, hexagon);
  for (const [q, colour] of colourOfRight) g.push(stroke([curve(fr, q, d.mate[q])], colour, 2.4));
  g.push('</g>');
  parts.push(g.join(''));
  parts.push(`<text x="${x0 - S}" y="${y0 - S - 8}" fill="#222">${T}  <tspan fill="#555" font-size="18">${n} → ${d.mate.length} crossings</tspan></text>`);
  totalBefore += n;
  totalAfter += d.mate.length;
});
parts.push('</svg>');
writeFileSync(out, parts.join('\n'));
console.log(`${out}: level ${level} ${mode}, crossings ${totalBefore} -> ${totalAfter}`);
