import { describe, expect, it } from 'vitest';

import { run } from '../../period/period';
import { adjacencies } from '../adjacency';
import { walkPieces } from '../chain';
import { lengths, minimalPolynomial } from '../krylov';
import { patchKey } from '../patch';
import { PieceGraph, edgeOfPos, offsets } from '../simulation';
import { Unfolder } from '../unfold';

const states = run([0, 2, 3, 4, 6, 8], [...'140000001'].map(Number), 5).states;
const u = new Unfolder(states);

describe('adjacency closure', () => {
  it('is symmetric and every pair has matching crossings at every level', () => {
    const adj = adjacencies();
    const keys = new Set(adj.map((a) => `${a.T}.${a.j}|${a.U}.${a.jj}`));
    for (const a of adj) expect(keys.has(`${a.U}.${a.jj}|${a.T}.${a.j}`)).toBe(true);
    for (const s of states) for (const a of adj) expect(s[a.T].perEdge[a.j]).toBe(s[a.U].perEdge[a.jj]);
  });
});

describe('circuits from the borders', () => {
  const circuits = u.circuits(4, 'Delta').map((c) => ({ c, len: u.length(4, 'Delta', c) }));
  it('finds the 303 of 140000001 at level 4', () => {
    expect(circuits.map((x) => x.len)).toContain(303);
  });
  it('keeps the chord count at every level it is read at', () => {
    const { c } = circuits.find((x) => x.len === 303)!;
    for (let f = 0; f < 4; f++) {
      const raw = u.rawAt(4, 'Delta', c, f);
      expect(raw.reduce((a, v) => a + states[f][v.type].chords[v.enter], 0)).toBe(303);
    }
  });
  it('walks the same circuit on its own pieces at the level read', () => {
    const { c } = circuits.find((x) => x.len === 303)!;
    const g = new PieceGraph('Delta');
    for (const f of [1, 2]) {
      const raw = u.rawAt(4, 'Delta', c, f);
      const e = edgeOfPos(offsets(states[f][raw[0].type]), raw[0].enter);
      const w = walkPieces(states, f, g, raw[0].path.join('.'), e.j, e.i);
      expect(w.closed).toBe(true);
      expect(w.visits.map((v) => `${v.path.join('.')}:${v.enter}>${v.exit}`)).toEqual(raw.map((v) => `${v.path.join('.')}:${v.enter}>${v.exit}`));
    }
  });
});

describe('patch keys', () => {
  it('grow with the radius and agree for one piece', () => {
    const g = new PieceGraph('Delta');
    const id = '1.4.2';
    expect(patchKey(g, id, 2)).toBe(patchKey(new PieceGraph('Delta'), id, 2));
    expect(patchKey(g, id, 2).length).toBeGreaterThan(patchKey(g, id, 1).length);
  });
});

describe('minimal polynomial', () => {
  it('of the Fibonacci matrix is x^2 - x - 1, checked exactly', () => {
    // symbol 0 -> 0 1, symbol 1 -> 0
    const image = [[[0, 1], [1, 1]], [[0, 1]]] as [number, number][][];
    const mp = minimalPolynomial(image, [1n, 0n]);
    expect(mp.coefficients).toEqual(['-1', '-1', '1']);
    expect(mp.verified).toBe(true);
    expect(lengths(image, [1, 1], [1n, 0n], 5)).toEqual([1n, 2n, 3n, 5n, 8n, 13n]);
  });
});

describe('a certificate, end to end', () => {
  it('closes the chain of the 9 of 000000000 at f = 0 and gives its harmonics and recurrence', async () => {
    const { close, symbolOf } = await import('../symbols');
    const { gluingViolations } = await import('../csp');
    const s0 = run([0, 2, 3, 4, 6, 8], [...'000000000'].map(Number), 4).states;
    const u0 = new Unfolder(s0);
    const g = new PieceGraph('Delta');
    const A = u0.circuits(2, 'Delta').find((c) => u0.length(2, 'Delta', c) === 9)!;
    const start = u0.rawAt(2, 'Delta', A, 0);
    const sys = close(s0, u0, g, start, { f: 0, R: 6, depth: 3 });
    expect(sys.closed).toBe(true);
    expect(gluingViolations(s0[0], s0[2], sys.phi!, adjacencies())).toBe(0);
    const v0 = sys.keys.map(() => 0n);
    for (const v of start) v0[sys.index.get(symbolOf(g, 6, v).key)!]++;
    expect(lengths(sys.image, sys.chords, v0, 3)).toEqual([9n, 189n, 3789n, 75609n]);
    const mp = minimalPolynomial(sys.image, v0);
    expect(mp.verified).toBe(true);
    // x^k (x - 1)(x^2 - 20x + 1) = x^k (x^3 - 21x^2 + 21x - 1)
    expect(mp.coefficients.slice(-4)).toEqual(['-1', '21', '-21', '1']);
  }, 120000);
});
