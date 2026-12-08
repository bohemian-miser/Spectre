/**
 * Draws one level of a combination's metatiles before and after depoking
 * (src/lib/hierarchy/depoke.ts) as an SVG: for each type the full metatile
 * on the left and the depoked one on the right.
 *
 * Left: a line that ends up in a depoked line has that line's colour; a
 * turn the type gives up to its neighbours is red; the turns the type
 * takes in from its neighbours are drawn outside the hexagon in grey,
 * between the two crossings they join. Under each type, the first crossings
 * of its fullest edge laid out in a row at a larger scale: the type's own
 * lines above the row, the turns it takes in below; a line that leaves the
 * window is cut off at the top.
 *
 *   NODE_OPTIONS=--max-old-space-size=2500 node_modules/.bin/vite-node circuit-classes/depoke-figure.ts -- 258 001010110 4 out.svg
 */
import { writeFileSync } from 'node:fs';
import { HEX_TYPES, type HexType } from '../src/core';
import { depokedLines, depokedState, depokeSteps } from '../src/lib/hierarchy/depoke';
import { lineShape, sidesApart } from '../src/pages/metaExplorer/curves';
import { baseState, step, type Border } from '../src/pages/period/period';

const [rule, combo, levelArg, out] = process.argv.slice(2).filter((a) => a !== '--');
const R = [...rule].map(Number), level = Number(levelArg);
let full = baseState(R, [...combo].map(Number));
for (let n = 0; n < level; n++) full = step(full).state;
const after = depokedState(R, combo, level);

const S = 250, GAP = 70, CELL_W = 4 * S + GAP + 90, STRIP = 260, CELL_H = 2 * S + 130 + STRIP, COLS = 3, TOP = 60;
/** Crossings shown in the strip under each type, and the width of one. */
const WINDOW = 108, DX = 10;
const HUES = ['#1f6fd0', '#1a936f', '#8e5bd0', '#b97f00', '#0f8fa8', '#6b7a1e', '#c0569a', '#55606e'];
const GIVEN = '#d2452d', TAKEN = '#8a8a8a';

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

/** The curve between crossings p and q of a border, inside the hexagon or (`side` −1) outside it. */
function curve(fr: ReturnType<typeof frame>, p: number, q: number, side: 1 | -1): string {
  const [px, py] = fr.at(p), [qx, qy] = fr.at(q), na = fr.normal[fr.edgeOf[p]], nb = fr.normal[fr.edgeOf[q]];
  const l = lineShape(px, py, qx, qy, side * na[0], side * na[1], side * nb[0], side * nb[1], sidesApart(fr.edgeOf[p], fr.edgeOf[q]));
  return `M${f(px)} ${f(py)}C${f(l.c[0])} ${f(l.c[1])} ${f(l.c[2])} ${f(l.c[3])} ${f(qx)} ${f(qy)}`;
}

const hexagon = `<polygon points="${[0, 1, 2, 3, 4, 5].map((j) => corner(j).map(f).join(',')).join(' ')}" fill="none" stroke="#b5b5b5" stroke-width="1"/>`;
const stroke = (d: string[], colour: string, width: number): string => (d.length ? `<path d="${d.join('')}" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linecap="round"/>` : '');

