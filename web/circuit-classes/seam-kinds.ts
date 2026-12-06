/**
 * The kinds of infinite wall and infinite vertex star of the hexagon
 * substitution (`src/pages/seams/seamKinds.ts`), printed and written as
 * JSON. No combination enters.
 *
 *   node_modules/.bin/vite-node circuit-classes/seam-kinds.ts -- [out.json]
 */
import { writeFileSync } from 'node:fs';
import { pairKey } from '../src/core';
import { allPairs, allStars, cornerGraph, starGraph, wallGraph } from '../src/pages/seams/seamKinds';

const out = process.argv.slice(2).find((a) => a.endsWith('.json'));
const w = wallGraph();
const pairs = allPairs();
console.log(`pairs of opposite class: ${pairs.length}; on an infinite wall: ${w.pairs.size}`);
const closed = w.components.filter((c) => c.closed);
console.log(`components: ${w.components.length}, with a cycle: ${closed.length}`);
for (const c of closed) {
  const edges = c.keys.reduce((a, k) => a + w.steps.get(k)!.filter((s) => c.keys.includes(pairKey(s.to))).length, 0);
  console.log(`  ${c.keys.length} pairs, ${edges} steps inside: ${c.keys.slice(0, 6).join(', ')}${c.keys.length > 6 ? ', …' : ''}`);
}
const cg = cornerGraph();
console.log(`corners kept for ever: ${cg.keys.size} of 54; components with a cycle: ${cg.components.filter((c) => c.closed).length}`);
for (const c of cg.components.filter((x) => x.closed)) console.log(`  ${c.keys.join(', ')}`);
const sg = starGraph();
console.log(`stars: ${allStars().length}; kept for ever: ${sg.stars.size}; components with a cycle: ${sg.components.filter((c) => c.closed).length}`);
for (const c of sg.components.filter((x) => x.closed)) console.log(`  ${c.keys.join(' || ')}`);
if (out) {
  writeFileSync(out, JSON.stringify({
    walls: { pairs: [...w.pairs.keys()], components: w.components.map((c) => ({ ...c, steps: c.keys.flatMap((k) => w.steps.get(k)!.map((s) => ({ from: k, near: s.near, far: s.far, to: pairKey(s.to) }))) })) },
    corners: { keys: [...cg.keys], components: cg.components },
    stars: { keys: [...sg.stars.keys()], components: sg.components, steps: Object.fromEntries(sg.steps) },
  }, null, 1));
}
