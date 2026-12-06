/**
 * Is the routing two levels up a function of the routing here, map by map?
 *
 * Put every type's routing of a level-K supertile beside the same type's
 * routing at level K + p (p = 2 by default), and walk the two residual
 * trees together from the top: the sub-map at a path of pieces in the first
 * against the sub-map at the same path in the second, two levels higher.
 * Where the two trees have different moves the structures part. Where they
 * agree all the way, the pairs (map at height h, map at height h + p) are
 * collected, and the question is whether they are a function: whether a
 * map at height h, wherever it occurs, always has the same map at the same
 * place p levels up. If they are, the level-K routing determines the
 * level-(K + p) routing map by map, and the function at the lowest height
 * is a bottom map in the sense of the harmonic proof's crossing map φ.
 *
 * Usage: vite-node circuit-classes/no-monsters-shift.ts -- <combo> <K> [p]
 */
import { loadTables, routingLevels } from './edge-machine';
import { exitMaps } from './exit-maps';
import { RouteStore } from '../src/pages/foundations/routeStore';
import hex from '../src/core/data/hexSubstitution.json';

const args = process.argv.slice(2).filter((a) => a !== '--');
const combo = args[0];
const K = Number(args[1] ?? 7);
const p = Number(args[2] ?? 2);
const tb = loadTables('hex');
const levels = routingLevels('hex', [0, 2, 3, 4, 6, 8], combo, K + p, tb);
const store = new RouteStore({ B: tb.B, rules: tb.rules, classes: hex.classes as Record<string, number[]>, counts: levels.map((l) => l.counts) });
const { tops } = exitMaps(tb, levels, store);
const lo = tops(K), hi = tops(K + p);

const images = new Map<number, Set<number>>();
const parted: Record<number, number> = {};
let pairs = 0;
const seen = new Set<string>();
const walk = (a: number, b: number): void => {
  const key = `${a},${b}`;
  if (seen.has(key)) return;
  seen.add(key);
  pairs++;
  (images.get(a) ?? images.set(a, new Set()).get(a)!).add(b);
  const na = store.nodes[a], nb = store.nodes[b];
  const ma = new Map(na.next.map(([i, k, c]) => [`${i},${k}`, c]));
  const mb = new Map(nb.next.map(([i, k, c]) => [`${i},${k}`, c]));
  const same = ma.size === mb.size && [...ma.keys()].every((k) => mb.has(k));
  if (!same) { parted[na.m] = (parted[na.m] ?? 0) + 1; return; }
  for (const [k, c] of ma) walk(c, mb.get(k)!);
};
let missingTop = 0;
for (const [key, a] of lo) {
  const b = hi.get(key);
  if (b === undefined) { missingTop++; continue; }
  walk(a, b);
}
console.log(`${combo}: routing of level ${K} against level ${K + p}, ${lo.size} top maps (${missingTop} with no partner), ${pairs} pairs of maps`);
console.log(`  where the moves part, by height of the lower map: ${JSON.stringify(parted)}`);
const byHeight = new Map<number, { maps: number; many: number; images: number }>();
for (const [a, bs] of images) {
  const h = store.nodes[a].m;
  const r = byHeight.get(h) ?? byHeight.set(h, { maps: 0, many: 0, images: 0 }).get(h)!;
  r.maps++;
  r.images += bs.size;
  if (bs.size > 1) r.many++;
}
console.log('  height h: maps at h, of them with more than one map at h + p in the same place, maps at h + p in all');
for (const [h, r] of [...byHeight].sort((x, y) => x[0] - y[0])) console.log(`    ${h}: ${r.maps}, ${r.many}, ${r.images}`);
