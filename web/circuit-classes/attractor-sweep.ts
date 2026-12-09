/**
 * The attractor of every combination of a hexagon rule, or every
 * `shards`-th one from `shard` (`src/lib/hierarchy/attractor.ts`).
 *
 *   node --max-old-space-size=2500 node_modules/.bin/vite-node circuit-classes/attractor-sweep.ts -- <rule> [shard shards] [--level K] [--crossings N]
 *
 * Builds each combination's reduced levels as `stability` does, until one
 * repeats, to level K (30) or the first level of more than N crossings
 * (200,000). Writes to `circuit-classes/data/attractors/<rule>/`:
 *
 *  - `<shard>.jsonl`: per combination `[combo, L0, p, attractor, phase]`,
 *    or `[combo, null, null, null, null, stop]` when the levels did not
 *    repeat;
 *  - `<shard>.states.json`: per attractor met, its cycle's state keys.
 */
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { HEX_TYPES } from '../src/core';
import { attractorOf } from '../src/lib/hierarchy/attractor';
import { DepokedLevels } from '../src/lib/hierarchy/depoke';
import { combosOf } from '../src/pages/foundations/liveAnalysis';

const argv = process.argv.slice(2).filter((a) => a !== '--');
const flag = (name: string, d: number): number => {
  const i = argv.indexOf(`--${name}`);
  if (i < 0) return d;
  const v = Number(argv[i + 1]);
  argv.splice(i, 2);
  return v;
};
const K = flag('level', 30), maxCrossings = flag('crossings', 200000);
const [rule, shardArg, shardsArg] = argv;
if (!/^[0-8]+$/.test(rule ?? '')) throw new Error('usage: attractor-sweep.ts <rule> [shard shards] [--level K] [--crossings N]');
const shard = Number(shardArg ?? 0), shards = Number(shardsArg ?? 1);
const r = [...rule].map(Number);

const outDir = resolve(import.meta.dirname ?? __dirname, 'data/attractors', rule);
mkdirSync(outDir, { recursive: true });
const file = resolve(outDir, `${shard}.jsonl`);
writeFileSync(file, '');

const states: Record<string, { p: number; cycle: readonly string[]; keys: readonly string[] }> = {};
const tally: Record<string, number> = {};
const t0 = Date.now();
let done = 0, buf = '';
combosOf(rule).forEach((combo, ci) => {
  if (ci % shards !== shard) return;
  const stack = new DepokedLevels(r, combo, { corners: 'circles' });
  let stop = 'level';
  for (let level = 0; level <= K; level++) {
    const s = stack.state(level);
    if (stack.repeat()) { stop = 'repeat'; break; }
    if (HEX_TYPES.reduce((a, T) => a + s[T].mate.length, 0) > maxCrossings) { stop = 'crossings'; break; }
  }
  const a = attractorOf(stack);
  if (a) {
    states[a.id] ??= { p: a.p, cycle: a.cycle, keys: a.keys };
    buf += `${JSON.stringify([combo, a.L0, a.p, a.id, a.phase])}\n`;
    tally[a.id] = (tally[a.id] ?? 0) + 1;
  } else {
    buf += `${JSON.stringify([combo, null, null, null, null, stop])}\n`;
    tally[stop] = (tally[stop] ?? 0) + 1;
  }
  if (++done % 500 === 0) {
    appendFileSync(file, buf);
    buf = '';
    writeFileSync(resolve(outDir, `${shard}.states.json`), JSON.stringify(states));
    console.log(`${done} done, ${((Date.now() - t0) / done).toFixed(1)} ms each, ${Object.keys(states).length} attractors`);
  }
});
appendFileSync(file, buf);
writeFileSync(resolve(outDir, `${shard}.states.json`), JSON.stringify(states));
console.log(`${rule} shard ${shard}/${shards}: ${done} combinations in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
for (const [k, n] of Object.entries(tally).sort((a, b) => b[1] - a[1]).slice(0, 30)) console.log(`  ${k}: ${n}`);
