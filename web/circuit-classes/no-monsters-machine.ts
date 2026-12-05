/**
 * The edge machine test for every combination of 023468: the distinct
 * residuals at each piece level and the machine read off the build
 * (`src/pages/foundations/machineClasses.ts`). One JSON line per
 * combination, appended, so a stopped run resumes where it left off.
 *
 * Usage: vite-node circuit-classes/no-monsters-machine.ts -- <K> [m0] [combo,combo,...|all] [out.jsonl]
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTables, residualGraph, routingLevels } from './edge-machine';
import { learnMachine } from '../src/pages/foundations/machineClasses';

const args = process.argv.slice(2).filter((a) => a !== '--');
const K = Number(args[0] ?? 8);
const m0 = Number(args[1] ?? 3);
const here = (p: string): string => fileURLToPath(new URL(p, import.meta.url));
const all = readdirSync(here('./data/foundations/hex-023468/')).filter((f) => /^[0-9]{9}\.json$/.test(f)).map((f) => f.slice(0, 9)).sort();
const combos = !args[2] || args[2] === 'all' ? all : args[2].split(',');
const out = args[3] ?? here(`./data/no-monsters/machine-K${K}.jsonl`);
mkdirSync(dirname(out), { recursive: true });
const done = new Set(existsSync(out) ? readFileSync(out, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).combo) : []);
const tb = loadTables('hex');

for (const combo of combos) {
  if (done.has(combo)) continue;
  const t0 = Date.now();
  const levels = routingLevels('hex', [0, 2, 3, 4, 6, 8], combo, K, tb);
  const res = residualGraph(tb, levels, K);
  const distinct: Record<number, number> = {};
  for (const r of res) distinct[r.m] = (distinct[r.m] ?? 0) + 1;
  const machine = learnMachine(res, m0, K, K - 2);
  const line = { combo, K, m0, distinct, settledAt: machine.settledAt, states: machine.states, rows: machine.rows, seconds: (Date.now() - t0) / 1000 };
  appendFileSync(out, JSON.stringify(line) + '\n');
  console.log(`${combo}: distinct per level ${Object.values(distinct).join(' ')}; settled at ${machine.settledAt} with ${machine.states} states; ${line.seconds}s`);
}
