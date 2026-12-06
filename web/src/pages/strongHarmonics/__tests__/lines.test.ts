import { describe, expect, it } from 'vitest';
import { HEX_TYPES } from '../../../core';
import { run } from '../../period/period';
import { adjacencies } from '../../harmonicProof/adjacency';
import { Unfolder } from '../../harmonicProof/unfold';
import { LineCounter, findMatch, lineKey, linesAt, liftsUnder, multiply, verdict } from '../lines';
import { crossingsOn, metaEdge } from '../metaEdge';

const RULE = [0, 2, 3, 4, 6, 8];
const s140 = run(RULE, [...'140000001'].map(Number), 6).states;
const u140 = new Unfolder(s140);

describe('lines', () => {
  it('are the routes of every type once: 17 tile-lines in 140000001', () => {
    const lines = linesAt(s140, 0);
    expect(lines.length).toBe(17);
    const half = HEX_TYPES.reduce((a, t) => a + s140[0][t].mate.length / 2, 0);
    expect(lines.length).toBe(half);
    expect(new Set(lines.map((l) => lineKey(l.type, l.p, l.q))).size).toBe(lines.length);
  });

  it('count a circuit without unfolding it, and the counts give its length', () => {
    const A = u140.circuits(4, 'Delta').find((c) => u140.length(4, 'Delta', c) === 303)!;
    for (const n of [0, 1, 2]) {
      const lc = new LineCounter(u140, n);
      const v = lc.circuit(4, 'Delta', A);
      expect(v.reduce((a, x, i) => a + x * lc.lines[i].tiles, 0)).toBe(303);
      // the same as counting its raw visits at level n
      const raw = u140.rawAt(4, 'Delta', A, n);
      expect(v.reduce((a, x) => a + x, 0)).toBe(raw.length);
    }
  });
});

describe('a match', () => {
  it('agrees from both sides of every edge', () => {
    const m = findMatch(s140, 0, [], linesAt(s140, 0))!;
    expect(m).not.toBeNull();
    for (const a of adjacencies()) {
      const mm = s140[0][a.T].perEdge[a.j], M = s140[2][a.T].perEdge[a.j];
      for (let i = 0; i < mm; i++) {
        const x = m.match.get(a.T, a.j, i), y = m.match.get(a.U, a.jj, mm - 1 - i);
        if (x !== undefined && y !== undefined) expect(x).toBe(M - 1 - y);
      }
    }
  });

  it('is one-to-one on each edge', () => {
    const m = findMatch(s140, 1, [], linesAt(s140, 1))!;
    for (const T of HEX_TYPES) for (let j = 0; j < 6; j++) {
      const vals = Array.from({ length: s140[1][T].perEdge[j] }, (_, i) => m.match.get(T, j, i)).filter((x) => x !== undefined);
      expect(new Set(vals).size).toBe(vals.length);
    }
  });

  it('marks a line as lifting exactly when its route two levels up ends at the exit stand-in', () => {
    const lines = linesAt(s140, 0);
    const m = findMatch(s140, 0, [], lines)!;
    const L = liftsUnder(s140, 0, m.match, u140);
    // every kept line lifts, and the rows give routes of whole tiles
    for (const k of m.kept) expect(L.lifts[L.index.get(k)!]).toBe(true);
    L.rows.forEach((r, i) => {
      if (!r) return;
      const tiles = r.reduce((a, [j, c]) => a + c * lines[j].tiles, 0);
      expect(tiles).toBeGreaterThan(0);
      void i;
    });
  });
});

describe('a match whose search rejects lines', () => {
  // From level 0 to level 1 (passed as the levels n and n + 2) some edges with a crossing on the tile have
  // none on the supertile (Theta's edge 3 in 110000001), so lines through them cannot be kept and those
  // crossings have nothing to stand for them. The search used to give them an empty choice and fail at the end.
  it('is found, leaves crossings with no counterpart unmatched, and agrees from both sides of every edge', () => {
    for (const combo of ['110000001', '140000001', '120000001']) {
      const st = run(RULE, [...combo].map(Number), 1).states;
      const s = [st[0], st[0], st[1]];
      if (combo === '110000001') expect(st[1].Theta.perEdge[3]).toBe(0);
      const m = findMatch(s, 0, [], linesAt(s, 0))!;
      expect(m).not.toBeNull();
      expect(m.kept.size).toBeLessThan(linesAt(s, 0).length);
      for (const a of adjacencies()) {
        const mm = s[0][a.T].perEdge[a.j], M = s[2][a.T].perEdge[a.j];
        for (let i = 0; i < mm; i++) {
          const x = m.match.get(a.T, a.j, i), y = m.match.get(a.U, a.jj, mm - 1 - i);
          expect(x === undefined, `${combo} ${a.T}.${a.j}`).toBe(M === 0);
          if (x !== undefined && y !== undefined) expect(x).toBe(M - 1 - y);
        }
      }
    }
  });
});

describe('strong harmonics', () => {
  it('the 303 of 140000001 is not one at n = 0', () => {
    const A = u140.circuits(4, 'Delta').find((c) => u140.length(4, 'Delta', c) === 303)!;
    const lc = new LineCounter(u140, 0);
    const vd = verdict(s140, 0, lc.circuit(4, 'Delta', A), u140);
    expect(vd.strong).toBe(false);
    expect(vd.failing.length).toBeGreaterThan(0);
  });

  it('the 60 of 110000001 is one at n = 2, and M v is the 2,244 two levels up', () => {
    const s = run(RULE, [...'110000001'].map(Number), 7).states;
    const u = new Unfolder(s);
    const lc = new LineCounter(u, 2);
    const A = u.circuits(5, 'Delta').find((c) => u.length(5, 'Delta', c) === 60)!;
    const B = u.circuits(7, 'Delta').find((c) => u.length(7, 'Delta', c) === 2244)!;
    const vb = lc.circuit(7, 'Delta', B);
    const vd = verdict(s, 2, lc.circuit(5, 'Delta', A), u, vb);
    expect(vd.strong).toBe(true);
    expect(vd.kind).toBe('target');
    expect(vd.mv).toEqual(vb);
  }, 60000);

  it('multiplies rows by counts', () => {
    expect(multiply([[[0, 1], [1, 2]], [[1, 3]]], [2, 1])).toEqual([2, 7]);
    expect(multiply([null, [[1, 1]]], [1, 0])).toBeNull();
  });
});

describe('meta-edges', () => {
  it('have as many crossings as the border says, at every level', () => {
    for (const T of HEX_TYPES) for (let j = 0; j < 6; j++) for (const k of [0, 1, 2, 3]) {
      expect(crossingsOn(T, j, k, RULE).length).toBe(s140[k][T].perEdge[j]);
    }
  });
  it('are made of tile edges that lie on the supertile edge, one per part at level 1', () => {
    expect(metaEdge('Delta', 2, 0)).toEqual([{ path: [], type: 'Delta', edge: 2 }]);
    expect(metaEdge('Delta', 2, 1).length).toBeGreaterThan(1);
  });
});
