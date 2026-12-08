/**
 * Writes the depoke numbers (src/lib/hierarchy/depokeReport.ts) of the
 * combinations given, or of every combination of a rule, as JSON lines: the
 * fixture src/lib/hierarchy/__tests__/depoke.jsonl is made of them.
 *
 *   NODE_OPTIONS=--max-old-space-size=2500 node_modules/.bin/vite-node circuit-classes/depoke-report.ts -- out.jsonl 8 258:001010110 128:010100000
 *   NODE_OPTIONS=--max-old-space-size=2500 node_modules/.bin/vite-node circuit-classes/depoke-report.ts -- out.jsonl 7 258:all
 */
import { appendFileSync } from 'node:fs';
import { comboDigitsFromIndex, comboOptionCounts } from '../src/core';
import { depokeRow } from '../src/lib/hierarchy/depokeReport';

const [out, top, ...which] = process.argv.slice(2).filter((a) => a !== '--');
for (const w of which) {
  const [rule, c] = w.split(':');
  const counts = comboOptionCounts('hex', [...rule].map(Number));
  const combos = c === 'all' ? Array.from({ length: counts.reduce((a, b) => a * b, 1) }, (_, i) => comboDigitsFromIndex(counts, i).join('')) : [c];
  for (const combo of combos) {
    const row = depokeRow(rule, combo, Number(top));
    appendFileSync(out, JSON.stringify(row) + '\n');
    console.log(`${rule} ${combo}: full ${row.levels.map((l) => l.full).join(' ')}; depoked ${row.levels.map((l) => l.depoked).join(' ')}`);
  }
}
