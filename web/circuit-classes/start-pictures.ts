/**
 * A circuit beside a strand found under it (`start-positions.ts`), as SVG.
 *
 * Right: the strand, with the tiles of every level-k supertile it runs
 * through and the boundaries of those supertiles. Left: the circuit in the
 * tiling k levels up, where each of those supertiles is one tile. A tile on
 * the left and a supertile on the right have one address and one colour:
 *   amber  a tile of the circuit that the strand runs under
 *   red    a tile of the circuit that the strand does not run under
 *   blue   a supertile the strand runs through that is no tile of the circuit
 * The left panel is laid over the right by the similarity that best takes
 * tile centres to supertile centres, mirrored when that fits better. With
 * `site` it is mirrored when k is odd, as the pages draw a root k levels
 * lower (`levelMirror`), and then turned to fit as well as it can.
 *
 * Usage: vite-node start-pictures.ts <rule> <placements.jsonl> <combo> <level> <tiles> <stack> <k> <strand tiles> <out.svg> [site]
 *   `stack` is the index `start-positions.ts report` prints, or `found` for the placement in the file.
 *   `strand tiles` is the length of the strand to draw, the one most choices lead to; `516all` draws every strand of 516.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { addressFromId, idOf, mul, transPt, type Address, type Affine, type HexType, type Pt, type StrandState } from '../src/core';
import { HEX_CENTRE, HEX_OUTLINE, strandPathD, supertileEdges, xformInRoot, type BoardWorld } from '../src/lib/hexBoard';
import { childOf, strandFrom, walkerOf } from '../src/pages/breakdowns/lift';
import { codeAbove, lowStacks, placedIn, rooted, startsOver, supertilesOf } from '../src/pages/breakdowns/starts';

const CAP = 200000;
const [rule, placeFile, combo, levelArg, tilesArg, stackArg, kArg, wantArg, out, site] = process.argv.slice(2);
if (!out) { console.error('usage: start-pictures.ts <rule> <placements.jsonl> <combo> <level> <tiles> <stack|found> <k> <strand tiles> <out.svg> [site]'); process.exit(1); }
const subset = [...rule].map(Number);
const walker = walkerOf(subset, combo);
const k = Number(kArg);

interface PlaceLine { combo: string; circuits: { level: number; tiles: number; place?: { root: HexType; id: string; entry: number } }[] }
const place = readFileSync(placeFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as PlaceLine).find((l) => l.combo === combo)!
  .circuits.find((c) => c.level === Number(levelArg) && c.tiles === Number(tilesArg))!.place!;
const found = strandFrom(walker, { address: addressFromId(place.root, place.id), entry: place.entry }, CAP)!;
const stack = stackArg === 'found' ? found.states[0].address.path : lowStacks(walker, found.states, Number(levelArg) - 2).stacks[Number(stackArg)];
const circuit = rooted(placedIn(walker, found.states[0], stack, CAP).states, 2);
const under = startsOver(walker, circuit, { levels: k, cap: CAP, budget: 3000000 });
const of = Number(wantArg.replace(/all$/, ''));
const picks = under.strands.filter((s) => s.end === 'circuit' && s.length === of).sort((a, b) => b.drawn - a.drawn).slice(0, wantArg.endsWith('all') ? 6 : 1);
if (!picks.length) { console.error(`no closed strand of ${of} tiles; there are ${[...new Set(under.strands.filter((s) => s.end === 'circuit').map((s) => s.length))].join(', ')}`); process.exit(1); }
const strands = picks.map((pick) => strandFrom(walker, pick.start, CAP)!.states);
const strand = strands.flat();

const top = (a: Address): HexType => a.path[a.path.length - 1].parent;
const worldOf = (a: Address): BoardWorld => ({ root: top(a), level: a.path.length, startId: '' });
const below = (a: Address, n: number): Address[] => (n === 0 ? [a] : [0, 1, 2, 3, 4, 5, 6, 7].flatMap((s) => { const c = childOf(a, s); return c ? below(c, n - 1) : []; }));

const onCircuit = supertilesOf(circuit, 0);
const through = supertilesOf(strand, k);
const shown = new Map([...onCircuit, ...through]);
const colour = (code: number): string => (!onCircuit.has(code) ? '#bcd7f2' : through.has(code) ? '#f6d48a' : '#f2a3a3');

// right: every tile of the supertiles shown, placed in the strand's root
const fine = worldOf(strand[0].address);
const fineTiles = [...shown].flatMap(([code, a]) => below(a, k).map((address) => ({ code, address, id: idOf(address), xform: xformInRoot(fine, idOf(address)) })));
const centre = (x: Affine): Pt => transPt(x, HEX_CENTRE);
const centreOf = new Map<number, Pt>();
for (const [code] of shown) {
  const mine = fineTiles.filter((t) => t.code === code).map((t) => centre(t.xform));
  centreOf.set(code, { x: mine.reduce((a, p) => a + p.x, 0) / mine.length, y: mine.reduce((a, p) => a + p.y, 0) / mine.length });
}
// left: the same supertiles as tiles of the root k levels up
const coarse = worldOf(circuit[0].address);
const coarseTiles = [...shown].map(([code, address]) => ({ code, address, xform: xformInRoot(coarse, idOf(address)) }));

/** The similarity (with `mirror`, after a flip of y) that best takes `from` to `to`, and the mean distance left. */
function fit(from: readonly Pt[], to: readonly Pt[], mirror: boolean, size?: number): { by: Affine; miss: number; size: number } {
  const n = from.length;
  const sy = mirror ? -1 : 1;
  const mf = { x: from.reduce((a, p) => a + p.x, 0) / n, y: from.reduce((a, p) => a + sy * p.y, 0) / n };
  const mt = { x: to.reduce((a, p) => a + p.x, 0) / n, y: to.reduce((a, p) => a + p.y, 0) / n };
  let re = 0, im = 0, norm = 0;
  from.forEach((p, i) => {
    const u = { x: p.x - mf.x, y: sy * p.y - mf.y }, v = { x: to[i].x - mt.x, y: to[i].y - mt.y };
    re += u.x * v.x + u.y * v.y; im += u.x * v.y - u.y * v.x; norm += u.x * u.x + u.y * u.y;
  });
  // the least-squares turn and scale; with `size`, that scale and the best turn alone
  const grow = size === undefined ? 1 / norm : size / Math.hypot(re, im);
  const a = re * grow, b = im * grow;
  // z -> (a + ib)(z - mf) + mt, with y flipped first when mirrored
  const by: Affine = [a, -b * sy, mt.x - a * mf.x + b * mf.y, b, a * sy, mt.y - b * mf.x - a * mf.y];
  return { by, size: Math.hypot(a, b), miss: from.reduce((s, p, i) => { const q = transPt(by, p); return s + Math.hypot(q.x - to[i].x, q.y - to[i].y); }, 0) / n };
}
const from = coarseTiles.map((t) => centre(t.xform)), to = coarseTiles.map((t) => centreOf.get(t.code)!);
const plain = fit(from, to, false), mirrored = fit(from, to, true);
const unit = Math.hypot(to[0].x - to[1].x, to[0].y - to[1].y) / Math.max(1e-9, Math.hypot(from[0].x - from[1].x, from[0].y - from[1].y));
console.log(`${combo} ${tilesArg} -> ${picks.map((x) => `${x.length} (${((100 * x.drawn) / under.drawn).toFixed(0)}% of choices)`).join(', ')} (k = ${k}): ${through.size} supertiles, ${onCircuit.size} tiles of the circuit, ${[...onCircuit.keys()].filter((c) => through.has(c)).length} of them run under`);
console.log(`fit of tile centres to supertile centres, mean miss in tile widths of the right panel: turned ${(plain.miss).toFixed(2)}, turned and mirrored ${(mirrored.miss).toFixed(2)} (a supertile is about ${unit.toFixed(1)} across)`);
// as the pages draw it, a root one level lower is mirrored (`levelMirror`); otherwise the better fit
const lay = site ? (k % 2 === 1 ? fit(from, to, true, plain.size) : plain) : mirrored.miss < plain.miss ? mirrored : plain;

