/**
 * Gather the attractor sweep (`attractor-sweep.ts`) for the Attractors page.
 *
 *   node node_modules/.bin/vite-node circuit-classes/attractor-index.ts
 *
 * Reads `circuit-classes/data/attractors/<rule>/*` and writes
 * `public/data/attractors/`:
 *
 *  - `index.json`: every attractor met, numbered by how many combinations
 *    fall into it (all rules together), with its cycle's states (the keys
 *    of `src/lib/hierarchy/attractor.ts`), and per rule how many
 *    combinations it takes, at which phase and after how many levels; per
 *    rule the combinations whose levels did not repeat; and every
 *    combination of a rule of up to 10,000 as [attractor, L0, phase];
 *  - for a larger rule, `<rule>/<d0><d1>.bin.gz`: per combination 4 bytes,
 *    in the order and chunks of `src/pages/stability/packed.ts`: the
 *    attractor (uint16, 65535 for none), L0 (255 for none), phase.
 *
 * Two shards meeting the same attractor hash must give the same keys: the
 * hash is checked against the keys here.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { comboOptionCounts } from '../src/core';
import { comboCount } from '../src/pages/foundations/liveAnalysis';
import { chunkOf } from '../src/pages/stability/packed';
import { hashKey } from '../src/lib/hierarchy/attractor';

const RULES = ['15', '128', '258', '01346', '03456', '023468', '01234568'];
const LIST_ALL = 10000;
const here = import.meta.dirname ?? __dirname;
const inDir = resolve(here, 'data/attractors');
const outDir = resolve(here, '../public/data/attractors');
mkdirSync(outDir, { recursive: true });

type Line = [string, number | null, number | null, string | null, number | null, string?];

const states = new Map<string, { p: number; cycle: string[]; keys: string[] }>();
/** Per rule, per attractor hash: combinations, by phase, by L0. */
const per = new Map<string, Map<string, { n: number; phase: number[]; L0: Record<number, number>; first: string }>>();
const stops: Record<string, Record<string, string[]>> = {};
const totals: Record<string, { total: number; swept: number }> = {};

for (const rule of RULES) {
  const dir = resolve(inDir, rule);
  if (!existsSync(dir)) { console.log(`${rule}: no shards`); continue; }
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.states.json'))) {
    for (const [id, s] of Object.entries(JSON.parse(readFileSync(resolve(dir, f), 'utf8')) as Record<string, { p: number; cycle: string[]; keys: string[] }>)) {
      s.keys.forEach((k, i) => { if (hashKey(k) !== s.cycle[i]) throw new Error(`${rule}/${f}: ${id} state ${i} does not hash to its name`); });
      if (hashKey(s.cycle.join('|')) !== id) throw new Error(`${id}: the cycle does not hash to its name`);
      const had = states.get(id);
      if (had && had.keys.join('#') !== s.keys.join('#')) throw new Error(`${id}: two cycles with one hash`);
      states.set(id, s);
    }
  }
}

const lines = function* (rule: string): Generator<Line> {
  const dir = resolve(inDir, rule);
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.jsonl')).sort((a, b) => parseInt(a) - parseInt(b))) {
    for (const l of readFileSync(resolve(dir, f), 'utf8').split('\n')) if (l) yield JSON.parse(l) as Line;
  }
};

// first pass: tallies
for (const rule of RULES) {
  if (!existsSync(resolve(inDir, rule))) continue;
  const m = new Map<string, { n: number; phase: number[]; L0: Record<number, number>; first: string }>();
  per.set(rule, m);
  stops[rule] = {};
  let swept = 0;
  for (const [combo, L0, p, id, phase, stop] of lines(rule)) {
    swept++;
    if (id === null) { (stops[rule][stop!] ??= []).push(combo); continue; }
    if (!states.has(id)) throw new Error(`${rule} ${combo}: attractor ${id} has no states`);
    let a = m.get(id);
    if (!a) m.set(id, (a = { n: 0, phase: new Array(p!).fill(0), L0: {}, first: combo }));
    a.n++;
    a.phase[phase!]++;
    a.L0[L0!] = (a.L0[L0!] ?? 0) + 1;
  }
  totals[rule] = { total: comboCount(rule), swept };
}

