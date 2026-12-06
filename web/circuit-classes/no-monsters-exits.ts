/**
 * Exit maps: inside a level-P supertile of each type, for every crossing of
 * every child edge, the crossing of the supertile's border that the strand
 * entering the child there leaves by (or none, on a circuit closing at P).
 * Interned as residual trees (`src/pages/foundations/routeStore.ts`) with
 * the children's own routing and the parent's, so that:
 *
 * - the parent's routing between two of its edges, one level down, is
 *   exactly the exit maps between the child edges they are made of
 *   (checked: the same nodes);
 * - the number of distinct exit maps at each level, and their classes,
 *   say whether the step from children to parent is itself finite-state.
 *
 * Usage: vite-node circuit-classes/no-monsters-exits.ts -- <combo> <P> [d]
 */
import { loadTables, routingLevels } from './edge-machine';
import { RouteStore } from '../src/pages/foundations/routeStore';
import { exitMaps } from './exit-maps';
import { signatures } from '../src/pages/foundations/machineClasses';
import hex from '../src/core/data/hexSubstitution.json';

const args = process.argv.slice(2).filter((a) => a !== '--');
const combo = args[0];
const P = Number(args[1] ?? 8);
const D = Number(args[2] ?? 3);
const tb = loadTables('hex');
const levels = routingLevels('hex', [0, 2, 3, 4, 6, 8], combo, P, tb);
const counts = levels.map((l) => l.counts);
const store = new RouteStore({ B: tb.B, rules: tb.rules, classes: hex.classes as Record<string, number[]>, counts });

const { tops, exits } = exitMaps(tb, levels, store);
const t0 = Date.now();
const topP = tops(P);
const topC = tops(P - 1);
const ex = exits(P);
// the parent's routing one level down is the exit maps between the child edges its edges are made of
const parentKids = new Set<number>();
for (const id of topP.values()) for (const [, , c] of store.nodes[id].next) parentKids.add(c);
const exitIds = new Set(ex.ids.values());
const missing = [...parentKids].filter((c) => !exitIds.has(c)).length;
console.log(`${combo}: parent level ${P}; ${store.nodes.length} nodes in ${(Date.now() - t0) / 1000}s; parent tops ${topP.size}, child tops ${topC.size}, exit maps ${ex.ids.size}; weld crossings on circuits ${ex.onCircuits}`);
console.log(`  parent routing one level down: ${parentKids.size} nodes, ${missing} not among the exit maps (0 means the conventions agree)`);
const byLevel = (ids: Iterable<number>) => {
  const s = new Map<number, Set<number>>();
  const walk = (id: number) => {
    const n = store.nodes[id];
    const set = s.get(n.m) ?? s.set(n.m, new Set()).get(n.m)!;
    if (set.has(id)) return;
    set.add(id);
    for (const [, , c] of n.next) walk(c);
  };
  for (const id of ids) walk(id);
  return [...s].sort((a, b) => a[0] - b[0]).map(([m, x]) => `${m}:${x.size}`).join(' ');
};
console.log(`  distinct nodes per level under the exit maps: ${byLevel(exitIds)}`);
console.log(`  distinct nodes per level under the child tops: ${byLevel(topC.values())}`);
const sigs = signatures(store.nodes, D);
for (let d = 1; d <= D; d++) {
  const cls = (ids: Iterable<number>, m0: number) => new Set([...ids].filter((i) => store.nodes[i].m - d >= m0).map((i) => sigs[d][i])).size;
  const exitClasses = cls(exitIds, 3), topClasses = cls(topC.values(), 3);
  const shared = [...new Set([...exitIds].map((i) => sigs[d][i]))].filter((x) => new Set([...topC.values()].map((i) => sigs[d][i])).has(x)).length;
  console.log(`  depth ${d}: exit-map classes ${exitClasses}, child-top classes ${topClasses}, shared ${shared}`);
}
