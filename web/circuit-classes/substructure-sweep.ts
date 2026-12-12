/**
 * Every hexagon combination on the Classifications page (the `hex` blocks of
 * public/data/classifications/meta.json): its line families level by level
 * and the families that recur (`Substructures` in
 * src/pages/metaExplorer/substructure.ts).
 *
 * Usage: vite-node substructure-sweep.ts [top] [out.json] [rows.jsonl]
 * Defaults: level 8, public/data/repeating-substructures/substructures.json.
 * The file keeps tiles only for families whose lines get longer (`slimRow`).
 * With rows.jsonl, each combination's full row is appended there as it finishes
 * and rows already there are not computed again. To split the work, run
 * parts with RULES=a,b (only those rules), BACKWARDS=1 (each rule's
 * combinations last to first) or SHARD=k/n (every n-th combination from the
 * k-th; writes no out.json), each into its own rows file; then join the rows
 * files and run once more on the joined file.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HEX_TYPES, comboDigitsFromIndex, comboOptionCounts } from '../src/core';
import { slimRow, substructureRow, type SubstructureData, type SubstructureRow, type SubstructureRule } from '../src/pages/metaExplorer/substructureData';

const here = dirname(fileURLToPath(import.meta.url));
const top = Number(process.argv[2] ?? 8);
const out = process.argv[3] ?? resolve(here, '../public/data/repeating-substructures/substructures.json');
const log = process.argv[4];
const meta = JSON.parse(readFileSync(resolve(here, '../public/data/classifications/meta.json'), 'utf8')) as { blocks: { family: string; rule: string }[] };
const only = process.env.RULES?.split(',');
const rules = meta.blocks.filter((b) => b.family === 'hex').map((b) => b.rule).filter((r) => !only || only.includes(r));

const [shard, shards] = (process.env.SHARD ?? '0/1').split('/').map(Number);
const backwards = !!process.env.BACKWARDS;
let index = 0;

const done = new Map<string, SubstructureRow>();
if (log && existsSync(log)) {
  for (const line of readFileSync(log, 'utf8').split('\n')) {
    if (!line) continue;
    const { rule, row } = JSON.parse(line) as { rule: string; row: SubstructureRow };
    done.set(`${rule}.${row.combo}`, row);
  }
}

const t0 = Date.now();
const blocks: SubstructureRule[] = [];
for (const rule of rules) {
  const subset = [...rule].map(Number);
  const counts = comboOptionCounts('hex', subset);
  const total = counts.reduce((a, b) => a * b, 1);
  const byIndex: (SubstructureRow | undefined)[] = new Array(total);
  for (let k = 0; k < total; k++) {
    const i = backwards ? total - 1 - k : k;
    const combo = comboDigitsFromIndex(counts, i).map((d) => d.toString(36)).join('');
    let row = done.get(`${rule}.${combo}`);
    if (!row && index++ % shards !== shard) continue;
    if (!row) {
      row = substructureRow(subset, combo, top);
      if (log) appendFileSync(log, `${JSON.stringify({ rule, row })}\n`);
    }
    byIndex[i] = row;
  }
  const rows = byIndex.filter((r): r is SubstructureRow => !!r);
  blocks.push({ rule, total, rows: rows.map(slimRow) });
  const n = (f: (r: SubstructureRow) => boolean) => rows.filter(f).length;
  process.stdout.write(`${rule}: ${n((r) => r.recurring.length > 0)} of ${total} have a recurring family; ${n((r) => r.recurring.some((x) => x.growth > 1))} have one whose lines get longer (${((Date.now() - t0) / 1000).toFixed(1)} s)\n`);
}
if (shards > 1 || only) process.exit(0);
const data: SubstructureData = { top, types: [...HEX_TYPES], rules: blocks };
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(data)}\n`);
console.log(`wrote ${out}`);
