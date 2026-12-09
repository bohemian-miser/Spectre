/**
 * Gather the stability sweep (`stability-sweep.ts`) for the Stability page.
 *
 *   node node_modules/.bin/vite-node circuit-classes/stability-index.ts
 *
 * Reads `circuit-classes/data/stability/<rule>/*.jsonl` and writes
 * `public/data/stability/`:
 *
 *  - `index.json`: per rule its counts (combinations, swept, each outcome,
 *    each (L0, p), corner-loops, commutation checked and failed, catalogue
 *    checks, infinite strands), and one row per listed combination with the
 *    small fields (`columns`);
 *  - `<rule>.json`: the listed combinations' levels, loaded when a row is
 *    opened;
 *  - for a rule of more than 10,000 combinations, `<rule>/<d0><d1>.bin.gz`:
 *    every combination as one fixed-width record (`src/pages/stability/packed.ts`),
 *    chunked by the first two digits, and `<rule>/summary.json`.
 *
 * Every combination of a rule of up to 10,000 is listed. Of a larger rule:
 * those that do not repeat, whose checks failed, whose commutation was
 * checked (a fixed sample), and those with the rule's two largest L0.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { comboOptionCounts } from '../src/core';
import { comboCount } from '../src/pages/foundations/liveAnalysis';
import { RECORD, chunkOf, packRecord, type Packed } from '../src/pages/stability/packed';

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

export const COLUMNS = ['rule', 'combo', 'outcome', 'L0', 'p', 'crossings', 'cornerLoops', 'loopsAbove0', 'keptCircles', 'facingTurns', 'catalogue', 'verify', 'always', 'never', 'depends', 'dependsGrowing', 'infinite', 'commute', 'guardsTo', 'checks', 'levels'] as const;

const most = (r: Row, k: number, from = 0): number => Math.max(0, ...r.levels.slice(from).map((l) => l[k] as number));
const bad = (r: Row): boolean => r.failed !== null || r.guards.some((g) => g !== null) || r.verify === 'fail';
const loopLevels = (r: Row): number[] => r.levels.flatMap((l, i) => (l[1] > 0 ? [i] : []));

/** Each row of a rule's shards, read a file at a time. */
function* rowsOf(dir: string): Generator<Row> {
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.jsonl')).sort()) {
    for (const line of readFileSync(resolve(dir, f), 'utf8').split('\n')) if (line) yield JSON.parse(line) as Row;
  }
}

