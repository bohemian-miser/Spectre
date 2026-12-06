/**
 * Routing matrices over every combination of a rule: per combination, how
 * many of the 54 (type, entry edge) rows of the level-2 routing match the
 * tile's own chords, among the edges a strand crosses too, the same four levels
 * up, and whether the level-2 routing squared is the level-4 routing (`src/pages/routing/routing.ts`).
 *
 *   NODE_OPTIONS=--max-old-space-size=2500 node_modules/.bin/vite-node circuit-classes/routing-sweep.ts -- 023468
 *
 * Writes public/data/routing/<rule>.json.
 */
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { run } from '../src/pages/period/period';
import { summarise } from '../src/pages/routing/routing';

const rule = process.argv.slice(2).filter((a) => a !== '--')[0] ?? '023468';
const dataDir = new URL(`./data/foundations/hex-${rule}/`, import.meta.url).pathname;
const combos = readdirSync(dataDir).filter((f) => /^\d+\.json$/.test(f)).map((f) => f.slice(0, -5)).sort();
const rows = combos.map((combo) => {
  const states = run([...rule].map(Number), [...combo].map(Number), 4).states;
  return { combo, ...summarise(states) };
});
const outDir = new URL('../public/data/routing/', import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });
writeFileSync(`${outDir}${rule}.json`, JSON.stringify({ rule, combos: rows }));
const by = new Map<string, number>();
for (const r of rows) { const k = `${r.crossedSame}/${r.crossed}`; by.set(k, (by.get(k) ?? 0) + 1); }
console.log(`${rows.length} combinations`);
console.log([...by].sort().map(([k, n]) => `${k}: ${n}`).join('\n'));
console.log(`square is level 4: ${rows.filter((r) => r.squareIsLevel4).length}; not: ${rows.filter((r) => r.squareIsLevel4 === false).length}; unknown: ${rows.filter((r) => r.squareIsLevel4 === null).length}`);
const sq = new Map<number, number>();
for (const r of rows) if (r.squareRows !== null) sq.set(r.squareRows, (sq.get(r.squareRows) ?? 0) + 1);
console.log('square rows agreeing with level 4:', [...sq].sort((a, b) => a[0] - b[0]).map(([k, n]) => `${k}: ${n}`).join(', '));
const s4 = new Map<number, number>();
for (const r of rows) if (r.crossedSame4 !== null) s4.set(r.crossedSame4, (s4.get(r.crossedSame4) ?? 0) + 1);
console.log('level 4 same as tile:', [...s4].sort((a, b) => a[0] - b[0]).map(([k, n]) => `${k}: ${n}`).join(', '));
console.log(`all 54 rows match: ${rows.filter((r) => r.rows === 54).length}`);
