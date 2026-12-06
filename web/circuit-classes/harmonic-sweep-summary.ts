/**
 * The sweep's results in a few tables: combinations with a certificate, by f;
 * chains whose members agree with the build's harmonics, and those that
 * differ; combinations with none, and the first reason.
 *
 *   node_modules/.bin/vite-node circuit-classes/harmonic-sweep-summary.ts -- 023468
 */
import { readFileSync } from 'node:fs';

const rule = process.argv.slice(2).filter((a) => a !== '--')[0] ?? '023468';
const lines = readFileSync(new URL(`./data/harmonic-proof/${rule}.jsonl`, import.meta.url), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const byF = new Map<string, number>();
let roots = 0, agree = 0, differ = 0, belowF = 0;
const differing: string[] = [];
const failed: string[] = [];
const polys = new Map<string, number>();
for (const l of lines) {
  const sys = l.results.find((r: any) => r.system !== undefined)?.system;
  const key = sys ? `f = ${sys.f}` : 'none';
  byF.set(key, (byF.get(key) ?? 0) + 1);
  if (!sys) {
    const tried = l.results.find((r: any) => r.system !== undefined)?.tried ?? [];
    failed.push(`${l.combo} (floor ${l.floor}): ${tried.map((t: any) => `f${t.f} ${String(t.why).replace(/ \(wiped.*/, '')}`).join('; ') || 'no root born high enough'}`);
    continue;
  }
  belowF += sys.below?.length ?? 0;
  for (const r of l.results) {
    if (!r.lengths) continue;
    roots++;
    if (r.agrees) agree++;
    else { differ++; differing.push(`${l.combo} ${r.root}@${r.level}: ${r.lengths.slice(1).join('/')} against ${r.built.join('/')}`); }
    // the polynomial less its factors x
    const c: string[] = r.minpoly;
    let k = 0;
    while (c[k] === '0') k++;
    const p = c.slice(k).join(' ');
    polys.set(p, (polys.get(p) ?? 0) + 1);
  }
}
console.log(`combinations swept: ${lines.length}`);
console.log([...byF].sort().map(([k, v]) => `${k}: ${v}`).join(', '));
console.log(`chains certified: ${roots}; members agree with the build: ${agree}; differ: ${differ}; roots born below f + 2, left out: ${belowF}`);
console.log(`distinct minimal polynomials (x^0 up, factors x removed): ${polys.size}`);
for (const [p, n] of [...polys].sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(`  ${n} x  ${p}`);
for (const d of differing) console.log(`differ: ${d}`);
for (const f of failed) console.log(`none: ${f}`);