const fmt = (n: number): string => n.toFixed(2);
const poly = (pts: readonly Pt[]): string => pts.map((p) => `${fmt(p.x)},${fmt(p.y)}`).join(' ');
const hexAt = (x: Affine): Pt[] => HEX_OUTLINE.map((q) => transPt(x, q));
const wide = k === 1 ? 0.09 : 0.16;

const right: string[] = [];
const light = fineTiles.length <= 30000;
for (const t of fineTiles) right.push(`<polygon points="${poly(hexAt(t.xform))}" fill="${colour(t.code)}" stroke="${light ? '#fff' : 'none'}" stroke-width="0.04"/>`);
const edges = supertileEdges(fineTiles, HEX_OUTLINE, fine.level).filter((e) => e.level >= k);
right.push(`<path d="${edges.map((e) => `M${fmt(e.x1)} ${fmt(e.y1)}L${fmt(e.x2)} ${fmt(e.y2)}`).join('')}" fill="none" stroke="#333" stroke-width="${wide}" stroke-linecap="round"/>`);
const xformOf = new Map(fineTiles.map((t) => [t.id, t.xform]));
const stepsOf = (states: readonly StrandState[], xform: (st: StrandState) => Affine) => states.map((st) => ({ type: st.address.leaf, entry: st.entry, exit: walker.exits[st.address.leaf][st.entry], xform: xform(st) }));
const INKS = ['#0b3c8c', '#0a7d4f', '#8c2fb0', '#b8500b', '#1f8a99', '#5a5a5a'];
strands.forEach((one, i) => right.push(`<path d="${strandPathD(stepsOf(one, (st) => xformOf.get(idOf(st.address))!), subset)}" fill="none" stroke="${INKS[i]}" stroke-width="${k === 1 ? 0.2 : 0.3}"/>`));

