/**
 * The data the Certificate page draws, for one chain of one combination:
 * the circuit's tiles and level-f arcs, one symbol and its image under phi,
 * the count vectors of the first members, the minimal polynomial and the
 * lengths it predicts. With `meander`, instead, the two raw visit sequences
 * and strands of a pair whose pokes come in another order (120000001).
 *
 *   NODE_OPTIONS=--max-old-space-size=2500 node_modules/.bin/vite-node circuit-classes/certificate-page-data.ts -- 140000001 2 57@5 [arc]
 *   NODE_OPTIONS=--max-old-space-size=2500 node_modules/.bin/vite-node circuit-classes/certificate-page-data.ts -- meander 120000001 3 69@5 5181@7
 *
 * Writes public/data/certificate/<combo>.json (or <combo>-meander.json).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { buildSystem, mul, IDENT, type Affine, type HexType, type TileNode } from '../src/core';
import { run, type State } from '../src/pages/period/period';
import { Unfolder, type RawVisit } from '../src/pages/harmonicProof/unfold';
import { PieceGraph, edgeOfPos, offsets } from '../src/pages/harmonicProof/simulation';
import { close, segment, symbolOf } from '../src/pages/harmonicProof/symbols';
import { twoDown } from '../src/pages/harmonicProof/chain';
import { apply, lengths, minimalPolynomial } from '../src/pages/harmonicProof/krylov';

const args = process.argv.slice(2).filter((a) => a !== '--');
const outDir = new URL('../public/data/certificate/', import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });
const T: HexType = 'Delta';
const R = 6, depth = 3;

/** The transform of the tile or piece at a slot path under a level-`level` T. */
function xformOf(level: number, path: readonly number[]): { xf: Affine; type: HexType } {
  let node: TileNode = buildSystem('hex', level)[T];
  let xf: Affine = IDENT;
  for (const s of path) {
    if (node.kind !== 'meta') throw new Error('path too long');
    const c = node.children.find((ch) => ch.pos === s)!;
    xf = mul(xf, c.xform);
    node = c.node;
  }
  return { xf, type: node.type as HexType };
}
const r3 = (x: number) => Math.round(x * 1000) / 1000;
/** A tile drawn: its type and its placement (an affine map, rounded). */
function tileShape(level: number, path: readonly number[]): { t: string; x: number[] } {
  const { xf, type } = xformOf(level, path);
  return { t: type, x: xf.map(r3) };
}
/** A tile pass of a strand: the tile, and the edges it enters and leaves by, for `strandPathD`. */
function step(states: readonly State[], level: number, v: RawVisit): { t: string; x: number[]; a: number; b: number } {
  const o = offsets(states[0][v.type]);
  return { ...tileShape(level, v.path), a: edgeOfPos(o, v.enter).j, b: edgeOfPos(o, v.exit).j };
}
/** Every tile under a piece (slot path) of a level-`level` T. */
function tilesUnder(level: number, piece: readonly number[]): number[][] {
  const out: number[][] = [];
  const rec = (node: TileNode, path: number[]): void => {
    if (node.kind === 'leaf') { out.push(path); return; }
    for (const c of node.children) rec(c.node, [...path, c.pos]);
  };
  let node: TileNode = buildSystem('hex', level)[T];
  for (const s of piece) node = (node as Extract<TileNode, { kind: 'meta' }>).children.find((c) => c.pos === s)!.node;
  rec(node, [...piece]);
  return out;
}
/** Raw visits at level `k` taken down to the tiles. */
function toTiles(u: Unfolder, k: number, visits: readonly RawVisit[]): RawVisit[] {
  let cur = visits.slice();
  for (let lv = k; lv > 0; lv--) {
    const next: RawVisit[] = [];
    for (const v of cur) for (const [s, e, x] of u.childPasses(lv, v.type, v.enter)) {
      const t = u.comp(lv, v.type).kids.find((kk) => kk.slot === s)!.type;
      next.push({ path: [...v.path, s], type: t, enter: e, exit: x });
    }
    cur = next;
  }
  return cur;
}
const edgeIdx = (states: readonly State[], k: number, v: RawVisit) => {
  const o = offsets(states[k][v.type]);
  const a = edgeOfPos(o, v.enter), b = edgeOfPos(o, v.exit);
  return { from: `${a.j}.${a.i}`, to: `${b.j}.${b.i}` };
};
const pk = (p: readonly number[]) => p.join('.');

