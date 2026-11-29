/**
 * The pokes of circuits, as words: a poke is a visit to a level-m supertile
 * (m >= 1) that enters and leaves by one edge; its word is its tiles (type,
 * entry edge, exit edge) in order, read in the direction that reads least.
 * Circuits are walked by the address machine alone (`walker-machine.ts`),
 * from a tile given as
 *
 *   <name>=<type>:<level>:<octal address>:<entry edge>          a tile, or
 *   <name>=<type>:<level>:<octal prefix>/<edge>:<marks>         a crossing on an edge of the supertile at the prefix
 *
 *   vite-node circuit-classes/walker-pokes.ts -- <rule> <combo> <spec> [<spec> ...]
 */
import { DOWN, CHILD, tIndex, pairOf, walk, fromTop, visits, type Walk } from './walker-machine';

const args = process.argv.slice(2).filter((a) => a !== '--');
const [rule, combo, ...specs] = args;
const pair = pairOf(rule, combo);

function start(spec: string): { name: string; w: Walk } | null {
  const [name, rest] = spec.split('=');
  const [type, lv, addr, tail] = rest.split(':');
  const L = Number(lv), root = tIndex.get(type)!;
  let id: number, entry: number;
  if (addr.includes('/')) {
    const [prefix, edge] = addr.split('/');
    let t = root, e = Number(edge);
    id = 0;
    for (const d of prefix) { id = id * 8 + Number(d); t = CHILD[t][Number(d)]; }
    for (const x of tail) { const p = DOWN[t * 6 + e][Number(x)]; id = id * 8 + p.s; t = CHILD[t][p.s]; e = p.e; }
    entry = e;
  } else { id = parseInt(addr, 8); entry = Number(tail); }
  const w = walk(pair, root, L, id, entry);
  return w ? { name, w: fromTop(pair, w) } : null;
}

const letter = (w: Walk, i: number): number => (w.type[i] * 6 + w.entry[i]) * 6 + w.exit[i];
const flip = (x: number): number => (Math.floor(x / 36) * 6 + (x % 6)) * 6 + Math.floor(x / 6) % 6;
function canon(a: number[]): string {
  const f = a.join(','), r = [...a].reverse().map(flip).join(',');
  return f < r ? f : r;
}

const vocab = new Map<string, { len: number; first: string; counts: Map<string, number>; levels: Set<number> }>();
const names: string[] = [];
for (const spec of specs) {
  const m = start(spec);
  if (!m) { console.log(`${spec}: does not close`); continue; }
  names.push(m.name);
  const { w } = m;
  let pokes = 0;
  const mine = new Set<string>();
  const perLevel: string[] = [];
  for (let lv = 1; lv < w.L; lv++) {
    const v = visits(w, lv);
    const V = v.start.length;
    const here = new Set<string>();
    let n = 0;
    for (let q = 0; q < V; q++) {
      if (v.inE[q] !== v.outE[q]) continue;
      const a: number[] = [];
      for (let i = v.start[q]; ; i = (i + 1) % w.N) { a.push(letter(w, i)); if ((i + 1) % w.N === v.start[(q + 1) % V]) break; }
      if (a.length === w.N) continue; // the whole circuit seen from one of its two top supertiles
      const key = canon(a);
      const e = vocab.get(key) ?? vocab.set(key, { len: a.length, first: m.name, counts: new Map(), levels: new Set() }).get(key)!;
      e.counts.set(m.name, (e.counts.get(m.name) ?? 0) + 1);
      e.levels.add(lv);
      here.add(key); mine.add(key); n++;
    }
    pokes += n;
    perLevel.push(`${lv}: ${n}/${here.size}`);
  }
  let fresh = 0;
  for (const k of mine) if (vocab.get(k)!.first === m.name) fresh++;
  console.log(`${m.name}: ${w.N} tiles, ${pokes} pokes over levels 1..${w.L - 1}, ${mine.size} distinct words, ${fresh} not in the circuits before it; by level (pokes/distinct): ${perLevel.join('  ')}`);
}
console.log(`\npoke words by length (levels they occur at; count per circuit: ${names.join(' ')})`);
for (const e of [...vocab.values()].sort((a, b) => a.len - b.len)) console.log(`  ${String(e.len).padStart(6)}  levels ${[...e.levels].sort().join(',')}  ${names.map((n) => e.counts.get(n) ?? 0).join(' ')}`);
