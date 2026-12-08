/**
 * Writes the corner numbers (src/lib/hierarchy/cornersReport.ts) of the
 * combinations given, or of every combination of a rule, as JSON lines: the
 * fixture src/lib/hierarchy/__tests__/corners.jsonl is made of them.
 *
 *   node_modules/.bin/vite-node circuit-classes/corners-report.ts -- out.jsonl <top> <fullTop> 023468:110000001 258:all
 *
 * Levels 0 to <top> are built from below; the full metatiles of levels 0 to
 * <fullTop> are reduced directly and compared.
 */
import { appendFileSync } from 'node:fs';
import { comboDigitsFromIndex, comboOptionCounts } from '../src/core';
import { cornersRow } from '../src/lib/hierarchy/cornersReport';

const [out, top, fullTop, ...which] = process.argv.slice(2).filter((a) => a !== '--');
for (const w of which) {
  const [rule, c] = w.split(':');
  const counts = comboOptionCounts('hex', [...rule].map(Number));
  const combos = c === 'all' ? Array.from({ length: counts.reduce((a, b) => a * b, 1) }, (_, i) => comboDigitsFromIndex(counts, i).join('')) : [c];
  for (const combo of combos) {
    const row = cornersRow(rule, combo, Number(top), Number(fullTop));
    appendFileSync(out, JSON.stringify(row) + '\n');
    const rep = (r: typeof row.repeat.depoked): string => (r ? `${r.length} from ${r.start}` : 'none');
    console.log(`${rule} ${combo}: repeat depoked ${rep(row.repeat.depoked)}, circles ${rep(row.repeat.circles)}, rings ${rep(row.repeat.rings)}; from full ${row.levels.every((l) => l.circles.fromFull !== false && l.rings.fromFull !== false)}`);
  }
}
