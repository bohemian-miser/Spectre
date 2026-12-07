/**
 * Every hexagon combination on the Classifications page (the `hex` blocks of
 * public/data/classifications/meta.json), classified by whether its
 * metatiles repeat level after level (`classify` in
 * src/pages/repeating/classify.ts). For each combination that does, the
 * metatiles of one period are kept for the page's thumbnails.
 *
 * Usage: vite-node repeating-sweep.ts [out.json]
 * Default output: public/data/repeating/repeating.json
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HEX_TYPES, comboDigitsFromIndex, comboOptionCounts } from '../src/core';
import { Metatiles, classify } from '../src/pages/repeating/classify';
import { backToTiles, type RepeatingData, type RepeatingRow, type RepeatingRule } from '../src/pages/repeating/data';

const here = dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] ?? resolve(here, '../public/data/repeating/repeating.json');
const meta = JSON.parse(readFileSync(resolve(here, '../public/data/classifications/meta.json'), 'utf8')) as { blocks: { family: string; rule: string }[] };
const rules = meta.blocks.filter((b) => b.family === 'hex').map((b) => b.rule);

const MIN_DEPTH = 10;
const SPANS = 3;
const MAX_DEPTH = 30;
const t0 = Date.now();
const blocks: RepeatingRule[] = [];
for (const rule of rules) {
  const subset = [...rule].map(Number);
  const counts = comboOptionCounts('hex', subset);
  const total = counts.reduce((a, b) => a * b, 1);
  const rows: RepeatingRow[] = [];
  for (let i = 0; i < total; i++) {
    const combo = comboDigitsFromIndex(counts, i).map((d) => d.toString(36)).join('');
    const v = classify(subset, combo, { minDepth: MIN_DEPTH, maxDepth: MAX_DEPTH, spans: SPANS });
    const row: RepeatingRow = { combo, checked: v.checked, crossings: v.crossings[v.checked], same: v.same, mirror: v.mirror, clusterS: v.clusterS };
    const top = Math.max(...[v.same, v.mirror].map((x) => (x ? x.s + x.p - 1 : -1)));
    if (top >= 0) {
      const m = new Metatiles(subset, combo);
      row.levels = Array.from({ length: top + 1 }, (_, L) => ({
        level: L,
        types: HEX_TYPES.map((T) => ({ perEdge: [...m.perEdge(L, T)], lines: m.lines(L, T) })),
      }));
    }
    rows.push(row);
  }
  blocks.push({ rule, total, rows });
  const n = (f: (r: RepeatingRow) => boolean) => rows.filter(f).length;
  process.stdout.write(`${rule}: same ${n((r) => !!r.same)}, back to tiles ${n((r) => backToTiles(r.same))}; mirror ${n((r) => !!r.mirror)}, back ${n((r) => backToTiles(r.mirror))}; of ${total} (${((Date.now() - t0) / 1000).toFixed(1)} s)\n`);
}
const data: RepeatingData = { minDepth: MIN_DEPTH, maxDepth: MAX_DEPTH, spans: SPANS, rules: blocks };
writeFileSync(out, `${JSON.stringify(data)}\n`);
console.log(`wrote ${out}`);
