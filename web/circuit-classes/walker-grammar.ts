/**
 * The visit grammar of circuits walked by the address machine.
 *
 * A node is a stretch of the walk that is one visit to a supertile at some
 * level; stretches that are a visit at several levels (the same tiles seen
 * from a bigger supertile) are one node. A node's word is its tiles (type,
 * entry edge, exit edge) in order; two nodes are the same word when the
 * tile sequences are equal read in either direction. A word's rule is the
 * words of the visits one level below its lowest level, in order.
 *
 *   vite-node circuit-classes/walker-grammar.ts -- <rule> <combo> <out.json> <name>=<type>:<level>:<address>:<edge> ...
 */
import { writeFileSync } from 'node:fs';
import { T, visits, type Walk } from './walker-machine';
import { startWalk } from './walker-start';

const args = process.argv.slice(2).filter((a) => a !== '--');
const [rule, combo, out, ...specs] = args;

export interface Word {
  id: number;
  len: number;
  /** Lowest level at which it is a visit (0 = a tile). */
  level: number;
  /** Circuit it is first met in. */
  first: string;
  /** Rule: child word ids, negative - 1 when the child is read backwards. */
  rhs: number[];
  /** Per circuit: occurrences as a poke, as a pass (at its lowest level and, for pokes, at any level). */
  poke: Record<string, number>;
  pass: Record<string, number>;
  /** Levels at which it occurs as a poke. */
  pokeLevels: number[];
  letters: string;
  /** Other rules met for the same tiles. */
  clash: number;
}
const words: Word[] = [];
const byKey = new Map<string, number>();
const letter = (w: Walk, i: number): number => (w.type[i] * 6 + w.entry[i]) * 6 + w.exit[i];
const flip = (x: number): number => (Math.floor(x / 36) * 6 + (x % 6)) * 6 + Math.floor(x / 6) % 6;
const names: string[] = [];
const occ: Record<string, { word: number; back: boolean; a: number; b: number; lo: number; hi: number; pokeAt: number[] }[]> = {};

for (const spec of specs) {
  const m = startWalk(rule, combo, spec);
  if (!m) { console.log(`${spec}: does not close`); continue; }
  const { name, w } = m;
  names.push(name);
  const L = w.L;
  // nodes by range
  interface Node { a: number; b: number; lo: number; hi: number; pokeAt: number[]; kids: Node[]; word: number; back: boolean }
  let below: Node[] = Array.from({ length: w.N }, (_, i) => ({ a: i, b: i + 1, lo: 0, hi: 0, pokeAt: [], kids: [], word: -1, back: false }));
  const all: Node[] = [...below];
  for (let lv = 1; lv < L; lv++) {
    const v = visits(w, lv);
    const V = v.start.length;
    const here: Node[] = [];
    let k = 0;
    for (let q = 0; q < V; q++) {
      const a = v.start[q], b = q + 1 < V ? v.start[q + 1] : w.N;
      const kids: Node[] = [];
      while (k < below.length && below[k].b <= b) kids.push(below[k++]);
      const poke = v.inE[q] === v.outE[q];
      if (kids.length === 1) { kids[0].hi = lv; if (poke) kids[0].pokeAt.push(lv); here.push(kids[0]); continue; }
      const node: Node = { a, b, lo: lv, hi: lv, pokeAt: poke ? [lv] : [], kids, word: -1, back: false };
      here.push(node); all.push(node);
    }
    below = here;
  }
  const top: Node = { a: 0, b: w.N, lo: L, hi: L, pokeAt: [], kids: below, word: -1, back: false };
  all.push(top);
  all.sort((x, y) => (x.b - x.a) - (y.b - y.a));
  occ[name] = [];
  for (const nd of all) {
    const f: number[] = [];
    for (let i = nd.a; i < nd.b; i++) f.push(letter(w, i));
    const fs = f.join(','), rs = [...f].reverse().map(flip).join(',');
    const back = rs < fs;
    const key = back ? rs : fs;
    let id = byKey.get(key);
    const kidIds = nd.kids.map((c) => (c.back !== back ? -c.word - 1 : c.word));
    const rhs = back ? kidIds.reverse() : kidIds;
    if (id === undefined) {
      id = words.length;
      byKey.set(key, id);
      words.push({ id, len: f.length, level: nd.lo, first: name, rhs, poke: {}, pass: {}, pokeLevels: [], letters: key, clash: 0 });
    } else {
      const W = words[id];
      if (W.rhs.join(',') !== rhs.join(',')) {
        // a palindromic word may be cut either way round
        const alt = [...rhs].reverse().map((x) => -x - 1).join(',');
        if (!(fs === rs && W.rhs.join(',') === alt)) W.clash++;
      }
    }
    nd.word = id; nd.back = back;
    const W = words[id];
    const isPoke = nd.pokeAt.length > 0 && nd !== top;
    if (nd !== top) { if (isPoke) W.poke[name] = (W.poke[name] ?? 0) + 1; else W.pass[name] = (W.pass[name] ?? 0) + 1; }
    for (const l of nd.pokeAt) if (!W.pokeLevels.includes(l)) W.pokeLevels.push(l);
    occ[name].push({ word: id, back, a: nd.a, b: nd.b, lo: nd.lo, hi: nd.hi, pokeAt: nd.pokeAt });
  }
  const mine = new Set(occ[name].map((o) => o.word));
  const fresh = [...mine].filter((id) => words[id].first === name);
  const pk = [...mine].filter((id) => (words[id].poke[name] ?? 0) > 0);
  console.log(`${name}: ${w.N} tiles, ${all.length} nodes, ${mine.size} words (${fresh.length} new), of which above tile level ${[...mine].filter((id) => words[id].level > 0).length} (${fresh.filter((id) => words[id].level > 0).length} new); poke words ${pk.length}`);
}
const show = (x: number): string => { const id = x < 0 ? -x - 1 : x; const W = words[id]; return `${W.level === 0 ? W.letters.split(',').map((c) => { const n = Number(c); return `${T[Math.floor(n / 36)].slice(0, 2)}${Math.floor(n / 6) % 6}${n % 6}`; })[0] : `w${id}(${W.len})`}${x < 0 ? "'" : ''}`; };
console.log(`\nwords above tile level: id (tiles) level, first in, [poke counts | pass counts per ${names.join(' ')}] -> rule`);
for (const W of words) {
  if (W.level === 0) continue;
  console.log(`  w${W.id} (${W.len}) L${W.level} ${W.first} [${names.map((n) => W.poke[n] ?? 0).join(' ')} | ${names.map((n) => W.pass[n] ?? 0).join(' ')}]${W.clash ? ` CLASH ${W.clash}` : ''} -> ${W.rhs.map(show).join(' ')}`);
}
writeFileSync(out, JSON.stringify({ rule, combo, names, words, occ }));