const index: { columns: readonly string[]; rules: unknown[]; rows: unknown[][] } = { columns: COLUMNS, rules: [], rows: [] };
for (const rule of RULES) {
  const dir = resolve(inDir, rule);
  if (!existsSync(dir)) { console.log(`${rule}: no shards`); continue; }
  const meta = JSON.parse(readFileSync(resolve(dir, 'meta.json'), 'utf8')) as Record<string, number>;
  const total = comboCount(rule);
  const counts = comboOptionCounts('hex', [...rule].map(Number)).map((c) => Math.max(1, c));
  const packed = total > LIST_ALL;
  const chunks = new Map<string, DataView>();
  let swept = 0, checked = 0, failed = 0, order = 0, maxStart = 0;
  const outcomes: Record<string, number> = { stable: 0, unstable: 0, undecided: 0 };
  const periods: Record<string, number> = {};
  const verifies: Record<string, number> = { pass: 0, neighbour: 0, fail: 0 };
  const strands: Record<string, number> = { yes: 0, no: 0, open: 0 };
  /** Combinations with a corner-loop at some level, at a level above 0, at level 0 only, and in the repeating levels. */
  const loops = { any: 0, above0: 0, only0: 0, inCycle: 0 };
  for (const r of rowsOf(dir)) {
    swept++;
    outcomes[r.outcome]++;
    if (r.start !== null) { periods[`${r.start},${r.period}`] = (periods[`${r.start},${r.period}`] ?? 0) + 1; maxStart = Math.max(maxStart, r.start); }
    const ll = loopLevels(r);
    if (ll.length) loops.any++;
    if (ll.some((l) => l >= 1)) loops.above0++;
    else if (ll.length) loops.only0++;
    if (r.start !== null && ll.some((l) => l >= r.start! && l < r.start! + r.period!)) loops.inCycle++;
    if (r.commute >= 0) checked++;
    if (r.failed !== null) failed++;
    if (r.guards.some((g) => g !== null)) order++;
    if (r.verify) verifies[r.verify]++;
    const inf = infinite(r);
    if (inf) strands[inf]++;
    if (packed) {
      const { chunk, at, size } = chunkOf(r.combo, counts);
      let v = chunks.get(chunk);
      if (!v) chunks.set(chunk, (v = new DataView(new ArrayBuffer(size * RECORD))));
      const x: Packed = {
        L0: r.start, p: r.period, verify: r.verify, infinite: inf, failed: bad(r), commute: r.commute, loopLevels: ll,
        crossings: r.levels[r.levels.length - 1][0], catalogue: r.catalogue,
        always: r.fates?.[0] ?? null, never: r.fates?.[1] ?? null, depends: r.fates?.[2] ?? null, dependsGrowing: r.fates?.[3] ?? null,
        cornerLoops: most(r, 1), levels: r.levels.length,
      };
      packRecord(v, at * RECORD, x);
    }
  }
  const detail: Record<string, { stop: string; levels: Level[] }> = {};
  let listed = 0;
  for (const r of rowsOf(dir)) {
    if (!(total <= LIST_ALL || r.outcome !== 'stable' || bad(r) || r.commute >= 0 || (r.start ?? 0) >= maxStart - 1)) continue;
    listed++;
    const last = r.levels[r.levels.length - 1];
    // checks: '' when every check run passed, else what failed
    const [other, single, circles] = r.guards;
    const checks = [
      r.failed !== null ? `full metatiles reduced differ at ${r.failed}` : '',
      other !== null ? `other order differs at ${other}` : '',
      single !== null ? `one move at a time differs at ${single}` : '',
      circles !== null ? `circles first differs at ${circles}` : '',
      r.verify === 'fail' ? 'catalogue does not verify' : '',
    ].filter(Boolean).join('; ');
    index.rows.push([rule, r.combo, r.outcome, r.start, r.period, last[0], most(r, 1), most(r, 1, 1), most(r, 2), most(r, 3), r.catalogue, r.verify, r.fates?.[0] ?? null, r.fates?.[1] ?? null, r.fates?.[2] ?? null, r.fates?.[3] ?? null, infinite(r), r.commute, r.guardsTo, checks, r.levels.length]);
    detail[r.combo] = { stop: r.stop, levels: r.levels };
  }
  writeFileSync(resolve(outDir, `${rule}.json`), JSON.stringify(detail));
  const summary = { rule, total, swept, listed, ...meta, outcomes, periods, cornerLoops: loops.any, cornerLoopsAbove0: loops.above0, cornerLoopsOnly0: loops.only0, cornerLoopsInCycle: loops.inCycle, commuteChecked: checked, commuteFailed: failed, orderDiffers: order, verify: verifies, infinite: strands, packed };
  index.rules.push(summary);
  if (packed) {
    const sub = resolve(outDir, rule);
    mkdirSync(sub, { recursive: true });
    let bytes = 0;
    for (const [chunk, v] of [...chunks].sort()) {
      const file = resolve(sub, `${chunk}.bin.gz`);
      writeFileSync(file, gzipSync(new Uint8Array(v.buffer), { level: 9 }));
      bytes += statSync(file).size;
    }
    writeFileSync(resolve(sub, 'summary.json'), JSON.stringify({ ...summary, record: RECORD, counts, chunks: chunks.size, layout: 'src/pages/stability/packed.ts' }, null, 1));
    console.log(`${rule}: ${chunks.size} chunks, ${bytes} bytes`);
  }
  console.log(`${rule}: ${swept} of ${total} swept; ${JSON.stringify(outcomes)}; (L0,p) ${JSON.stringify(periods)}; corner-loops ${JSON.stringify(loops)}; commutation checked ${checked}, failed ${failed}; guards differ ${order}; verify ${JSON.stringify(verifies)}; infinite strands ${JSON.stringify(strands)}; ${listed} listed`);
}
writeFileSync(resolve(outDir, 'index.json'), JSON.stringify(index));
