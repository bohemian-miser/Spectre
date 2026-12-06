/**
 * Do new exact maps keep appearing at a fixed height as the supertile
 * grows? For each level k, the distinct maps at heights 5 and 6 under every
 * type's routing of level k and the exit maps of the level-k supertiles,
 * and how many of them no lower level had. A finite machine with its base
 * at height 5 has finitely many maps there, so the new ones must stop.
 *
 * Usage: vite-node circuit-classes/no-monsters-bottom.ts -- <combo> <L> [heights]
 */
import { loadTables, routingLevels } from './edge-machine';
import { exitMaps } from './exit-maps';
import { RouteStore } from '../src/pages/foundations/routeStore';
import hex from '../src/core/data/hexSubstitution.json';

const args = process.argv.slice(2).filter((a) => a !== '--');
const combo = args[0];
const L = Number(args[1] ?? 9);
const heights = (args[2] ?? '5,6').split(',').map(Number);
const tb = loadTables('hex');
const levels = routingLevels('hex', [0, 2, 3, 4, 6, 8], combo, L, tb);
const store = new RouteStore({ B: tb.B, rules: tb.rules, classes: hex.classes as Record<string, number[]>, counts: levels.map((l) => l.counts) });
const { tops, exits } = exitMaps(tb, levels, store);

const seen = new Map<number, Set<number>>(heights.map((h) => [h, new Set()]));
for (let k = Math.min(...heights) + 1; k <= L; k++) {
  const roots = [...tops(k).values(), ...exits(k).ids.values()];
  const at = new Map<number, Set<number>>(heights.map((h) => [h, new Set()]));
  const visited = new Set<number>();
  const walk = (id: number) => {
    if (visited.has(id)) return;
    visited.add(id);
    const n = store.nodes[id];
    at.get(n.m)?.add(id);
    if (n.m > Math.min(...heights)) for (const [, , c] of n.next) walk(c);
  };
  roots.forEach(walk);
  const parts = heights.map((h) => {
    const s = at.get(h)!, all = seen.get(h)!;
    const fresh = [...s].filter((x) => !all.has(x)).length;
    for (const x of s) all.add(x);
    return `height ${h}: ${s.size} maps, ${fresh} new, ${all.size} so far`;
  });
  console.log(`${combo} level ${k}: ${parts.join('; ')}`);
}
