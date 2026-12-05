/**
 * The harmonic certificate over the combinations of a rule: for each, every
 * chain the foundations sweep found (a foundational circuit with harmonics)
 * and every nugget, at the lowest f in 1..4 below its birth at which the
 * symbols of its level-f arcs close under phi's image. Writes one JSON line
 * per combination to `data/harmonic-proof/<rule>.jsonl` and skips those
 * already written.
 *
 * Per circuit: f, symbols, closed or why not, the minimal polynomial of its
 * vector, the lengths the matrix gives for the next three members, and the
 * harmonics the build closes (from the sweep's closings) to compare with.
 *
 *   NODE_OPTIONS=--max-old-space-size=2500 node_modules/.bin/vite-node circuit-classes/harmonic-sweep.ts -- 023468 [combo,combo,...]
 *   env R (default 6), DEPTH (default 3), MAXSYM (default 20000), SHARD=i/n
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { run } from '../src/pages/period/period';
import { Unfolder } from '../src/pages/harmonicProof/unfold';
import { PieceGraph } from '../src/pages/harmonicProof/simulation';
import { close, symbolOf } from '../src/pages/harmonicProof/symbols';
import { lengths, minimalPolynomial } from '../src/pages/harmonicProof/krylov';
import { HEX_TYPES, type HexType } from '../src/core';
import { gluingViolations } from '../src/pages/harmonicProof/csp';
import { adjacencies } from '../src/pages/harmonicProof/adjacency';
const adj = adjacencies();

const args = process.argv.slice(2).filter((a) => a !== '--');
const rule = args[0];
const R = Number(process.env.R ?? 6), depth = Number(process.env.DEPTH ?? 3), maxSymbols = Number(process.env.MAXSYM ?? 20000);
const dataDir = new URL(`./data/foundations/hex-${rule}/`, import.meta.url).pathname;
const outDir = new URL('./data/harmonic-proof/', import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });
const outFile = `${outDir}${rule}.jsonl`;
const done = new Set(existsSync(outFile) ? readFileSync(outFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).combo) : []);
let combos = args[1] ? args[1].split(',') : readdirSync(dataDir).filter((f) => /^\d+\.json$/.test(f)).map((f) => f.slice(0, -5)).sort();
const [si, sn] = (process.env.SHARD ?? '0/1').split('/').map(Number);
combos = combos.filter((_, i) => i % sn === si);

interface Closing { id: number; level: number; length: number; status: string; nugget?: boolean; of: number | null }

for (const combo of combos) {
  if (done.has(combo)) continue;
  const t0 = Date.now();
  const data = JSON.parse(readFileSync(`${dataDir}${combo}.json`, 'utf8'));
  const closings: Closing[] = data.closings;
  const roots = closings.filter((c) => c.status === 'foundational');
  const top = Math.max(...roots.map((c) => c.level));
  const states = run([...rule].map(Number), [...combo].map(Number), Math.max(top, 6)).states;
  const u = new Unfolder(states);
  const results: any[] = [];
  // each chain root (and, with NUGGETS=1, each nugget) found in some type, with the build's chain after it
  const found: { c: Closing; T: HexType; A: [number, number, number][]; chain: number[] }[] = [];
  for (const c of roots) {
    if (c.nugget && !process.env.NUGGETS) continue;
    const chain: number[] = [];
    for (let cur: Closing | undefined = c; cur;) {
      const id: number = cur.id;
      cur = closings.find((x) => x.status === 'harmonic' && x.of === id);
      if (cur) chain.push(cur.length);
    }
    let hit: { T: HexType; A: [number, number, number][] } | null = null;
    for (const t of ['Delta', ...HEX_TYPES.filter((x) => x !== 'Delta')] as HexType[]) {
      const A = u.circuits(c.level, t).find((w) => u.length(c.level, t, w) === c.length);
      if (A) { hit = { T: t, A }; break; }
    }
    if (!hit) { results.push({ root: c.length, level: c.level, error: 'not found in any type' }); continue; }
    found.push({ c, ...hit, chain });
  }
  // one phi for the combination: the lowest f at which every chain's symbols close together
  const tried: unknown[] = [];
  // f from 0 up; a root takes part when it agrees with its harmonic on at least two levels (born at f + 2 or above)
  for (let f = 0; f <= 4 && found.length; f++) {
    if (f + 2 > states.length - 1) break;
    const inPlay = found.filter((x) => x.c.level >= f + 2);
    if (!inPlay.length) break;
    // one piece graph per top type; a symbol's key is its patch, so graphs of different roots do not mix keys
    const byType = new Map<HexType, PieceGraph>();
    const starts = inPlay.map((x) => {
      const g = byType.get(x.T) ?? byType.set(x.T, new PieceGraph(x.T)).get(x.T)!;
      return { x, g, visits: u.rawAt(x.c.level, x.T, x.A, f) };
    });
    // close() walks one graph; roots in other types are closed on their own graph in turn, sharing nothing
    const groups = [...byType.entries()];
    const systems = groups.map(([T, g]) => ({ T, g, sys: close(states, u, g, starts.filter((s) => s.x.T === T).flatMap((s) => s.visits), { f, R, depth, maxSymbols, recheck: 2 }) }));
    const failed = systems.find((s) => !s.sys.closed);
    if (failed) { tried.push({ f, symbols: systems.map((s) => s.sys.keys.length), why: failed.sys.failures[0] }); continue; }
    for (const s of starts) {
      const { sys } = systems.find((y) => y.T === s.x.T)!;
      const v0 = sys.keys.map(() => 0n);
      for (const v of s.visits) v0[sys.index.get(symbolOf(s.g, R, v).key)!]++;
      const mp = minimalPolynomial(sys.image, v0);
      const ls = lengths(sys.image, sys.chords, v0, 3).map(String);
      results.push({ root: s.x.c.length, level: s.x.c.level, type: s.x.T, nugget: !!s.x.c.nugget, built: s.x.chain, f, minpoly: mp.coefficients, verified: mp.verified, lengths: ls,
        agrees: s.x.chain.every((b, k) => k + 1 >= ls.length || ls[k + 1] === String(b)) });
    }
    results.push({ system: { f, tried, below: found.filter((x) => x.c.level < f + 2).map((x) => `${x.c.length}@${x.c.level}`), gluing: systems.reduce((a, s) => a + gluingViolations(states[f], states[f + 2], s.sys.phi!, adj), 0), symbols: systems.map((s) => s.sys.keys.length), disagreed: systems.reduce((a, s) => a + s.sys.disagreed, 0), checked: systems.reduce((a, s) => a + s.sys.checked, 0), maxDepth: Math.max(...systems.map((s) => s.sys.maxDepth)) } });
    break;
  }
  if (!results.some((r) => r.system)) results.push({ system: null, tried });
  const line = { combo, floor: data.floor, seconds: Math.round((Date.now() - t0) / 1000), results };
  appendFileSync(outFile, JSON.stringify(line) + '\n');
  console.log(`${combo}: ${results.map((r: any) => r.system !== undefined ? (r.system ? `f${r.system.f} symbols ${r.system.symbols.join('+')}` : `no system (${JSON.stringify(r.tried)})`) : `${r.root}@${r.level}${r.nugget ? 'n' : ''} ${r.lengths ? `${r.lengths.slice(1).join('/')} vs ${r.built.join('/')}${r.agrees ? '' : ' DIFFER'}` : r.error}`).join('; ')} (${line.seconds} s)`);
}
