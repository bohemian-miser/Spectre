/**
 * The harmonic certificate for one chain: from a circuit A, the symbols of
 * its level-f arcs closed under phi's image, phi solved on all of them, the
 * image matrix, its minimal polynomial on A's vector, and the lengths it
 * gives against the circuits the build closes.
 *
 *   NODE_OPTIONS=--max-old-space-size=2500 node_modules/.bin/vite-node circuit-classes/harmonic-certificate.ts -- 140000001 6 2 303@4 [Delta]
 *   env R (patch radius, default 4), DEPTH (excursion depth, default 3), K (lengths to print, default 6)
 */
import { run } from '../src/pages/period/period';
import { Unfolder } from '../src/pages/harmonicProof/unfold';
import { PieceGraph, burial } from '../src/pages/harmonicProof/simulation';
import { close, symbolOf } from '../src/pages/harmonicProof/symbols';
import { apply, lengths, minimalPolynomial } from '../src/pages/harmonicProof/krylov';
import { harmonicStep } from '../src/pages/harmonicProof/chain';
import { gluingViolations } from '../src/pages/harmonicProof/csp';
import { adjacencies } from '../src/pages/harmonicProof/adjacency';
import { edgeOfPos, offsets } from '../src/pages/harmonicProof/simulation';
import type { HexType } from '../src/core';

const [combo, topArg, fArg, startArg, typeArg] = process.argv.slice(2).filter((a) => a !== '--');
const top = Number(topArg), f = Number(fArg);
const R = Number(process.env.R ?? 4), depth = Number(process.env.DEPTH ?? 3), K = Number(process.env.K ?? 6);
const T = (typeArg ?? 'Delta') as HexType;
const [sl, sn] = startArg.split('@').map(Number);
const states = run([0, 2, 3, 4, 6, 8], [...combo].map(Number), top).states;
const u = new Unfolder(states);
const buried = process.env.EMBED === '1' ? burial(T) : null;
if (process.env.EMBED === '1' && !buried) throw new Error(`no burial for ${T}`);
const g = new PieceGraph(buried ? buried.top : T);
const place = (vs: ReturnType<Unfolder['rawAt']>) => (buried ? vs.map((v) => ({ ...v, path: [...buried.prefix, ...v.path] })) : vs);
if (buried) console.log(`  the ${T} sits at slots ${buried.prefix.join('.')} of a ${buried.top}`);
const A = u.circuits(sn, T).find((c) => u.length(sn, T, c) === sl);
if (!A) throw new Error(`no ${sl}-chord circuit closes in a level-${sn} ${T}`);
const t0 = Date.now();
const sys = close(states, u, g, place(u.rawAt(sn, T, A, f)), { f, R, depth, recheck: 3, injective: process.env.INJ !== '0', log: (s) => console.log(`  ${s} (${((Date.now() - t0) / 1000).toFixed(0)} s)`) });
console.log(`${combo} ${sl}@${sn} in ${T}, f = ${f}, R = ${R}, depth ${depth}: ${sys.keys.length} symbols, closed ${sys.closed}${sys.failures.length ? ' (' + sys.failures.join('; ') + ')' : ''}`);
console.log(`  second occurrences compared ${sys.checked}, disagreeing ${sys.disagreed}; deepest excursion ${sys.maxDepth}`);
if (sys.closed) {
  const v0 = sys.keys.map(() => 0n);
  // A's vector: its raw visits counted by symbol
  for (const v of place(u.rawAt(sn, T, A, f))) v0[sys.index.get(symbolOf(g, R, v).key)!]++;
  const mp = minimalPolynomial(sys.image, v0);
  console.log(`  minimal polynomial of A's vector (x^0 .. x^${mp.degree}): ${mp.coefficients.join(' ')}; integral ${mp.integral}; checked on every coordinate ${mp.verified}`);
  console.log(`  lengths: ${lengths(sys.image, sys.chords, v0, K).join(' ')}`);
  // the actual members, walked with the same phi, against M^k v0 symbol for symbol
  const KC = Number(process.env.KC ?? 2);
  let visits = place(u.rawAt(sn, T, A, f));
  let v = v0.slice();
  for (let k = 1; k <= KC; k++) {
    const lo = states[f];
    const rot = visits.findIndex((x) => { const e = edgeOfPos(offsets(lo[x.type]), x.enter); return sys.phi!.get(x.type, e.j, e.i) !== undefined; });
    visits = [...visits.slice(rot), ...visits.slice(0, rot)];
    const st = harmonicStep(states, u, f, g, visits, sys.phi!.get);
    v = apply(sys.image, v);
    const actual = sys.keys.map(() => 0n);
    let unknown = 0;
    for (const x of st.loVisits) { const i = sys.index.get(symbolOf(g, R, x).key); if (i === undefined) unknown++; else actual[i]++; }
    const diff = actual.reduce((a, x, i) => a + (x !== v[i] ? 1 : 0), 0);
    console.log(`  member ${k}: walked length ${st.length} (closed ${st.closed}), symbols outside the closure ${unknown}, symbols whose count differs from M^k v ${diff}`);
    visits = st.loVisits;
  }
}
