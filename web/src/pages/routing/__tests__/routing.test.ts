import { describe, expect, it } from 'vitest';
import { HEX_TYPES, buildSystem, flatten, transPt, type HexType } from '../../../core';
import { HEX_OUTLINE } from '../../../lib/hexBoard';
import { run } from '../../period/period';
import { Unfolder } from '../../harmonicProof/unfold';
import { edgeOfPos, offsets } from '../../harmonicProof/simulation';
import { crossingsOn, metaEdge } from '../../strongHarmonics/metaEdge';
import { PAIRS, block, compose, matchUp, pairTable, routes, startOf, strandTiles, summarise } from '../routing';

const RULE = [0, 2, 3, 4, 6, 8];
const states = run(RULE, [...'110000001'].map(Number), 4).states;
const u = new Unfolder(states);

describe('routing', () => {
  it('has 15 pairs of edges', () => {
    expect(PAIRS.length).toBe(15);
    expect(new Set(PAIRS.map((p) => p.join())).size).toBe(15);
  });

  it('at level 0 is the tile chords', () => {
    const r0 = routes(states, 0, matchUp(states, 0)!);
    for (const T of HEX_TYPES) {
      const b = states[0][T];
      const o = offsets(b);
      for (let e = 0; e < 6; e++) {
        expect(r0[T][e]).toBe(b.perEdge[e] ? edgeOfPos(o, b.mate[o[e]]).j : -1);
      }
      expect(pairTable(states, 0, matchUp(states, 0)!)[T].reduce((a, x) => a + x, 0)).toBe(b.mate.length / 2);
    }
  });

  it('at level 2 agrees with a walk through the built supertile', () => {
    const m = matchUp(states, 2)!;
    const r2 = routes(states, 2, m);
    for (const T of HEX_TYPES) {
      const tiles = flatten(buildSystem('hex', 2)[T]);
      const byId = new Map(tiles.map((t) => [t.id, t]));
      const mid = (id: string, e: number) => { const t = byId.get(id)!; const p = transPt(t.xform, HEX_OUTLINE[e]), q = transPt(t.xform, HEX_OUTLINE[(e + 1) % 6]); return `${((p.x + q.x) / 2).toFixed(3)},${((p.y + q.y) / 2).toFixed(3)}`; };
      const at = new Map<string, { id: string; e: number }[]>();
      for (const t of tiles) for (let e = 0; e < 6; e++) { const k = mid(t.id, e); (at.get(k) ?? at.set(k, []).get(k)!).push({ id: t.id, e }); }
      for (let e = 0; e < 6; e++) {
        const p = startOf(states, 2, m, T, e);
        if (p < 0) { expect(r2[T][e]).toBe(-1); continue; }
        const c = crossingsOn(T, e, 2, RULE)[p - offsets(states[2][T])[e]];
        let id = c.path.join('.'), edge = c.edge, n = 0;
        for (;;) {
          const t = byId.get(id)!;
          const o = offsets(states[0][t.type as HexType]);
          const x = edgeOfPos(o, states[0][t.type as HexType].mate[o[edge]]).j;
          n++;
          const nb = (at.get(mid(id, x)) ?? []).filter((y) => y.id !== id);
          if (!nb.length) { expect(metaEdge(T, r2[T][e], 2).some((q) => q.path.join('.') === id && q.edge === x)).toBe(true); break; }
          id = nb[0].id; edge = nb[0].e;
        }
        // the strand drawn on the page is the same walk
        const steps = strandTiles(u, 2, T, p);
        expect(steps.length).toBe(n);
        expect(steps.length).toBe(states[2][T].chords[p]);
      }
    }
  });

  it('counts each strand once in the pair table, and agrees with the routes', () => {
    const m = matchUp(states, 2)!;
    const r2 = routes(states, 2, m);
    const t = pairTable(states, 2, m);
    for (const T of HEX_TYPES) {
      const b = block(r2, T);
      PAIRS.forEach(([e, f], i) => {
        if (t[T][i]) expect(b[e][f] || b[f][e]).toBe(1);
        if (b[e][f] || b[f][e]) expect(t[T][i]).toBeGreaterThan(0);
      });
    }
  });

  it('sums a combination up', () => {
    const s = summarise(states, RULE);
    expect(s.rows).toBeLessThanOrEqual(54);
    expect(s.crossedSame).toBeLessThanOrEqual(s.crossed);
    expect(s.crossed).toBe(HEX_TYPES.reduce((a, T) => a + states[0][T].mate.length, 0));
    expect(s.composeSame).not.toBeNull();
    expect(s.composeSame!).toBeLessThanOrEqual(s.crossed);
  });
});

describe('one level up', () => {
  it('matches every crossing whose supertile edge has crossings, and leaves the rest', () => {
    const m = matchUp(states, 1)!;
    const r1 = routes(states, 1, m);
    for (const T of HEX_TYPES) for (let e = 0; e < 6; e++) {
      expect(r1[T][e] >= 0, `${T}.${e}`).toBe(states[0][T].perEdge[e] > 0 && states[1][T].perEdge[e] > 0);
    }
  });
});

describe('composing', () => {
  const m2 = matchUp(states, 2)!;
  const r0 = routes(states, 0, matchUp(states, 0)!);
  const r2 = routes(states, 2, m2);

  it('the tile chords, run through the tiles of a level-2 supertile, give the level-2 routing', () => {
    const c = compose(states, m2, r0, RULE);
    for (const T of HEX_TYPES) expect(c.through[T]).toEqual(r2[T]);
  });

  it('starts the real level-4 strand at the matched crossing inside the matched piece, and reads where it leaves', () => {
    const c = compose(states, m2, r2, RULE);
    for (const T of HEX_TYPES) for (let e = 0; e < 6; e++) {
      const p = c.starts[T][e];
      if (p < 0) { expect(r0[T][e] < 0 || m2.get(T, e, 0) === undefined).toBe(true); continue; }
      const piece = crossingsOn(T, e, 2, RULE)[m2.get(T, e, 0)!];
      const steps = strandTiles(u, 4, T, p);
      expect(steps[0].path.slice(0, 2)).toEqual([...piece.path]);
      const last = steps[steps.length - 1];
      expect(metaEdge(T, c.direct[T][e], 4).some((q) => q.path.join('.') === last.path.join('.') && q.edge === last.exit)).toBe(true);
      // the walk through the pieces starts in the same piece
      expect(c.walks[T][e]![0].path).toEqual([...piece.path]);
    }
  });
});
