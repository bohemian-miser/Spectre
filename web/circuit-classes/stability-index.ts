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

/** [crossings, corner-loops, kept circles, facing turns, corner circles taken off, circuits, {tiles: circuits}] */
type Level = [number, number, number, number, number, number, Record<string, number>];
interface Row {
  combo: string; outcome: 'stable' | 'unstable' | 'undecided'; start: number | null; period: number | null; stop: string;
  levels: Level[]; catalogue: number | null; fates: [number, number, number, number] | null; cycles: [boolean, boolean] | null;
  verify: 'pass' | 'neighbour' | 'fail' | null; commute: number; failed: number | null; guards: [number | null, number | null, number | null]; guardsTo: number;
}

/** Infinite strands (FORMAL.md, D2.2 to D2.4): shown by a line that closes on no chain or a growing cycle without hops; none when there is no growing cycle; open otherwise. */
const infinite = (r: Row): 'yes' | 'no' | 'open' | null => !r.cycles || !r.fates ? null : r.fates[1] > 0 || r.cycles[1] ? 'yes' : !r.cycles[0] ? 'no' : 'open';

const RULES = ['15', '128', '258', '01346', '03456', '023468', '01234568'];
const LIST_ALL = 10000;
const here = import.meta.dirname ?? __dirname;
const inDir = resolve(here, 'data/stability');
const outDir = resolve(here, '../public/data/stability');
mkdirSync(outDir, { recursive: true });

export const COLUMNS = ['rule', 'combo', 'outcome', 'L0', 'p', 'crossings', 'cornerLoops', 'keptCircles', 'facingTurns', 'catalogue', 'verify', 'always', 'never', 'depends', 'dependsGrowing', 'infinite', 'commute', 'guardsTo', 'checks', 'levels'] as const;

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
  const most = (r: Row, k: number): number => Math.max(...r.levels.map((l) => l[k] as number));
  const loopsOf = (r: Row): number => most(r, 1);
  const bad = (r: Row): boolean => r.failed !== null || r.guards.some((g) => g !== null) || r.verify === 'fail';
  const verifies: Record<string, number> = { pass: 0, neighbour: 0, fail: 0 };
  const strands: Record<string, number> = { yes: 0, no: 0, open: 0 };
  for (const r of rows) {
    outcomes[r.outcome]++;
    if (r.start !== null) { periods[`${r.start},${r.period}`] = (periods[`${r.start},${r.period}`] ?? 0) + 1; maxStart = Math.max(maxStart, r.start); }
    if (loopsOf(r) > 0) loops++;
    if (r.commute >= 0) checked++;
    if (r.failed !== null) failed++;
    if (r.guards.some((g) => g !== null)) order++;
    if (r.verify) verifies[r.verify]++;
    const inf = infinite(r);
    if (inf) strands[inf]++;
  }
  const listed = rows.filter((r) => total <= LIST_ALL || r.outcome !== 'stable' || bad(r) || r.commute >= 0 || (r.start ?? 0) >= maxStart - 1);
  const detail: Record<string, { stop: string; levels: Level[] }> = {};
  for (const r of listed) {
    const last = r.levels[r.levels.length - 1];
    // checks: '' when every check run passed, else what failed
    const [order, single, circles] = r.guards;
    const checks = [
      r.failed !== null ? `full metatiles reduced differ at ${r.failed}` : '',
      order !== null ? `other order differs at ${order}` : '',
      single !== null ? `one move at a time differs at ${single}` : '',
      circles !== null ? `circles first differs at ${circles}` : '',
      r.verify === 'fail' ? 'catalogue does not verify' : '',
    ].filter(Boolean).join('; ');
    index.rows.push([rule, r.combo, r.outcome, r.start, r.period, last[0], loopsOf(r), most(r, 2), most(r, 3), r.catalogue, r.verify, r.fates?.[0] ?? null, r.fates?.[1] ?? null, r.fates?.[2] ?? null, r.fates?.[3] ?? null, infinite(r), r.commute, r.guardsTo, checks, r.levels.length]);
    detail[r.combo] = { stop: r.stop, levels: r.levels };
  }
  writeFileSync(resolve(outDir, `${rule}.json`), JSON.stringify(detail));
  index.rules.push({ rule, total, swept: rows.length, listed: listed.length, ...meta, outcomes, periods, cornerLoops: loops, commuteChecked: checked, commuteFailed: failed, orderDiffers: order, verify: verifies, infinite: strands });
  console.log(`${rule}: ${rows.length} of ${total} swept; ${JSON.stringify(outcomes)}; (L0,p) ${JSON.stringify(periods)}; corner-loops in ${loops}; commutation checked ${checked}, failed ${failed}; guards differ ${order}; verify ${JSON.stringify(verifies)}; infinite strands ${JSON.stringify(strands)}; ${listed.length} listed`);
}
writeFileSync(resolve(outDir, 'index.json'), JSON.stringify(index));
