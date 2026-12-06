/**
 * Strong harmonics over every combination of a rule: for every circuit the
 * foundations sweep found (to level 9), at n = 0, 1 and 2, whether one match
 * lifts every line it uses, and where it does and the build has its harmonic
 * two levels up, whether M v equals that harmonic's line counts. Also, per
 * combination and n, how many lines lift under the match that the greedy
 * search finds for all lines together.
 *
 * One JSON line per combination to data/strong-harmonics/<rule>.jsonl;
 * combinations already written are skipped.
 *
 *   NODE_OPTIONS=--max-old-space-size=2500 node_modules/.bin/vite-node circuit-classes/strong-harmonics-sweep.ts -- 023468 [combo,...] [top]
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { HEX_TYPES, type HexType } from '../src/core';
import { run } from '../src/pages/period/period';
import { Unfolder } from '../src/pages/harmonicProof/unfold';
import { LineCounter, findMatch, linesAt, liftsUnder, verdict } from '../src/pages/strongHarmonics/lines';

const args = process.argv.slice(2).filter((a) => a !== '--');
const rule = args[0];
const top = Number(args[2] ?? 9);
const dataDir = new URL(`./data/foundations/hex-${rule}/`, import.meta.url).pathname;
const outDir = new URL('./data/strong-harmonics/', import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });
const outFile = `${outDir}${rule}.jsonl`;
const done = new Set(existsSync(outFile) ? readFileSync(outFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).combo) : []);
const combos = args[1] && args[1] !== 'all' ? args[1].split(',') : readdirSync(dataDir).filter((f) => /^\d+\.json$/.test(f)).map((f) => f.slice(0, -5)).sort();

interface Closing { id: number; level: number; length: number; status: string; of: number | null; nugget?: boolean }

for (const combo of combos) {
  if (done.has(combo)) continue;
  const t0 = Date.now();
  const data = JSON.parse(readFileSync(`${dataDir}${combo}.json`, 'utf8'));
  const closings: Closing[] = (data.closings as Closing[]).filter((c) => c.level <= top);
  const states = run([...rule].map(Number), [...combo].map(Number), top, 1e9).states;
  const u = new Unfolder(states);
  // each closing as a circuit in the first type it closes in
  const circuitOf = new Map<number, { T: HexType; passes: [number, number, number][] }>();
  for (const c of closings) {
    for (const T of ['Delta', ...HEX_TYPES.filter((t) => t !== 'Delta')] as HexType[]) {
      const w = u.circuits(c.level, T).find((x) => u.length(c.level, T, x) === c.length);
      if (w) { circuitOf.set(c.id, { T, passes: w }); break; }
    }
  }
  const tables = [0, 1, 2].map((n) => {
    const lines = linesAt(states, n);
    const g = findMatch(states, n, [], lines);
    const L = g ? liftsUnder(states, n, g.match, u) : null;
    return { n, lines: lines.length, lift: L ? L.lifts.filter(Boolean).length : 0 };
  });
  const counters = [0, 1, 2].map((n) => new LineCounter(u, n));
  const circuits = closings.map((c) => {
    const w = circuitOf.get(c.id);
    if (!w) return { id: c.id, level: c.level, length: c.length, status: c.status, missing: true };
    const harmonic = closings.find((h) => h.status === 'harmonic' && h.of === c.id);
    const hw = harmonic ? circuitOf.get(harmonic.id) : undefined;
    const byN = [0, 1, 2].filter((n) => n <= c.level - 2).map((n) => {
      const v = counters[n].circuit(c.level, w.T, w.passes);
      const vb = hw ? counters[n].circuit(harmonic!.level, hw.T, hw.passes) : undefined;
      const vd = verdict(states, n, v, u, vb);
      const mvLength = vd.mv ? vd.mv.reduce((a, x, i) => a + x * vd.lifts.lines[i].tiles, 0) : null;
      // strong, and the build has a harmonic: does some lifting match give exactly its line counts
      const matches = vd.strong && vb ? vd.kind === 'target' : null;
      // strong: which circuits closing two levels up in the same type have exactly M v as their counts
      let equals: number[] | null = null;
      if (vd.strong && vd.mv && c.level + 2 <= top) {
        const lens = new Set<number>();
        for (const w2 of u.circuits(c.level + 2, w.T)) {
          const v2 = counters[n].circuit(c.level + 2, w.T, w2);
          if (v2.every((x, i) => x === vd.mv![i])) lens.add(u.length(c.level + 2, w.T, w2));
        }
        equals = [...lens];
      }
      return { n, used: vd.used, strong: vd.strong, failing: vd.failing.length, mvLength, kind: vd.kind, harmonic: harmonic?.length ?? null, matches, equals };
    });
    return { id: c.id, level: c.level, length: c.length, status: c.status, nugget: !!c.nugget, byN };
  });
  const line = { combo, top, seconds: Math.round((Date.now() - t0) / 1000), tables, circuits };
  appendFileSync(outFile, JSON.stringify(line) + '\n');
  const s = (n: number) => circuits.filter((c: any) => c.byN?.find((x: any) => x.n === n)?.strong).length;
  console.log(`${combo}: lines lifting ${tables.map((t) => `${t.lift}/${t.lines}`).join(' ')}; strong at n=0,1,2: ${s(0)} ${s(1)} ${s(2)} of ${circuits.length} (${line.seconds} s)`);
}
