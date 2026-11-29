/**
 * Writes `data/<combo>.json`: for each circuit named on the command line as
 * `<level>:<tiles>`, its tiles placed for drawing and the decisions met
 * following it.
 *   vite-node src/pages/decisions/generate.ts -- 140000001 5:57 6:447 7:3090
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { placeNear, placeWorld } from '../../lib/hexBoard';
import { patternOf } from '../walker/walk';
import { findCircuit, follow, sampleCircuit } from './machine';
import type { CircuitData } from './data';

const SUBSET = [0, 2, 3, 4, 6, 8];
const [combo, ...specs] = process.argv.slice(2);
const pattern = patternOf(SUBSET, combo);
const out: CircuitData[] = [];
for (const spec of specs) {
  const [level, tiles] = spec.split(':').map(Number);
  const c = level > 6 ? sampleCircuit(pattern, level, tiles, 8000, ['Delta']) : findCircuit(pattern, level, tiles);
  if (!c) { console.log(`${spec}: no circuit found`); continue; }
  const world = { root: c.root, level: c.level, startId: c.ids[0] };
  const placed = c.level <= 5 ? placeWorld(world) : placeNear(world, c.ids);
  const t0 = Date.now();
  const f = follow(pattern, c.word, level);
  console.log(`${spec}: in ${c.root}, ${f.decisions.length} decisions, closed ${f.closed}, ${Date.now() - t0} ms`);
  out.push({
    tiles,
    level,
    root: c.root,
    word: c.word.map((s, i) => [s.type, s.entry, s.exit, ...placed.get(c.ids[i])!.xform.map((v) => Math.round(v * 1e4) / 1e4)]),
    decisions: f.decisions,
    tail: f.tail,
  });
}
const file = resolve(dirname(fileURLToPath(import.meta.url)), 'data', `${combo}.json`);
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, JSON.stringify({ subset: SUBSET, combo, circuits: out }));
console.log('wrote', file);
