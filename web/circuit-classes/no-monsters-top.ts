/**
 * Do the top residuals repeat? For each type T and pair of edges (j, j'),
 * the residual of a level-K supertile of type T between its edges j and j',
 * against the same residual of a level-(K + p) supertile, refined together
 * (`signatures` of `machineClasses.ts`) to each depth d that stays at or
 * above level m0 in both. Equal depth-d signatures at every depth checked
 * are what hypothesis (Φ) of docs/NO_MONSTERS.md §4.5 predicts once the top
 * tuple has become periodic.
 *
 * Usage: vite-node circuit-classes/no-monsters-top.ts -- <combo> <K> <p> [m0]
 */
import { loadTables, residualGraph, routingLevels } from './edge-machine';
import { signatures, type ResidualNode } from '../src/pages/foundations/machineClasses';
import { TYPES } from '../fass-theorem/geom';

const args = process.argv.slice(2).filter((a) => a !== '--');
const combo = args[0];
const K = Number(args[1]);
const p = Number(args[2] ?? 2);
const m0 = Number(args[3] ?? 4);
const tb = loadTables('hex');
const levels = routingLevels('hex', [0, 2, 3, 4, 6, 8], combo, K + p, tb);
const D = K - m0;

const rows: { type: string; pair: string; agree: number }[] = [];
for (const T of TYPES) {
  const a = residualGraph(tb, levels, K, [T]) as ResidualNode[];
  const b = residualGraph(tb, levels, K + p, [T]) as ResidualNode[];
  const all: ResidualNode[] = [...a, ...b.map((r) => ({ ...r, next: r.next.map(([x, y, c]) => [x, y, c + a.length] as const) }))];
  const sigs = signatures(all, D);
  const topA = new Map<string, number>();
  a.forEach((r, i) => { if (r.m === K) topA.set(`${r.from}>${r.to}`, i); });
  b.forEach((r, i) => {
    if (r.m !== K + p) return;
    const key = `${r.from}>${r.to}`;
    const ia = topA.get(key);
    if (ia === undefined) { rows.push({ type: T, pair: key, agree: -1 }); return; }
    let agree = 0;
    for (let d = 1; d <= D; d++) if (sigs[d][ia] === sigs[d][a.length + i]) agree = d; else break;
    rows.push({ type: T, pair: key, agree });
    topA.delete(key);
  });
  for (const key of topA.keys()) rows.push({ type: T, pair: key, agree: -1 });
}
const hist = new Map<number, number>();
for (const r of rows) hist.set(r.agree, (hist.get(r.agree) ?? 0) + 1);
console.log(`${combo}: top residuals of level ${K} against level ${K + p}, depth checked 1..${D} (m0 = ${m0})`);
console.log(`  depth to which they agree (-1: the pair is joined at one level only): ${[...hist].sort((x, y) => x[0] - y[0]).map(([d, n]) => `${d}: ${n}`).join(', ')}`);
console.log(JSON.stringify({ combo, K, p, m0, D, rows }));