const left: string[] = [];
const laid = new Map(coarseTiles.map((t) => [t.code, mul(lay.by, t.xform)]));
for (const [code, x] of laid) left.push(`<polygon points="${poly(hexAt(x))}" fill="${colour(code)}" stroke="#333" stroke-width="${wide}"/>`);
left.push(`<path d="${strandPathD(stepsOf(circuit, (st) => laid.get(codeAbove(st.address, 0))!), subset)}" fill="none" stroke="#7a1d1d" stroke-width="${k === 1 ? 0.3 : 0.8}" stroke-linecap="round"/>`);

const all = [...fineTiles.flatMap((t) => hexAt(t.xform)), ...[...laid.values()].flatMap(hexAt)];
const x0 = Math.min(...all.map((p) => p.x)), x1 = Math.max(...all.map((p) => p.x)), y0 = Math.min(...all.map((p) => p.y)), y1 = Math.max(...all.map((p) => p.y));
const w = x1 - x0, h = y1 - y0, pad = 0.04 * Math.max(w, h), label = 0.022 * Math.max(w, h);
const text = (x: number, s: string): string => `<text x="${fmt(x)}" y="${fmt(y0 - pad * 0.4)}" font-family="sans-serif" font-size="${fmt(label)}" fill="#222">${s}</text>`;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${fmt(x0 - pad)} ${fmt(y0 - pad - label * 1.6)} ${fmt(2 * w + 3 * pad)} ${fmt(h + 2 * pad + label * 1.6)}">
<rect x="${fmt(x0 - pad)}" y="${fmt(y0 - pad - label * 1.6)}" width="${fmt(2 * w + 3 * pad)}" height="${fmt(h + 2 * pad + label * 1.6)}" fill="#fff"/>
${text(x0, `${combo}: the ${tilesArg}, a tile for each level-${k} supertile${site && k % 2 === 1 ? ', mirrored as the pages draw it' : lay === mirrored ? ', mirrored to fit' : ''}`)}
${left.join('\n')}
<g transform="translate(${fmt(w + pad)} 0)">
${text(x0, `${strands.length > 1 ? `${strands.length} strands of ${of}` : `the ${of}`} found ${k} level${k > 1 ? 's' : ''} under it, level-${k} supertiles outlined`)}
${right.join('\n')}
</g>
</svg>
`;
writeFileSync(out, svg);
console.log(`${out}: ${(svg.length / 1024).toFixed(0)} kB`);
