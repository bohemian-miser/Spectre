/**
 * Gather the stability sweep (`stability-sweep.ts`) for the Stability page.
 *
 *   node node_modules/.bin/vite-node circuit-classes/stability-index.ts
 *
 * Reads `circuit-classes/data/stability/<rule>/*.jsonl` and writes
 * `public/data/stability/`:
 *
 *  - `index.json`: per rule its counts (combinations, swept, each outcome,
 *    each (L0, p), with corner-loops, commutation checked and failed), and
 *    one row per listed combination with the small fields (`columns`);
 *  - `<rule>.json`: the listed combinations' levels, loaded when a row is
 *    opened.
 *
 * Every combination of a rule of up to 10,000 is listed. Of a larger rule:
 * those that do not repeat, whose checks failed, whose commutation was
 * checked (a fixed sample), and those with the rule's two largest L0.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { comboCount } from '../src/pages/foundations/liveAnalysis';

type Level = [number, number, number, number, Record<string, number>];
interface Row {
  combo: string; outcome: 'stable' | 'unstable' | 'undecided'; start: number | null; period: number | null; stop: string;
  levels: Level[]; catalogue: number | null; fates: [number, number, number] | null; commute: number; failed: number | null; order?: number | null;
}

const RULES = ['15', '128', '258', '01346', '03456', '023468', '01234568'];
const LIST_ALL = 10000;
const here = import.meta.dirname ?? __dirname;
const inDir = resolve(here, 'data/stability');
const outDir = resolve(here, '../public/data/stability');
mkdirSync(outDir, { recursive: true });

export const COLUMNS = ['rule', 'combo', 'outcome', 'L0', 'p', 'crossings', 'cornerLoops', 'catalogue', 'always', 'never', 'depends', 'commute', 'checks', 'levels'] as const;

const index: { columns: readonly string[]; rules: unknown[]; rows: unknown[][] } = { columns: COLUMNS, rules: [], rows: [] };
for (const rule of RULES) {
  const dir = resolve(inDir, rule);
  if (!existsSync(dir)) { console.log(`${rule}: no shards`); continue; }
  const meta = JSON.parse(readFileSync(resolve(dir, 'meta.json'), 'utf8')) as Record<string, number>;
  const rows: Row[] = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.jsonl')).sort()) {
    for (const line of readFileSync(resolve(dir, f), 'utf8').split('\n')) if (line) rows.push(JSON.parse(line) as Row);
  }
  rows.sort((a, b) => (a.combo < b.combo ? -1 : 1));
  const total = comboCount(rule);
  const outcomes: Record<string, number> = { stable: 0, unstable: 0, undecided: 0 };
  const periods: Record<string, number> = {};
  let loops = 0, checked = 0, failed = 0, order = 0, maxStart = 0;
  const loopsOf = (r: Row): number => Math.max(...r.levels.map((l) => l[1]));
  const bad = (r: Row): boolean => r.failed !== null || (r.order ?? null) !== null;
  for (const r of rows) {
    outcomes[r.outcome]++;
    if (r.start !== null) { periods[`${r.start},${r.period}`] = (periods[`${r.start},${r.period}`] ?? 0) + 1; maxStart = Math.max(maxStart, r.start); }
    if (loopsOf(r) > 0) loops++;
    if (r.commute >= 0) checked++;
    if (r.failed !== null) failed++;
    if ((r.order ?? null) !== null) order++;
  }
  const listed = rows.filter((r) => total <= LIST_ALL || r.outcome !== 'stable' || bad(r) || r.commute >= 0 || (r.start ?? 0) >= maxStart - 1);
  const detail: Record<string, { stop: string; levels: Level[] }> = {};
  for (const r of listed) {
    const last = r.levels[r.levels.length - 1];
    // checks: '' when every check run passed, else what failed
    const checks = [r.failed !== null ? `commutation fails at ${r.failed}` : '', (r.order ?? null) !== null ? `order differs at ${r.order}` : ''].filter(Boolean).join('; ');
    index.rows.push([rule, r.combo, r.outcome, r.start, r.period, last[0], loopsOf(r), r.catalogue, r.fates?.[0] ?? null, r.fates?.[1] ?? null, r.fates?.[2] ?? null, r.commute, checks, r.levels.length]);
    detail[r.combo] = { stop: r.stop, levels: r.levels };
  }
  writeFileSync(resolve(outDir, `${rule}.json`), JSON.stringify(detail));
  index.rules.push({ rule, total, swept: rows.length, listed: listed.length, ...meta, outcomes, periods, cornerLoops: loops, commuteChecked: checked, commuteFailed: failed, orderDiffers: order });
  console.log(`${rule}: ${rows.length} of ${total} swept; ${JSON.stringify(outcomes)}; (L0,p) ${JSON.stringify(periods)}; corner-loops in ${loops}; commutation checked ${checked}, failed ${failed}; other order differs ${order}; ${listed.length} listed`);
}
writeFileSync(resolve(outDir, 'index.json'), JSON.stringify(index));
