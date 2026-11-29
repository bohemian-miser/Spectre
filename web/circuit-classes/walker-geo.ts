/**
 * Drawn geometry for the words of `walker-grammar.ts`: every tile of each
 * circuit as its hexagon placed by the substitution's own transforms
 * (`buildSystem`), and for each poke word one occurrence with the outline
 * of the supertile it pokes into, along the tile edges. Checks that
 * consecutive tiles of every walk share the edge the machine says they do.
 *
 *   vite-node circuit-classes/walker-geo.ts -- <rule> <combo> <grammar.json> <out.json> <spec> ...
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { buildSystem, edgeParts, leafPts, mul, transPt, type Affine, type HexType, type MetaNode, type Pt, type TileNode } from '../src/core';
import { T, visits, type Walk } from './walker-machine';
import { startWalk } from './walker-start';

const args = process.argv.slice(2).filter((a) => a !== '--');
const [rule, combo, gramFile, out, ...specs] = args;
const gram = JSON.parse(readFileSync(gramFile, 'utf8')) as {
  names: string[];
  words: { id: number; len: number; level: number; first: string; rhs: number[]; poke: Record<string, number>; pass: Record<string, number>; pokeLevels: number[] }[];
  occ: Record<string, { word: number; back: boolean; a: number; b: number; lo: number; hi: number; pokeAt: number[] }[]>;
};
const HEX = leafPts('hex', 'Delta');
const ID: Affine = [1, 0, 0, 0, 1, 0];

interface Placed { node: TileNode; x: Affine }
function placer(root: TileNode, L: number): (id: number, depth: number) => Placed {
  const cache = new Map<number, Placed>();
  const at = (id: number, depth: number): Placed => {
    if (depth === 0) return { node: root, x: ID };
    const key = id * 16 + depth;
    const hit = cache.get(key);
    if (hit) return hit;
    const up = at(Math.floor(id / 8), depth - 1);
    const ch = (up.node as MetaNode).children.find((c) => c.pos === id % 8)!;
    const p = { node: ch.node, x: mul(up.x, ch.xform as Affine) };
    cache.set(key, p);
    return p;
  };
  void L;
  return at;
}
const kidsOf = (n: TileNode): MetaNode['children'][number][] => { const k: MetaNode['children'][number][] = []; for (const c of (n as MetaNode).children) k[c.pos] = c; return k; };
function corner(n: TileNode, j: number): Pt {
  if (n.kind !== 'meta') return HEX[j];
  const part = edgeParts(n.type as HexType, j)[0];
  const ch = kidsOf(n)[part.s];
  return transPt(ch.xform as Affine, corner(ch.node, (part.e + 1) % 6));
}
/** Edge j of a supertile along its tiles' edges: points from corner j to corner j + 1. */
function edgeLine(n: TileNode, j: number, x: Affine, outPts: number[]): void {
  if (n.kind !== 'meta') { const p = transPt(x, HEX[j]); outPts.push(p.x, p.y); return; }
  const kids = kidsOf(n);
  for (const part of edgeParts(n.type as HexType, j)) {
    const ch = kids[part.s];
    const cx = mul(x, ch.xform as Affine);
    const run: number[] = [];
    edgeLine(ch.node, part.e, cx, run);
    const end = transPt(cx, corner(ch.node, (part.e + 1) % 6));
    outPts.push(end.x, end.y);
    for (let i = run.length - 2; i >= 2; i -= 2) outPts.push(run[i], run[i + 1]);
  }
}
function outline(p: Placed): number[][] {
  const edges: number[][] = [];
  for (let j = 0; j < 6; j++) { const e: number[] = []; edgeLine(p.node, j, p.x, e); edges.push(e); }
  for (let j = 0; j < 6; j++) edges[j].push(edges[(j + 1) % 6][0], edges[(j + 1) % 6][1]);
  return edges.map((e) => e.map((v) => Math.round(v * 1e4) / 1e4));
}

