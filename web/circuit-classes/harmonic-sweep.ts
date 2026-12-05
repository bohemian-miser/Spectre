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
  const results: unknown[] = [];
  for (const c of roots) {
    // the build's chain from this root: harmonic of harmonic of ...
    const chain: number[] = [];
    for (let cur: Closing | undefined = c; cur;) {
      const id: number = cur.id;
      cur = closings.find((x) => x.status === 'harmonic' && x.of === id);
      if (cur) chain.push(cur.length);
    }
    let T: HexType | null = null;
    let A: [number, number, number][] | undefined;
    for (const t of HEX_TYPES) {
      A = u.circuits(c.level, t).find((w) => u.length(c.level, t, w) === c.length);
      if (A) { T = t; break; }
    }
    if (!T || !A) { results.push({ root: c.length, level: c.level, error: 'not found in any type' }); continue; }
    const tried: unknown[] = [];
    let ok: unknown = null;
    for (let f = 1; f <= Math.min(4, c.level - 1); f++) {
      if (f + 2 > states.length - 1) break;
      const g = new PieceGraph(T);
      const start = u.rawAt(c.level, T, A, f);
      const sys = close(states, u, g, start, { f, R, depth, maxSymbols, recheck: 2 });
      if (!sys.closed) { tried.push({ f, symbols: sys.keys.length, why: sys.failures[0] }); continue; }
      const v0 = sys.keys.map(() => 0n);
      for (const v of start) v0[sys.index.get(symbolOf(g, R, v).key)!]++;
      const mp = minimalPolynomial(sys.image, v0);
      const ls = lengths(sys.image, sys.chords, v0, 3).map(String);
      ok = { f, symbols: sys.keys.length, disagreed: sys.disagreed, checked: sys.checked, maxDepth: sys.maxDepth, minpoly: mp.coefficients, verified: mp.verified, lengths: ls };
      break;
    }
    results.push({ root: c.length, level: c.level, type: T, nugget: !!c.nugget, built: chain, certificate: ok, tried });
  }
  const line = { combo, floor: data.floor, seconds: Math.round((Date.now() - t0) / 1000), results };
  appendFileSync(outFile, JSON.stringify(line) + '\n');
  console.log(`${combo}: ${results.map((r: any) => `${r.root}@${r.level}${r.nugget ? 'n' : ''} ${r.certificate ? `f${r.certificate.f} ${r.certificate.lengths.slice(1).join('/')} vs ${r.built.join('/')}` : 'no'}`).join('; ')} (${line.seconds} s)`);
}
