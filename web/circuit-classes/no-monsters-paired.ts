/**
 * The closure check on the paired machine: each map two levels up is
 * identified with the map in the same place two levels down.
 *
 * `no-monsters-shift.ts` found that, from height 5 up, the map at a place of
 * a level-K routing determines the map at the same place two levels up.
 * Here that correspondence is the machine. For each type and pair of edges,
 * the routing of level K is walked beside that of level K + 2, and each
 * exit map of a level-P supertile beside the same exit map at P + 2. Maps
 * paired anywhere at height >= hb are put in one state (union-find). A
 * state therefore pairs a class of maps with the bottom map it unfolds to
 * at hb: its member at height hb. Then `machineOf` and `checkClosure`
 * (`src/pages/foundations/machineClosure.ts`) run unchanged.
 *
 * If the states are deterministic, each has one exact map at hb, every
 * state reachable from the top tuple has a row and a base, and every
 * exit-map equation holds through the machine, then by
 * machineClosure.ts's argument every level from the lowest used up is an
 * unfolding of the machine, with the top tuple repeating every two levels.
 *
 * Uses the routing to level P + 2 (P + 2 <= 9 here).
 *
 * Usage: vite-node circuit-classes/no-monsters-paired.ts -- <combo> <P> [hb]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadTables, routingLevels } from './edge-machine';
import { exitMaps } from './exit-maps';
import { RouteStore } from '../src/pages/foundations/routeStore';
import { checkClosure, machineOf, type Equation } from '../src/pages/foundations/machineClosure';
import { TYPES } from '../fass-theorem/geom';
import hex from '../src/core/data/hexSubstitution.json';

const args = process.argv.slice(2).filter((a) => a !== '--');
const combo = args[0];
const P = Number(args[1] ?? 7);
const hb = Number(args[2] ?? 5);
const tb = loadTables('hex');
const t0 = Date.now();
const levels = routingLevels('hex', [0, 2, 3, 4, 6, 8], combo, P + 2, tb);
const store = new RouteStore({ B: tb.B, rules: tb.rules, classes: hex.classes as Record<string, number[]>, counts: levels.map((l) => l.counts) }, hb + 1);
const { tops, exits } = exitMaps(tb, levels, store);

// routing of every level from hb to P + 2, exit maps of every level from hb + 1 to P + 2
const top = new Map<number, Map<string, number>>();
for (let k = hb; k <= P + 2; k++) top.set(k, tops(k));
const ex = new Map<number, Map<string, number>>();
for (let q = hb + 1; q <= P + 2; q++) ex.set(q, exits(q).ids);
console.log(`${combo}: routing to ${P + 2}, ${store.nodes.length} maps, ${(Date.now() - t0) / 1000}s`);

// union-find over maps paired two levels apart
const parent = Int32Array.from(store.nodes, (_, i) => i);
const find = (x: number): number => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
const union = (a: number, b: number) => { const ra = find(a), rb = find(b); if (ra !== rb) parent[rb] = ra; };
const parted: Record<number, number> = {};
const seen = new Set<string>();
const walk = (a: number, b: number): void => {
  const key = `${a},${b}`;
  if (seen.has(key)) return;
  seen.add(key);
  const na = store.nodes[a], nb = store.nodes[b];
  if (na.m < hb) return;
  union(a, b);
  if (na.m === hb) return;
  const ma = new Map(na.next.map(([i, k, c]) => [`${i},${k}`, c]));
  const mb = new Map(nb.next.map(([i, k, c]) => [`${i},${k}`, c]));
  if (ma.size !== mb.size || ![...ma.keys()].every((k) => mb.has(k))) { parted[na.m] = (parted[na.m] ?? 0) + 1; return; }
  for (const [k, c] of ma) walk(c, mb.get(k)!);
};
const pairUp = (x: Map<string, number>, y: Map<string, number>) => { for (const [k, a] of x) { const b = y.get(k); if (b !== undefined) walk(a, b); } };
for (let k = hb; k <= P; k++) pairUp(top.get(k)!, top.get(k + 2)!);
for (let q = hb + 1; q <= P; q++) pairUp(ex.get(q)!, ex.get(q + 2)!);
const cls = Int32Array.from(store.nodes, (_, i) => find(i));

function equations(Pl: number): Equation[] {
  const childTops = top.get(Pl - 1)!, e = ex.get(Pl)!;
  const out: Equation[] = [];
  for (const T of TYPES) {
    const child = (s: number) => tb.rules[T][s];
    const weldOf = new Map<string, string>();
    for (const [a, b] of tb.G[T]) { weldOf.set(`${a.s}.${a.e}`, `${b.s}.${b.e}`); weldOf.set(`${b.s}.${b.e}`, `${a.s}.${a.e}`); }
    for (const [key, lhsId] of e) {
      const [t, entry, exit] = key.split('|');
      if (t !== T) continue;
      const [s, en] = entry.split('.').map(Number);
      const [s2, e2] = exit.split('.').map(Number);
      const rhs: Equation['rhs'][number][] = [];
      if (s2 === s) { const id = childTops.get(`${child(s)}|${en}|${e2}`); if (id !== undefined) rhs.push({ kind: 'one', q: cls[id] }); }
      for (let f = 0; f < 6; f++) {
        const w = weldOf.get(`${s}.${f}`);
        if (!w) continue;
        const mid = childTops.get(`${child(s)}|${en}|${f}`);
        const eid = e.get(`${T}|${w}|${exit}`);
        if (mid !== undefined && eid !== undefined) rhs.push({ kind: 'chain', q: cls[mid], r: cls[eid] });
      }
      out.push({ label: `${Pl}:${key}`, lhs: [{ kind: 'one', q: cls[lhsId] }], rhs });
    }
  }
  return out;
}

const m = machineOf(store.nodes, cls, hb, store.maps, true);
const eqs: Equation[] = [];
for (let q = hb + 1; q <= P + 2; q++) eqs.push(...equations(q));
const result = checkClosure(m, eqs, (edge) => store.partCount(edge));

// states reachable from the top tuple at depth n, for every n: each needs a row and, at some depths, a base
const tau = [...top.get(P + 1)!.values(), ...top.get(P + 2)!.values()].map((i) => cls[i]);
let layer = new Set(tau);
const layers: Set<number>[] = [];
const keyOf = (s: Set<number>) => [...s].sort((a, b) => a - b).join(',');
const firstAt = new Map<string, number>();
let noRow = 0, noBase = 0, period: [number, number] | null = null;
for (let n = 0; n < 200; n++) {
  const k = keyOf(layer);
  if (firstAt.has(k)) { period = [firstAt.get(k)!, n - firstAt.get(k)!]; break; }
  firstAt.set(k, n);
  layers.push(layer);
  const next = new Set<number>();
  for (const c of layer) { const r = m.rows.get(c); if (!r) { noRow++; continue; } for (const [, , c2] of r) next.add(c2); }
  layer = next;
}
const recurring = period ? layers.slice(period[0]).reduce((s, l) => { for (const c of l) s.add(c); return s; }, new Set<number>()) : new Set<number>();
for (const c of recurring) if (!m.base.has(c)) noBase++;
const recurringNoRow = [...recurring].filter((c) => !m.rows.has(c));
const heightsOf = (c: number) => [...new Set(store.nodes.map((n, i) => (cls[i] === c ? n.m : -1)).filter((h) => h >= 0))].sort((a, b) => a - b);
console.log(`recurring states without a row: ${recurringNoRow.length}${recurringNoRow.length ? `, seen at heights ${recurringNoRow.slice(0, 8).map((c) => heightsOf(c).join('/')).join(' ')}` : ''}`);
const recHeights = new Map<string, number>();
for (const c of recurring) { const k = heightsOf(c).join('/'); recHeights.set(k, (recHeights.get(k) ?? 0) + 1); }
console.log(`recurring states by the heights their maps were seen at: ${[...recHeights].map(([k, v]) => `${k}: ${v}`).join(', ')}`);
const hist = (set: ReadonlySet<number>) => {
  const h = new Map<string, number>();
  for (const c of set) { const k = heightsOf(c).join('/'); h.set(k, (h.get(k) ?? 0) + 1); }
  return [...h].map(([k, v]) => `${k}: ${v}`).join(', ');
};
console.log(`states met in the check without a row (${result.rowless.size}), by heights seen: ${hist(result.rowless)}`);
console.log(`states met in the check without a base (${result.baseless.size}), by heights seen: ${hist(result.baseless)}`);
const states = new Set([...cls].filter((_c, i) => store.nodes[i].m >= hb)).size;
console.log(`hb ${hb}: ${states} states at heights >= hb; moves part at ${JSON.stringify(parted)}; nondeterministic ${m.splits}; states with two exact maps at hb ${m.baseConflicts}`);
console.log(`equations ${eqs.length}; pairs explored ${result.pairs}; move mismatches ${result.moveMismatches.length}; exact-map mismatches ${result.baseMismatches.length}; pairs without a row ${result.noRow}, without a base ${result.noBase}`);
console.log(`states reachable from the top tuple, layer by layer: ${layers.map((l) => l.size).join(' ')}; ${period ? `layers repeat from depth ${period[0]} with period ${period[1]}` : 'no repeat within 200 layers'}; recurring states ${recurring.size}, without a base ${noBase}; layers cut short by a state without a row ${noRow}`);
for (const x of result.moveMismatches.slice(0, 4)) console.log(`  move mismatch ${x}`);
for (const x of result.baseMismatches.slice(0, 4)) console.log(`  exact-map mismatch ${x}`);
const dir = fileURLToPath(new URL('./data/no-monsters/', import.meta.url));
mkdirSync(dir, { recursive: true });
writeFileSync(`${dir}paired-${combo}-P${P}-hb${hb}.json`, JSON.stringify({
  combo, P, hb, states, parted, splits: m.splits, baseConflicts: m.baseConflicts, equations: eqs.length,
  pairs: result.pairs, moveMismatches: result.moveMismatches.slice(0, 50), baseMismatches: result.baseMismatches.slice(0, 50),
  noRow: result.noRow, noBase: result.noBase, layers: layers.map((l) => l.size), period, recurring: recurring.size, recurringWithoutBase: noBase,
}) + '\n');
