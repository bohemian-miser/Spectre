/**
 * Levels until the reduced metatiles repeat (`stability`), for every
 * combination of a hexagon rule, or every `shards`-th one from `shard`.
 *
 *   node --max-old-space-size=3000 node_modules/.bin/vite-node circuit-classes/stability-sweep.ts -- <rule> [shard shards] [--level K] [--crossings N] [--full N] [--commute-every M] [--sample M]
 *
 * Builds each combination's reduced levels until one repeats, to level K
 * (30) or the first level of more than N crossings (200,000). Then reduces
 * the full metatiles directly and compares them with the levels built from
 * below (`commutes`) up to the repeat level + 2, while the full metatiles
 * have at most `--full` crossings (1,000,000); with `--commute-every M` only
 * every M-th combination is checked that way, and every combination that
 * does not repeat. Those combinations are also rebuilt with the moves in
 * the other order (`otherOrderDiffers`, `order`: the first level that
 * differs, or null). `--sample M` takes every M-th combination only.
 *
 * Writes one JSON line per combination to
 * `circuit-classes/data/stability/<rule>/<shard>.jsonl` as each is done:
 * the outcome, L0 and p, per level [crossings, corner-loops, corner circles
 * taken off, circuits, tile counts as {count: circuits}], the catalogue
 * size, the line fates [always, never, depends] and how far the
 * commutation was checked (`commute`, −1 when not, and `failed`).
 */
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { commutes, otherOrderDiffers, stability } from '../src/lib/hierarchy/stability';
import { combosOf } from '../src/pages/foundations/liveAnalysis';

const argv = process.argv.slice(2).filter((a) => a !== '--');
const flag = (name: string, d: number): number => {
  const i = argv.indexOf(`--${name}`);
  if (i < 0) return d;
  const v = Number(argv[i + 1]);
  argv.splice(i, 2);
  return v;
};
const K = flag('level', 30), maxCrossings = flag('crossings', 200000), full = flag('full', 1_000_000);
const commuteEvery = flag('commute-every', 1), sample = flag('sample', 1);
const [rule, shardArg, shardsArg] = argv;
if (!/^[0-8]+$/.test(rule ?? '')) throw new Error('usage: stability-sweep.ts <rule> [shard shards] [--level K] …');
const shard = Number(shardArg ?? 0), shards = Number(shardsArg ?? 1);

const outDir = resolve(import.meta.dirname ?? __dirname, 'data/stability', rule);
mkdirSync(outDir, { recursive: true });
const file = resolve(outDir, `${shard}.jsonl`);
writeFileSync(file, '');
writeFileSync(resolve(outDir, 'meta.json'), JSON.stringify({ level: K, crossings: maxCrossings, full, commuteEvery: commuteEvery * sample }));

const combos = combosOf(rule);
const t0 = Date.now();
let done = 0;
const tally: Record<string, number> = {};
combos.forEach((combo, ci) => {
  if (ci % shards !== shard || ci % sample !== 0) return;
  const s = stability(rule, combo, { maxLevel: K, maxCrossings });
  let commute = { to: -1, failed: null as number | null };
  let order: number | null = null, checked = false;
  const top = s.start === null ? K : s.start + s.period! + 2;
  if (s.outcome !== 'stable' || (ci / sample) % commuteEvery === 0) {
    checked = true;
    commute = commutes(rule, combo, top, full);
    order = otherOrderDiffers(rule, combo, s.levels.length - 1);
  }
  const levels = s.levels.map((l) => {
    const tiles: Record<string, number> = {};
    for (const t of l.tiles) tiles[t ?? 'null'] = (tiles[t ?? 'null'] ?? 0) + 1;
    return [l.crossings, l.cornerLoops, l.circles, l.circuits, tiles];
  });
  const f = s.fates;
  appendFileSync(file, `${JSON.stringify({ combo, outcome: s.outcome, start: s.start, period: s.period, stop: s.stop, levels, catalogue: s.catalogue, fates: f && [f.always, f.never, f.depends], commute: commute.to, failed: commute.failed, ...(checked ? { order } : {}) })}\n`);
  const key = s.outcome === 'stable' ? `stable L0=${s.start} p=${s.period}` : `${s.outcome} (${s.stop})`;
  tally[key] = (tally[key] ?? 0) + 1;
  if (commute.failed !== null) console.log(`${combo}: commutation fails at level ${commute.failed}`);
  if (order !== null) console.log(`${combo}: the other order of moves differs at level ${order}`);
  if (++done % 500 === 0) console.log(`${done} done, ${((Date.now() - t0) / done).toFixed(1)} ms each`);
});
console.log(`${rule} shard ${shard}/${shards}: ${done} combinations in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
for (const [k, n] of Object.entries(tally).sort()) console.log(`  ${k}: ${n}`);
