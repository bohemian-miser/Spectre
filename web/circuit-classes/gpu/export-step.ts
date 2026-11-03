/**
 * The substitution and a combination's level-0 borders as JSON, for the flat-array level step
 * (`level_step.py`), with `period.ts`'s own levels to check it against: every type's border up to
 * the reference level and the circuits closing in each type (tiles, slots entered, length).
 *
 *   node_modules/.bin/vite-node circuit-classes/gpu/export-step.ts -- <combo> [reference level] [rule]
 *
 * Writes `circuit-classes/data/gpu/<rule>-<combo>.json`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { HEX_TYPES, childType, edgeParts, gluedPairs, type HexType } from '../../src/core';
import { baseState, compose, step, type State } from '../../src/pages/period/period';

const args = process.argv.slice(2).filter((a) => a !== '--');
const [combo = '110000001', ref = '8', rule = '023468'] = args;
const subset = [...rule].map(Number);
const digits = [...combo].map(Number);
const T = HEX_TYPES.indexOf.bind(HEX_TYPES);

const border = (s: State) => Object.fromEntries(HEX_TYPES.map((t) => [t, { perEdge: s[t].perEdge, mate: Array.from(s[t].mate), chords: Array.from(s[t].chords) }]));

const states: State[] = [baseState(subset, digits)];
const levels = [];
for (let n = 1; n <= Number(ref); n++) {
  const prev = states[n - 1];
  const circuits: Record<string, [number, number, number][]> = {};
  for (const t of HEX_TYPES) {
    const c = compose(prev, t);
    const kidType = new Map(c.kids.map((k) => [k.slot, k.type]));
    circuits[t] = c.circuits.map((walk) => [
      walk.reduce((a, x) => a + prev[kidType.get(x.slot)!].chords[x.pos], 0),
      walk.reduce((m, x) => m | (1 << x.slot), 0),
      walk.length,
    ]);
  }
  states.push(step(prev).state);
  levels.push({ level: n, circuits, border: border(states[n]) });
  console.log(`level ${n}: ${HEX_TYPES.reduce((a, t) => a + states[n][t].mate.length, 0)} border crossings`);
}

const out = {
  rule, combo, types: HEX_TYPES,
  childType: HEX_TYPES.map((t) => Array.from({ length: 8 }, (_, s) => { const c = childType(t, s); return c ? T(c) : -1; })),
  edgeParts: HEX_TYPES.map((t) => Array.from({ length: 6 }, (_, j) => edgeParts(t as HexType, j).map((p) => [p.s, p.e]))),
  glued: HEX_TYPES.map((t) => gluedPairs(t as HexType).map(([a, b]) => [[a.s, a.e], [b.s, b.e]])),
  base: border(states[0]),
  levels,
};
const dir = resolve(__dirname, '../data/gpu');
mkdirSync(dir, { recursive: true });
const file = resolve(dir, `${rule}-${combo}.json`);
writeFileSync(file, JSON.stringify(out));
console.log(`wrote ${file}`);
