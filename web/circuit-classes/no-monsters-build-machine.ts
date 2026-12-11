/**
 * The edge machine of one combination, built and tested. From a build with
 * its top supertile at level K it reads the machine of depth-d classes,
 * ignoring levels below m0 (`closedMachine` in
 * `src/pages/foundations/machineClasses.ts`), and says whether it is
 * deterministic and closed. Then it takes a build one level higher, which
 * the machine has not seen, and checks that every residual there is a state
 * of the machine with the same moves.
 *
 * Writes the machine of the higher build to
 * web/circuit-classes/data/no-monsters/machine-<combo>.json.
 *
 * Usage: vite-node circuit-classes/no-monsters-build-machine.ts -- <combo> <K> [m0,m0,...] [d,d,...]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadTables, residualGraph, routingLevels } from './edge-machine';
import { closedMachine, signatures, type ResidualNode } from '../src/pages/foundations/machineClasses';

const args = process.argv.slice(2).filter((a) => a !== '--');
const combo = args[0];
const K = Number(args[1] ?? 8);
const m0s = (args[2] ?? '3,4').split(',').map(Number);
const ds = (args[3] ?? '1,2,3').split(',').map(Number);
const tb = loadTables('hex');
const levels = routingLevels('hex', [0, 2, 3, 4, 6, 8], combo, K + 1, tb);
const a = residualGraph(tb, levels, K) as ResidualNode[];
const b = residualGraph(tb, levels, K + 1) as ResidualNode[];
const all: ResidualNode[] = [...a, ...b.map((r) => ({ ...r, next: r.next.map(([x, y, c]) => [x, y, c + a.length] as const) }))];
const sigs = signatures(all, Math.max(...ds) + 1);
const sliceSigs = (from: number, to: number) => sigs.map((s) => s.slice(from, to));
const sigA = sliceSigs(0, a.length);
const sigB = sliceSigs(a.length, all.length);

console.log(`${combo}: builds with the top at ${K} (${a.length} residuals) and ${K + 1} (${b.length})`);
console.log('m0 d | states | splits | open | level-(K+1) residuals with a row: in the machine, new class, other moves');
const report: Record<string, unknown>[] = [];
let best: { m0: number; d: number } | null = null;
for (const m0 of m0s) {
  for (const d of ds) {
    const mA = closedMachine(a, m0, d, sigA);
    const mB = closedMachine(b, m0, d, sigB);
    // a level-(K+1) residual with a row: is its class a state of the level-K machine, with the same moves?
    const byClassA = new Map<number, string>();
    for (let i = 0; i < a.length; i++) {
      if (a[i].m - (d + 1) < m0) continue;
      byClassA.set(sigA[d][i], JSON.stringify(a[i].next.map(([x, y, c]) => [x, y, sigA[d][c]]).sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2])));
    }
    let inMachine = 0, newClass = 0, otherMoves = 0;
    const newAt: Record<number, number> = {};
    for (let i = 0; i < b.length; i++) {
      if (b[i].m - (d + 1) < m0) continue;
      const row = byClassA.get(sigB[d][i]);
      const mine = JSON.stringify(b[i].next.map(([x, y, c]) => [x, y, sigB[d][c]]).sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2]));
      if (row === undefined) { newClass++; newAt[b[i].m] = (newAt[b[i].m] ?? 0) + 1; }
      else if (row !== mine) otherMoves++;
      else inMachine++;
    }
    console.log(`${m0} ${d} | ${mA.states.length} -> ${mB.states.length} | ${mA.splits}, ${mB.splits} | ${mA.open}, ${mB.open} | ${inMachine}, ${newClass} ${JSON.stringify(newAt)}, ${otherMoves}`);
    report.push({ m0, d, statesK: mA.states.length, statesK1: mB.states.length, splits: [mA.splits, mB.splits], open: [mA.open, mB.open], predicted: inMachine, newClass, newAt, otherMoves });
    if (mB.splits === 0 && mB.open === 0 && (!best || d > best.d)) best = { m0, d };
  }
}
const pick = best ?? { m0: m0s[0], d: ds[ds.length - 1] };
const machine = closedMachine(b, pick.m0, pick.d, sigB);
const dir = fileURLToPath(new URL('./data/no-monsters/', import.meta.url));
mkdirSync(dir, { recursive: true });
writeFileSync(`${dir}machine-${combo}.json`, JSON.stringify({ combo, K: K + 1, m0: pick.m0, d: pick.d, deterministicAndClosed: best !== null, report, states: machine.states }) + '\n');
console.log(`wrote machine-${combo}.json: m0 ${pick.m0}, d ${pick.d}, ${machine.states.length} states${best ? '' : ' (not deterministic and closed at any m0, d tried)'}`);
