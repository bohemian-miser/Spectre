/**
 * Routing matrices over every combination of a rule: per combination, how
 * many of the edges a strand crosses lead to the same edge as in the tile two
 * and four levels up, and how many rows of the two-level routing, run through
 * the pieces of a level-4 supertile, match the real strand four levels up
 * (`src/pages/routing/routing.ts`).
 *
 *   NODE_OPTIONS=--max-old-space-size=2500 node_modules/.bin/vite-node circuit-classes/routing-sweep.ts -- 023468
 *
 * Writes public/data/routing/<rule>.json.
 */
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { run } from '../src/pages/period/period';
import { summarise } from '../src/pages/routing/routing';

const rule = process.argv.slice(2).filter((a) => a !== '--')[0] ?? '023468';
const subset = [...rule].map(Number);
const dataDir = new URL(`./data/foundations/hex-${rule}/`, import.meta.url).pathname;
const combos = readdirSync(dataDir).filter((f) => /^\d+\.json$/.test(f)).map((f) => f.slice(0, -5)).sort();
const rows = combos.map((combo) => ({ combo, ...summarise(run(subset, [...combo].map(Number), 4).states, subset) }));
const outDir = new URL('../public/data/routing/', import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });
writeFileSync(`${outDir}${rule}.json`, JSON.stringify({ rule, combos: rows }));
const dist = (pick: (r: (typeof rows)[number]) => number | null) => {
  const by = new Map<number, number>();
  for (const r of rows) { const x = pick(r); if (x !== null) by.set(x, (by.get(x) ?? 0) + 1); }
  return [...by].sort((a, b) => a[0] - b[0]).map(([k, n]) => `${k}: ${n}`).join(', ');
};
console.log(`${rows.length} combinations, ${rows[0].crossed} crossed edges each`);
console.log('two levels up, same edge as the tile:', dist((r) => r.crossedSame));
console.log('four levels up, same edge as the tile:', dist((r) => r.crossedSame4));
console.log('run through the pieces, same as four levels up:', dist((r) => r.composeSame));
console.log(`composes in every row: ${rows.filter((r) => r.composeSame === r.crossed).length}`);
