/**
 * Summary of the residual scan (`no-monsters-machine.ts`): per combination,
 * the distinct residuals at piece levels 3 to 6 (each with at least three
 * levels above it in a level-9 build), and how they compare two levels
 * apart. Bounded counts that repeat every other level are what a finite
 * machine of period 2 gives; counts that grow 4.24 times a level, as the
 * pieces do, would rule it out.
 *
 * Writes web/public/data/foundations/hex-023468/machine.json and prints a
 * markdown summary.
 *
 * Usage: vite-node circuit-classes/no-monsters-machine-summary.ts -- [in.jsonl]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p: string): string => fileURLToPath(new URL(p, import.meta.url));
const input = process.argv.slice(2).filter((a) => a !== '--')[0] ?? here('./data/no-monsters/machine-K9.jsonl');
const lines = readFileSync(input, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as { combo: string; K: number; distinct: Record<string, number> });

const rows = lines.map((l) => {
  const d = (m: number): number => l.distinct[String(m)] ?? 0;
  const deep = [3, 4, 5, 6].map(d);
  return {
    combo: l.combo,
    K: l.K,
    distinct: Array.from({ length: l.K }, (_, i) => d(i + 1)),
    deepMax: Math.max(...deep),
    /** Largest ratio between a level and the level two below it, among 5/3 and 6/4. */
    growth2: Math.max(d(5) / d(3), d(6) / d(4)),
    /** Levels 5, 6 equal to levels 3, 4. */
    period2: d(5) === d(3) && d(6) === d(4),
  };
});
rows.sort((a, b) => a.combo.localeCompare(b.combo));
writeFileSync(here('../public/data/foundations/hex-023468/machine.json'), JSON.stringify({ rule: '023468', K: rows[0]?.K, note: 'distinct residuals per piece level, top supertile at level K', rows }, null, 1) + '\n');

const piecesGrowth2 = (2 + Math.sqrt(5)) ** 2;
const bins = [1.1, 1.25, 1.5, 2, 4, Infinity];
const out: string[] = [`${rows.length} combinations, top supertile at level ${rows[0]?.K}. Pieces grow ${piecesGrowth2.toFixed(2)} times every two levels.`, ''];
out.push('| largest distinct-residual ratio two levels apart (5/3, 6/4) | combinations |', '|---|---|');
let lo = 0;
for (const b of bins) {
  const n = rows.filter((r) => r.growth2 >= lo && r.growth2 < b).length;
  out.push(`| ${lo.toFixed(2)} to ${b === Infinity ? '∞' : b.toFixed(2)} | ${n} |`);
  lo = b;
}
out.push('', `Levels 5 and 6 equal to levels 3 and 4 exactly: ${rows.filter((r) => r.period2).length}.`);
out.push(`Most distinct residuals at levels 3 to 6: min ${Math.min(...rows.map((r) => r.deepMax))}, max ${Math.max(...rows.map((r) => r.deepMax))}.`, '');
out.push('Largest ratios:', '', '| combination | distinct residuals, levels 1 up | ratio |', '|---|---|---|');
for (const r of [...rows].sort((a, b) => b.growth2 - a.growth2).slice(0, 12)) out.push(`| ${r.combo} | ${r.distinct.join(' ')} | ${r.growth2.toFixed(2)} |`);
console.log(out.join('\n'));
