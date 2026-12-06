/**
 * Is the edge machine of a combination closed under one substitution step?
 * (`src/pages/foundations/machineClosure.ts` states the check and why it
 * suffices.) Builds the routing to level P + 1 and the exit maps of the
 * level-P and level-(P + 1) supertiles (one of each parity), names every
 * map by its depth-d class, and checks:
 *
 * 1. the classes are a deterministic machine above height hb, each with one
 *    exact map at hb;
 * 2. every exit-map equation holds through the machine (coinductively, with
 *    the exact maps compared at hb);
 * 3. the top tuple has period 2: every type's routing at level P + 1 has
 *    the classes of its routing at level P - 1.
 *
 * If all three hold, the routing of every level from P - 1 up is an
 * unfolding of the machine: the machine is closed. Writes the result to
 * web/circuit-classes/data/no-monsters/closure-<combo>.json.
 *
 * Usage: vite-node circuit-classes/no-monsters-closure.ts -- <combo> <P> <d> <hb>
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadTables, routingLevels } from './edge-machine';
import { exitMaps } from './exit-maps';
import { RouteStore } from '../src/pages/foundations/routeStore';
import { signatures } from '../src/pages/foundations/machineClasses';
import { checkClosure, machineOf, type Equation } from '../src/pages/foundations/machineClosure';
import { TYPES } from '../fass-theorem/geom';
import hex from '../src/core/data/hexSubstitution.json';

const args = process.argv.slice(2).filter((a) => a !== '--');
const combo = args[0];
const P = Number(args[1] ?? 8);
const d = Number(args[2] ?? 3);
const hb = Number(args[3] ?? 6);
const tb = loadTables('hex');
const t0 = Date.now();
const levels = routingLevels('hex', [0, 2, 3, 4, 6, 8], combo, P + 1, tb);
const store = new RouteStore({ B: tb.B, rules: tb.rules, classes: hex.classes as Record<string, number[]>, counts: levels.map((l) => l.counts) }, hb);
const { tops, exits } = exitMaps(tb, levels, store);

const topBelow = tops(P - 1);
const topMid = tops(P);
const topAbove = tops(P + 1);
const exP = exits(P);
const exP1 = exits(P + 1);
console.log(`${combo}: routing to ${P + 1}, ${store.nodes.length} nodes, ${(Date.now() - t0) / 1000}s`);

function equations(Pl: number, childTops: Map<string, number>, ex: Map<string, number>): Equation[] {
  const out: Equation[] = [];
  for (const T of TYPES) {
    const child = (s: number) => tb.rules[T][s];
    const weldOf = new Map<string, string>();
    for (const [a, b] of tb.G[T]) { weldOf.set(`${a.s}.${a.e}`, `${b.s}.${b.e}`); weldOf.set(`${b.s}.${b.e}`, `${a.s}.${a.e}`); }
    for (const [key, lhsId] of ex) {
      const [t, entry, exit] = key.split('|');
      if (t !== T) continue;
      const [s, e] = entry.split('.').map(Number);
      const [s2, e2] = exit.split('.').map(Number);
      const rhs: Equation['rhs'][number][] = [];
      if (s2 === s) {
        const id = childTops.get(`${child(s)}|${e}|${e2}`);
        if (id !== undefined) rhs.push({ kind: 'one', q: id });
      }
      for (let f = 0; f < 6; f++) {
        const w = weldOf.get(`${s}.${f}`);
        if (!w) continue;
        const mid = childTops.get(`${child(s)}|${e}|${f}`);
        const eid = ex.get(`${T}|${w}|${exit}`);
        if (mid !== undefined && eid !== undefined) rhs.push({ kind: 'chain', q: mid, r: eid });
      }
      out.push({ label: `${Pl}:${key}`, lhs: [{ kind: 'one', q: lhsId }], rhs });
    }
  }
  return out;
}

const sigs = signatures(store.nodes, d);
const cls = sigs[d];
const m = machineOf(store.nodes, cls, hb, store.maps);
const asClasses = (eqs: Equation[]): Equation[] => eqs.map((e) => ({
  label: e.label,
  lhs: e.lhs.map((t) => ({ kind: 'one' as const, q: cls[t.q] })),
  rhs: e.rhs.map((t) => (t.kind === 'one' ? { kind: 'one' as const, q: cls[t.q] } : { kind: 'chain' as const, q: cls[t.q], r: cls[t.r] })),
}));
const eqs = [...equations(P, topBelow, exP.ids), ...equations(P + 1, topMid, exP1.ids)];
const result = checkClosure(m, asClasses(eqs), (edge) => store.partCount(edge));

// the top tuple two levels apart
let samePeriod = 0, differ = 0;
for (const [key, id] of topAbove) {
  const below = topBelow.get(key);
  if (below !== undefined && cls[below] === cls[id]) samePeriod++;
  else differ++;
}
// every class reachable from the top tuple can sit at any height for some larger K, so each needs a row (and a base)
const reach = new Set<number>();
const todo = [...topBelow.values(), ...topMid.values(), ...topAbove.values()].map((i) => cls[i]);
while (todo.length) {
  const c = todo.pop()!;
  if (reach.has(c)) continue;
  reach.add(c);
  for (const [, , c2] of m.rows.get(c) ?? []) todo.push(c2);
}
const reachNoRow = [...reach].filter((c) => !m.rows.has(c)).length;
const reachNoBase = [...reach].filter((c) => !m.base.has(c)).length;
console.log(`reachable from the top tuple: ${reach.size} classes, ${reachNoRow} without a row, ${reachNoBase} without an exact map at hb`);
const classes = new Set(cls).size;
console.log(`d ${d}, hb ${hb}: ${classes} classes, ${m.rows.size} with rows, ${m.base.size} with an exact map at hb; nondeterministic rows ${m.splits}, conflicting bases ${m.baseConflicts}`);
console.log(`equations ${eqs.length}; pairs explored ${result.pairs}; move mismatches ${result.moveMismatches.length}; base mismatches ${result.baseMismatches.length}; bases compared ${result.basesCompared}; pairs without a row ${result.noRow}, without a base ${result.noBase}`);
console.log(`top tuple: ${samePeriod} of ${topAbove.size} routings of level ${P + 1} have the class of level ${P - 1}'s (${differ} differ or are new)`);
for (const x of result.moveMismatches.slice(0, 5)) console.log(`  move mismatch ${x}`);
for (const x of result.baseMismatches.slice(0, 5)) console.log(`  base mismatch ${x}`);
const dir = fileURLToPath(new URL('./data/no-monsters/', import.meta.url));
mkdirSync(dir, { recursive: true });
writeFileSync(`${dir}closure-${combo}-d${d}-hb${hb}.json`, JSON.stringify({
  combo, P, d, hb, classes, rows: m.rows.size, bases: m.base.size, splits: m.splits, baseConflicts: m.baseConflicts,
  equations: eqs.length, ...result, moveMismatches: result.moveMismatches.slice(0, 50), baseMismatches: result.baseMismatches.slice(0, 50),
  topPeriod: { same: samePeriod, of: topAbove.size }, reachable: reach.size, reachNoRow, reachNoBase,
}) + '\n');

// does a class and a height determine the exact map? per depth and height: classes with two or more exact maps
{
  const deep = signatures(store.nodes, 7);
  for (let dd = 1; dd <= 7; dd++) {
    const parts: string[] = [];
    for (let h = 3; h <= P + 1; h++) {
      const seen = new Map<number, string>();
      let conflicts = 0, n = 0;
      store.nodes.forEach((nd, i) => {
        if (nd.m !== h) return;
        n++;
        const c = deep[dd][i];
        const have = seen.get(c);
        if (have === undefined) seen.set(c, nd.hash);
        else if (have !== nd.hash) conflicts++;
      });
      parts.push(`${h}:${seen.size}/${n}${conflicts ? ` (${conflicts} clash)` : ''}`);
    }
    console.log(`depth ${dd}: classes/nodes per height ${parts.join(' ')}`);
  }
}
