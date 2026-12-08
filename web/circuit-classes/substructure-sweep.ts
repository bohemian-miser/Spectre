/**
 * Every hexagon combination on the Classifications page (the `hex` blocks of
 * public/data/classifications/meta.json): its line families level by level
 * and the families that recur (`Substructures` in
 * src/pages/metaExplorer/substructure.ts).
 *
 * Usage: vite-node substructure-sweep.ts [top] [out.json] [rows.jsonl]
 * Defaults: level 8, public/data/repeating-substructures/substructures.json.
 * With rows.jsonl, each combination's row is appended there as it finishes
 * and rows already there are not computed again. SHARD=k/n computes only
 * every n-th combination, from the k-th, into rows.jsonl and writes no
 * out.json; run the shards, join their rows files, and run once more on the
 * joined file.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HEX_TYPES, comboDigitsFromIndex, comboOptionCounts } from '../src/core';
import { Substructures, linesOf, sizes } from '../src/pages/metaExplorer/substructure';
import type { SubstructureData, SubstructureRow, SubstructureRule } from '../src/pages/metaExplorer/substructureData';

const here = dirname(fileURLToPath(import.meta.url));
const top = Number(process.argv[2] ?? 8);
const out = process.argv[3] ?? resolve(here, '../public/data/repeating-substructures/substructures.json');
const log = process.argv[4];
const meta = JSON.parse(readFileSync(resolve(here, '../public/data/classifications/meta.json'), 'utf8')) as { blocks: { family: string; rule: string }[] };
const rules = meta.blocks.filter((b) => b.family === 'hex').map((b) => b.rule);

const [shard, shards] = (process.env.SHARD ?? '0/1').split('/').map(Number);
let index = 0;

const done = new Map<string, SubstructureRow>();
if (log && existsSync(log)) {
  for (const line of readFileSync(log, 'utf8').split('\n')) {
    if (!line) continue;
    const { rule, row } = JSON.parse(line) as { rule: string; row: SubstructureRow };
    done.set(`${rule}.${row.combo}`, row);
  }
}

function rowOf(subset: readonly number[], combo: string): SubstructureRow {
  const s = new Substructures(subset, combo);
  const families: number[] = [], lines: number[] = [], largest: number[] = [];
  for (let L = 0; L <= top; L++) {
    const f = s.families(L);
    families.push(f.count);
    lines.push(f.lines.reduce((a, b) => a + b, 0));
    largest.push(f.lines.reduce((a, b) => Math.max(a, b), 0));
  }
  const recurring = s.recurring(top).map((r) => ({
    period: r.period,
    firstLevel: r.firstLevel,
    sizes: r.tiles.map(sizes),
    tiles: r.tiles.map((t) => HEX_TYPES.map((T, i) => ({ perEdge: [...t[T].perEdge], lines: linesOf(t)[i] }))),
    where: s.positions(r.firstLevel, r.family),
    count: r.at.map((a) => a.length),
    whole: r.whole,
    copies: r.copies,
    settles: r.settles,
    growth: r.growth,
    interleaved: r.interleaved,
    partial: r.partial,
  }));
  return { combo, families, lines, largest, recurring };
}

const t0 = Date.now();
const blocks: SubstructureRule[] = [];
for (const rule of rules) {
  const subset = [...rule].map(Number);
  const counts = comboOptionCounts('hex', subset);
  const total = counts.reduce((a, b) => a * b, 1);
  const rows: SubstructureRow[] = [];
  for (let i = 0; i < total; i++) {
    const combo = comboDigitsFromIndex(counts, i).map((d) => d.toString(36)).join('');
    let row = done.get(`${rule}.${combo}`);
    if (!row && index++ % shards !== shard) continue;
    if (!row) {
      row = rowOf(subset, combo);
      if (log) appendFileSync(log, `${JSON.stringify({ rule, row })}\n`);
    }
    rows.push(row);
  }
  blocks.push({ rule, total, rows });
  const n = (f: (r: SubstructureRow) => boolean) => rows.filter(f).length;
  process.stdout.write(`${rule}: ${n((r) => r.recurring.length > 0)} of ${total} have a recurring family; ${n((r) => r.recurring.some((x) => x.growth > 1))} have one whose lines get longer (${((Date.now() - t0) / 1000).toFixed(1)} s)\n`);
}
if (shards > 1) process.exit(0);
const data: SubstructureData = { top, types: [...HEX_TYPES], rules: blocks };
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(data)}\n`);
console.log(`wrote ${out}`);