if (args[0] === 'meander') {
  const [, combo, fArg, aArg, bArg] = args;
  const f = Number(fArg);
  const [al, an] = aArg.split('@').map(Number), [bl, bn] = bArg.split('@').map(Number);
  const states = run([0, 2, 3, 4, 6, 8], [...combo].map(Number), bn).states;
  const u = new Unfolder(states);
  const find = (len: number, lvl: number) => u.circuits(lvl, T).find((c) => u.length(lvl, T, c) === len)!;
  const A = find(al, an), B = find(bl, bn);
  const aRaw = u.rawAt(an, T, A, f), bRaw = u.rawAt(bn, T, B, f + 2);
  const pieces = [...new Set(aRaw.map((v) => pk(v.path)))];
  const aTiles = u.rawAt(an, T, A, 0), bTiles = u.rawAt(bn, T, B, 0);
  const pieceOf = (v: RawVisit, d: number) => pk(v.path.slice(0, d));
  const out = {
    combo, f, a: { length: al, level: an }, b: { length: bl, level: bn }, pieces,
    aVisits: aRaw.map((v) => pk(v.path)), bVisits: bRaw.map((v) => pk(v.path)),
    aTiles: pieces.flatMap((p) => tilesUnder(an, p.split('.').map(Number)).map((t) => ({ ...tileShape(an, t), piece: p }))),
    aStrand: aTiles.map((v) => ({ ...step(states, an, v), piece: pieceOf(v, an - f) })),
    bStrand: bTiles.map((v) => ({ ...step(states, bn, v), piece: pieceOf(v, an - f) })),
  };
  writeFileSync(`${outDir}${combo}-meander.json`, JSON.stringify(out));
  console.log(`wrote ${combo}-meander.json: ${out.aVisits.length} and ${out.bVisits.length} visits, ${out.aTiles.length} tiles, strands ${out.aStrand.length} and ${out.bStrand.length}`);
} else {
  const [combo, fArg, rootArg, arcArg] = args;
  const f = Number(fArg);
  const [len, n] = rootArg.split('@').map(Number);
  const states = run([0, 2, 3, 4, 6, 8], [...combo].map(Number), Math.max(n, f + 2)).states;
  const u = new Unfolder(states);
  const g = new PieceGraph(T);
  const A = u.circuits(n, T).find((c) => u.length(n, T, c) === len)!;
  const start = u.rawAt(n, T, A, f);
  const t0 = Date.now();
  const sys = close(states, u, g, start, { f, R, depth, recheck: 2, log: (s) => console.log(`  ${s}`) });
  if (!sys.closed) throw new Error(sys.failures.join('; '));
  console.log(`closed: ${sys.keys.length} symbols in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  const symId = (v: RawVisit) => sys.index.get(symbolOf(g, R, v).key)!;
  const label = (i: number) => { const o = sys.occurrences[i]; const e = edgeIdx(states, f, { path: [], type: o.type, enter: o.p, exit: o.q }); return `${o.type} ${e.from}–${e.to}`; };

  // the circuit, its pieces and arcs
  const pieces = [...new Set(start.map((v) => pk(v.path)))];
  const tiles = u.rawAt(n, T, A, 0);
  const arcs = start.map((v) => ({ piece: pk(v.path), type: v.type, ...edgeIdx(states, f, v), chords: states[f][v.type].chords[v.enter], symbol: symId(v) }));

  // one arc's symbol and its image
  const ai = Number(arcArg ?? 0);
  const v = start[ai];
  const { occ } = symbolOf(g, R, v);
  const seg = segment(states[f + 2], states[f], g, occ, sys.phi!, depth)!;
  const kids = twoDown(u, f, seg.visits);
  const segPieces = [...new Set(seg.visits.map((x) => pk(x.path)))];
  const kidTiles = kids.map((k) => toTiles(u, f, [k]));
  const image = {
    arc: ai, symbol: symId(v), label: label(symId(v)), chords: states[f][v.type].chords[v.enter],
    hiVisits: seg.visits.map((x) => ({ piece: pk(x.path), ...edgeIdx(states, f + 2, x), chords: states[f + 2][x.type].chords[x.enter] })),
    excursion: seg.maxDepth,
    kids: kids.map((k, i) => ({ symbol: symId(k), label: label(symId(k)), chords: states[f][k.type].chords[k.enter], tiles: kidTiles[i].length })),
    // drawn two levels up: the pieces the walk passes through, and its tiles coloured by child arc
    pieceTiles: segPieces.flatMap((p) => tilesUnder(n + 2, p.split('.').map(Number)).map((t) => ({ ...tileShape(n + 2, t), piece: p }))),
    strand: kidTiles.flatMap((ts, i) => ts.map((t) => ({ ...step(states, n + 2, t), kid: i }))),
    // the arc itself, drawn in its own piece
    sourceTiles: tilesUnder(n, v.path).map((t) => ({ ...tileShape(n, t), piece: pk(v.path) })),
    sourceStrand: toTiles(u, f, [v]).map((t) => step(states, n, t)),
  };

  // members: count vectors and lengths
  const v0 = sys.keys.map(() => 0n);
  for (const x of start) v0[symId(x)]++;
  const vs = [v0];
  for (let k = 1; k <= 3; k++) vs.push(apply(sys.image, vs[k - 1]));
  const ls = lengths(sys.image, sys.chords, v0, 7);
  const mp = minimalPolynomial(sys.image, v0);
  const coeff = mp.coefficients.map((c) => BigInt(c));
  const d = coeff.length - 1;
  // each length from the d before it by the polynomial, against the matrix's
  const checks = ls.map((s, m) => {
    if (m < d) return null;
    let pred = 0n;
    for (let i = 0; i < d; i++) pred -= coeff[i] * ls[m - d + i];
    return { k: m, predicted: String(pred), matrix: String(s) };
  }).filter(Boolean);
  const data = JSON.parse(readFileSync(new URL(`./data/foundations/hex-023468/${combo}.json`, import.meta.url), 'utf8'));
  const built: number[] = [];
  for (let id = data.closings.find((c: any) => c.level === n && c.length === len)?.id; id !== undefined;) {
    const h = data.closings.find((c: any) => c.status === 'harmonic' && c.of === id);
    if (!h) break;
    built.push(h.length);
    id = h.id;
  }
  const members = vs.map((vk, k) => {
    const nz = vk.map((x, i) => [i, x] as const).filter(([, x]) => x > 0n).sort((a, b) => (b[1] > a[1] ? 1 : b[1] < a[1] ? -1 : 0));
    return { k, level: n + 2 * k, distinct: nz.length, visits: String(vk.reduce((a, x) => a + x, 0n)), length: String(ls[k]),
      top: nz.slice(0, 12).map(([i, x]) => ({ symbol: i, label: label(i), count: String(x), chords: sys.chords[i] })),
      counts: nz.map(([, x]) => Number(x)) };
  });
  // M on A's symbols: each row, what it becomes
  const rows = [...new Set(start.map(symId))].map((i) => ({ symbol: i, label: label(i), chords: sys.chords[i], image: (sys.image[i] ?? []).map(([j, c]) => ({ symbol: j, label: label(j), count: c, chords: sys.chords[j] })) }));
  const out = {
    combo, rule: '023468', f, R, depth, root: { length: len, level: n, type: T },
    symbols: sys.keys.length, maxDepth: sys.maxDepth,
    pieces, arcs,
    tiles: pieces.flatMap((p) => tilesUnder(n, p.split('.').map(Number)).map((t) => ({ ...tileShape(n, t), piece: p }))),
    strand: tiles.map((t) => ({ ...step(states, n, t), piece: pk(t.path.slice(0, n - f)) })),
    image, rows, members, lengths: ls.map(String), built,
    minpoly: { coefficients: mp.coefficients, degree: mp.degree, verified: mp.verified }, checks,
  };
  writeFileSync(`${outDir}${combo}.json`, JSON.stringify(out));
  console.log(`wrote ${combo}.json: ${out.tiles.length} tiles, image ${image.kids.length} child arcs over ${image.pieceTiles.length} tiles, lengths ${out.lengths.join(' ')}`);
}
