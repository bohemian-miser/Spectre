/**
 * Raw visits of a circuit A at level f and of a circuit B at level f + 2, as
 * piece paths with entry and exit crossings (edge.index), for comparing a pair by eye.
 *
 *   node_modules/.bin/vite-node circuit-classes/harmonic-raw-visits.ts -- 120000001 7 3 69@5 5181@7
 */
import { run } from '../src/pages/period/period';
import { Unfolder } from '../src/pages/harmonicProof/unfold';
import { edgeOfPos, offsets } from '../src/pages/harmonicProof/simulation';
import type { HexType } from '../src/core';
const [combo, top, fa, a, b] = process.argv.slice(2).filter((x) => x !== '--');
const f = Number(fa), T: HexType = 'Delta';
const states = run([0,2,3,4,6,8], [...combo].map(Number), Number(top)).states;
const u = new Unfolder(states);
const show = (len: number, lvl: number, k: number) => {
  const c = u.circuits(lvl, T).find((w) => u.length(lvl, T, w) === len)!;
  return u.rawAt(lvl, T, c, k).map((v) => { const o = offsets(states[k][v.type]); const x = edgeOfPos(o, v.enter), y = edgeOfPos(o, v.exit); return `${v.path.join('')}[${x.j}.${x.i}>${y.j}.${y.i}]`; }).join(' ');
};
const [al, an] = a.split('@').map(Number), [bl, bn] = b.split('@').map(Number);
console.log('A', show(al, an, f));
console.log('B', show(bl, bn, f + 2));