// number the attractors by combinations in all rules, most first
const all = new Map<string, number>();
for (const m of per.values()) for (const [id, a] of m) all.set(id, (all.get(id) ?? 0) + a.n);
const order = [...all.keys()].sort((a, b) => all.get(b)! - all.get(a)! || (a < b ? -1 : 1));
const num = new Map(order.map((id, i) => [id, i]));

const crossings = (key: string): number => key.split(';').reduce((a, t) => a + t.split('/')[0].split(',').reduce((x, y) => x + Number(y), 0), 0);

const attractors = order.map((id) => {
  const s = states.get(id)!;
  const rules: Record<string, { n: number; phase: number[]; L0: Record<number, number>; first: string }> = {};
  for (const [rule, m] of per) { const a = m.get(id); if (a) rules[rule] = a; }
  return { n: num.get(id)!, id, p: s.p, total: all.get(id)!, states: s.keys.map((key, i) => ({ hash: s.cycle[i], crossings: crossings(key), key })), rules };
});

const combos: Record<string, Record<string, [number | null, number | null, number | null]>> = {};
const bigs: string[] = [];
for (const rule of per.keys()) {
  const { total } = totals[rule];
  if (total <= LIST_ALL) {
    const c: Record<string, [number | null, number | null, number | null]> = {};
    for (const [combo, L0, , id, phase] of lines(rule)) c[combo] = [id === null ? null : num.get(id)!, L0, phase];
    combos[rule] = c;
    continue;
  }
  bigs.push(rule);
  const counts = comboOptionCounts('hex', [...rule].map(Number)).map((x) => Math.max(1, x));
  const chunks = new Map<string, DataView>();
  for (const [combo, L0, , id, phase] of lines(rule)) {
    const { chunk, at, size } = chunkOf(combo, counts);
    let v = chunks.get(chunk);
    if (!v) {
      chunks.set(chunk, (v = new DataView(new ArrayBuffer(size * 4))));
      for (let i = 0; i < size; i++) { v.setUint16(4 * i, 65535, true); v.setUint8(4 * i + 2, 255); }
    }
    v.setUint16(4 * at, id === null ? 65535 : num.get(id)!, true);
    v.setUint8(4 * at + 2, L0 ?? 255);
    v.setUint8(4 * at + 3, phase ?? 0);
  }
  const sub = resolve(outDir, rule);
  mkdirSync(sub, { recursive: true });
  for (const [chunk, v] of chunks) writeFileSync(resolve(sub, `${chunk}.bin.gz`), gzipSync(new Uint8Array(v.buffer), { level: 9 }));
  console.log(`${rule}: ${chunks.size} chunks`);
}

const rules = [...per.keys()].map((rule) => ({
  rule, ...totals[rule], packed: bigs.includes(rule),
  counts: comboOptionCounts('hex', [...rule].map(Number)).map((x) => Math.max(1, x)),
  attractors: Object.fromEntries([...per.get(rule)!].sort((a, b) => b[1].n - a[1].n).map(([id, a]) => [num.get(id)!, a.n])),
  stops: Object.fromEntries(Object.entries(stops[rule]).map(([k, v]) => [k, { n: v.length, combos: v.slice(0, 50) }])),
}));
writeFileSync(resolve(outDir, 'index.json'), JSON.stringify({ rules, attractors, combos }));
for (const r of rules) console.log(`${r.rule}: ${r.swept} of ${r.total}; ${Object.keys(r.attractors).length} attractors ${JSON.stringify(Object.entries(r.attractors).slice(0, 12))}; did not repeat ${JSON.stringify(Object.fromEntries(Object.entries(r.stops).map(([k, v]) => [k, v.n])))}`);
console.log(`${attractors.length} attractors in all`);
for (const a of attractors.slice(0, 40)) console.log(`#${a.n} ${a.id} p=${a.p} crossings ${a.states.map((s) => s.crossings).join('/')} total ${a.total} ${Object.entries(a.rules).map(([r, x]) => `${r}:${x.n}`).join(' ')}`);