const rows = Math.ceil(HEX_TYPES.length / COLS);
const W = CELL_W * COLS, H = TOP + CELL_H * rows + 50;
const parts: string[] = [];
parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="sans-serif" font-size="22">`);
parts.push(`<rect width="${W}" height="${H}" fill="#ffffff"/>`);
parts.push(`<text x="24" y="38" fill="#222" font-size="26">${rule} · ${combo}, level ${level}: each type's full metatile and its depoked metatile</text>`);
let given = 0, taken = 0;
HEX_TYPES.forEach((T: HexType, k) => {
  const x0 = CELL_W * (k % COLS) + S + 40, y0 = TOP + CELL_H * Math.floor(k / COLS) + S + 50;
  const b = full[T], d = after[T], map = depokedLines(R, combo, level, T);
  const colourOf = new Map<number, string>();
  let hue = 0;
  for (let q = 0; q < d.mate.length; q++) if (d.mate[q] > q) colourOf.set(q, HUES[hue++ % HUES.length]);

  const fr = frame(b);
  const byColour = new Map<string, string[]>();
  let mine = 0;
  for (let p = 0; p < b.mate.length; p++) {
    if (b.mate[p] < p) continue;
    const colour = map.into[p] >= 0 ? colourOf.get(map.into[p])! : GIVEN;
    if (map.into[p] === -1) mine++;
    (byColour.get(colour) ?? byColour.set(colour, []).get(colour)!).push(curve(fr, p, b.mate[p], 1));
  }
  // the joins of every step, in positions of the full metatile
  const outside: string[] = [], joined: [number, number][] = [];
  let at = Int32Array.from({ length: b.mate.length }, (_, p) => p);
  for (const it of depokeSteps(R, combo, level, T)) {
    const before = at, o = [0];
    const perEdge = [0, 0, 0, 0, 0, 0];
    for (const p of before) perEdge[fr.edgeOf[p]]++;
    for (const m of perEdge) o.push(o[o.length - 1] + m);
    for (const r of it.removed) if (r.kind === 'join') {
      const a = before[o[r.edge] + r.i], c = before[o[r.edge] + r.i + 1];
      outside.push(curve(fr, a, c, -1));
      joined.push([a, c]);
    }
    at = it.from.map((q) => before[q]);
  }
  given += mine;
  taken += outside.length;
  const clip = `c${k}`;
  parts.push(`<clipPath id="${clip}"><rect x="${-S - 36}" y="${-S - 30}" width="${2 * S + 72}" height="${2 * S + 60}"/></clipPath>`);
  const g: string[] = [`<g transform="translate(${x0},${y0})" clip-path="url(#${clip})">`, hexagon];
  const w = Math.max(0.25, Math.min(1.4, 500 / b.mate.length));
  g.push(stroke(outside, TAKEN, w));
  for (const [colour, ds] of byColour) if (colour !== GIVEN) g.push(stroke(ds, colour, Math.max(w, 0.5)));
  g.push(stroke(byColour.get(GIVEN) ?? [], GIVEN, w));
  g.push('</g>');

  const fd = frame(d);
  g.push(`<g transform="translate(${x0 + 2 * S + GAP},${y0})">`, hexagon);
  for (const [q, colour] of colourOf) g.push(stroke([curve(fd, q, d.mate[q], 1)], colour, 2.4));
  g.push('</g>');
  parts.push(g.join(''));

  // the strip: the first crossings of the edge with the most
  const edge = b.perEdge.indexOf(Math.max(...b.perEdge));
  let first = 0;
  for (let j = 0; j < edge; j++) first += b.perEdge[j];
  const n = Math.min(WINDOW, b.perEdge[edge]), top = STRIP * 0.62, sx = x0 - S, sy = y0 + S + 50 + top;
  const xOf = (p: number): number => (p - first + 0.5) * DX;
  const inWindow = (p: number): boolean => p >= first && p < first + n;
  const arc = (a: number, c: number, up: boolean): string => {
    const r = (xOf(c) - xOf(a)) / 2, h = Math.min(up ? top - 6 : STRIP - top - 6, r);
    return `M${f(xOf(a))} 0A${f(r)} ${f(h)} 0 0 ${up ? 1 : 0} ${f(xOf(c))} 0`;
  };
  const strip = new Map<string, string[]>();
  const push = (colour: string, d: string): void => { (strip.get(colour) ?? strip.set(colour, []).get(colour)!).push(d); };
  for (let p = first; p < first + n; p++) {
    const q = b.mate[p], colour = map.into[p] >= 0 ? colourOf.get(map.into[p])! : GIVEN;
    if (inWindow(q)) { if (q > p) push(colour, arc(p, q, true)); }
    else push(colour, `M${f(xOf(p))} 0L${f(xOf(p) + (q > p ? 4 : -4))} ${f(-top + 6)}`);
  }
  for (const [a, c] of joined) if (inWindow(a) && inWindow(c)) push(TAKEN, arc(a, c, false));
  const sg: string[] = [`<g transform="translate(${sx},${sy})">`, `<line x1="0" y1="0" x2="${n * DX}" y2="0" stroke="#b5b5b5"/>`];
  for (const [colour, ds] of strip) sg.push(stroke(ds, colour, 1.3));
  sg.push('</g>');
  parts.push(sg.join(''));
  parts.push(`<text x="${sx}" y="${sy + STRIP - top + 12}" fill="#555" font-size="18">edge ${edge}, crossings 0 to ${n - 1} of ${b.perEdge[edge]}</text>`);
  parts.push(`<text x="${x0 - S}" y="${y0 - S - 8}" fill="#222">${T}</text>`);
  parts.push(`<text x="${x0}" y="${y0 + S + 6}" text-anchor="middle" fill="#555" font-size="18">${b.mate.length / 2} lines: ${mine} given up, ${outside.length} taken in</text>`);
  parts.push(`<text x="${x0 + 2 * S + GAP}" y="${y0 + S + 6}" text-anchor="middle" fill="#555" font-size="18">${d.mate.length / 2} lines</text>`);
});
parts.push(`<text x="24" y="${H - 18}" fill="#555" font-size="18">Left: lines coloured by the depoked line they become part of. Red: turns the type gives up to its neighbours. Grey, outside: turns it takes in from its neighbours. Strips: one edge's first crossings enlarged, own lines above, turns taken in below.</text>`);
parts.push('</svg>');
writeFileSync(out, parts.join('\n'));
console.log(`${out}: level ${level}, ${given} turns given up and ${taken} taken in over the nine types`);