const members: Record<string, unknown> = {};
const walks: Record<string, { w: Walk; at: (id: number, depth: number) => Placed }> = {};
for (const spec of specs) {
  const m = startWalk(rule, combo, spec)!;
  const { name, w } = m;
  const root = buildSystem('hex', w.L)[T[w.root]];
  const at = placer(root, w.L);
  walks[name] = { w, at };
  const tiles = new Float64Array(w.N * 12);
  for (let i = 0; i < w.N; i++) {
    const p = at(w.id[i], w.L);
    for (let j = 0; j < 6; j++) { const q = transPt(p.x, HEX[j]); tiles[i * 12 + j * 2] = q.x; tiles[i * 12 + j * 2 + 1] = q.y; }
  }
  // consecutive tiles share the edge: exit edge of one is the entry edge of the next, run the other way
  let bad = 0, worst = 0;
  for (let i = 0; i < w.N; i++) {
    const k = (i + 1) % w.N, e = w.exit[i], f = w.entry[k];
    const ax = tiles[i * 12 + e * 2], ay = tiles[i * 12 + e * 2 + 1], bx = tiles[i * 12 + ((e + 1) % 6) * 2], by = tiles[i * 12 + ((e + 1) % 6) * 2 + 1];
    const cx = tiles[k * 12 + f * 2], cy = tiles[k * 12 + f * 2 + 1], dx = tiles[k * 12 + ((f + 1) % 6) * 2], dy = tiles[k * 12 + ((f + 1) % 6) * 2 + 1];
    const d = Math.max(Math.hypot(ax - dx, ay - dy), Math.hypot(bx - cx, by - cy));
    worst = Math.max(worst, d);
    if (d > 1e-6 * Math.hypot(ax - bx, ay - by)) bad++;
  }
  console.log(`${name}: ${w.N} tiles placed; steps whose two tiles do not share the edge the machine crosses: ${bad} (largest gap ${worst.toExponential(2)}, tile edge ${Math.hypot(HEX[0].x - HEX[1].x, HEX[0].y - HEX[1].y).toFixed(3)})`);
  const range = new Map<string, number>();
  for (const o of gram.occ[name]) range.set(`${o.a}-${o.b}`, o.word);
  const lv = w.L - 2;
  const v = visits(w, lv);
  const ctx = Array.from(v.start, (a, q) => { const b = q + 1 < v.start.length ? v.start[q + 1] : w.N; return { a, b, poke: v.inE[q] === v.outE[q], word: range.get(`${a}-${b}`) ?? -1 }; });
  members[name] = { N: w.N, L: w.L, tiles: Array.from(tiles, (x) => Math.round(x * 1e4) / 1e4), entry: Array.from(w.entry), exit: Array.from(w.exit), type: Array.from(w.type), context: { level: lv, visits: ctx }, top: outline({ node: root, x: ID }).map((e) => (e.length > 4000 ? e.filter((_, i) => i % 2 === 0 ? Math.floor(i / 2) % Math.ceil(e.length / 4000) === 0 : Math.floor(i / 2) % Math.ceil(e.length / 4000) === 0) : e)) };
}

const wordsOut: unknown[] = [];
let offOutline = 0;
for (const W of gram.words) {
  if (!W.pokeLevels.length) continue;
  let done = false;
  for (const name of gram.names) {
    if (done || !walks[name]) continue;
    const { w, at } = walks[name];
    const o = gram.occ[name].find((x) => x.word === W.id && x.pokeAt.length > 0);
    if (!o) continue;
    const lv = Math.min(...o.pokeAt);
    const v = visits(w, lv);
    const q = v.start.indexOf(o.a);
    const range = new Map<string, number>();
    for (const x of gram.occ[name]) range.set(`${x.a}-${x.b}`, x.word);
    const kids: { a: number; b: number; word: number }[] = [];
    if (o.lo >= 1) {
      const vv = visits(w, o.lo - 1);
      for (let i = 0; i < vv.start.length; i++) { const a = vv.start[i], b = i + 1 < vv.start.length ? vv.start[i + 1] : w.N; if (a >= o.a && b <= o.b) kids.push({ a, b, word: range.get(`${a}-${b}`) ?? -1 }); }
    }
    const sup = at(Math.floor(w.id[o.a] / 8 ** lv), w.L - lv);
    const ol = outline(sup);
    // the tile edge entered must be a piece of the supertile edge the machine names
    {
      const tp = at(w.id[o.a], w.L), e = w.entry[o.a];
      const p0 = transPt(tp.x, HEX[e]), p1 = transPt(tp.x, HEX[(e + 1) % 6]);
      const E = ol[v.inE[q]];
      let on = false;
      for (let i = 0; i + 3 < E.length; i += 2) {
        const d1 = Math.hypot(E[i] - p0.x, E[i + 1] - p0.y) + Math.hypot(E[i + 2] - p1.x, E[i + 3] - p1.y);
        const d2 = Math.hypot(E[i] - p1.x, E[i + 1] - p1.y) + Math.hypot(E[i + 2] - p0.x, E[i + 3] - p0.y);
        if (Math.min(d1, d2) < 1e-3) on = true;
      }
      if (!on) offOutline++;
    }
    wordsOut.push({ id: W.id, len: W.len, first: W.first, level: W.level, pokeLevels: W.pokeLevels, poke: W.poke, pass: W.pass, member: name, a: o.a, b: o.b, back: o.back, pokeLevel: lv, supertile: T[w.root] && (sup.node.type as string), edge: v.inE[q], outline: ol, kids });
    done = true;
  }
}
writeFileSync(out, JSON.stringify({ rule, combo, names: gram.names, members, words: wordsOut }));
console.log(`wrote ${out}: ${wordsOut.length} poke words; words whose entry tile edge is not on the drawn supertile edge: ${offOutline}`);
