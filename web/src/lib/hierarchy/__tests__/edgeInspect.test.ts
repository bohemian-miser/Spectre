import { describe, expect, it } from 'vitest';
import { HEX_TYPES, type HexType } from '../../../core';
import { adjacencies } from '../../../pages/harmonicProof/adjacency';
import { baseState, step, type State } from '../../../pages/period/period';
import { certainPokes, depokeSteps, depokedState } from '../depoke';
import { edgeNeighbours, inspectEdge, type Join } from '../edgeInspect';

const RULE = [2, 5, 8], COMBO = '001010110';
const SIDES = [0, 1, 2, 3, 4, 5];

/** A level's state after k steps of `depokeSteps`, every type. */
function stateAfter(level: number, k: number): State {
  let raw = baseState(RULE, [...COMBO].map(Number));
  for (let l = 0; l < level; l++) raw = step(raw).state;
  return Object.fromEntries(HEX_TYPES.map((T) => {
    const s = depokeSteps(RULE, COMBO, level, T);
    return [T, k === 0 || s.length === 0 ? raw[T] : s[Math.min(k, s.length) - 1].state];
  })) as unknown as State;
}

describe('inspectEdge', () => {
  it('lists as neighbours exactly the (type, side) pairs of adjacencies()', () => {
    const adj = adjacencies();
    const st = depokedState(RULE, COMBO, 4);
    let total = 0;
    for (const T of HEX_TYPES) for (const j of SIDES) {
      const want = adj.filter((a) => a.T === T && a.j === j).map((a) => `${a.U}.${a.jj}`).sort();
      expect(edgeNeighbours(T, j).map((n) => `${n.type}.${n.edge}`).sort()).toEqual(want);
      expect(inspectEdge(st, T, j).neighbours.map((g) => `${g.neighbour.type}.${g.neighbour.edge}`).sort()).toEqual(want);
      total += want.length;
    }
    expect(total).toBe(adj.length);
  });

  it('reads every join from the two metatiles with crossings matched', () => {
    const st = stateAfter(3, 1);
    for (const T of HEX_TYPES) for (const j of SIDES) {
      const x = inspectEdge(st, T, j);
      for (const g of x.neighbours) {
        // a join back to the side is mutual, in either metatile
        g.joins.forEach((y: Join, i) => { if (y.kind === 'back') expect(g.joins[y.to]).toEqual({ kind: 'back', to: i }); });
        // crossing i of T is crossing m − 1 − i of the neighbour
        const U = st[g.neighbour.type];
        const o = U.perEdge.slice(0, g.neighbour.edge).reduce((a, b) => a + b, 0);
        g.joins.forEach((y, i) => {
          const q = U.mate[o + x.m - 1 - i];
          if (y.kind === 'back') expect(q).toBe(o + x.m - 1 - y.to);
          else expect(q < o || q >= o + x.m).toBe(true);
        });
      }
    }
  });

  it('counts the pairs every neighbour closes as the certain pokes of D8', () => {
    // D8 read straight off the mates: a pair where T has no turn and every (U, jj) of adjacencies() has one.
    // (certainPokes walks edge classes and counts the pairs of an edge that meets itself, Psi.4, once each way round.)
    const adj = adjacencies();
    for (const [level, k] of [[2, 0], [3, 0], [3, 1], [4, 2]] as const) {
      const st = stateAfter(level, k);
      const off = (T: HexType, j: number): number => st[T].perEdge.slice(0, j).reduce((a, b) => a + b, 0);
      const turn = (T: HexType, j: number, i: number): boolean => st[T].mate[off(T, j) + i] === off(T, j) + i + 1;
      let n = 0, want = 0;
      for (const T of HEX_TYPES) for (const j of SIDES) {
        n += inspectEdge(st, T, j).removable;
        const m = st[T].perEdge[j], across = adj.filter((a) => a.T === T && a.j === j);
        for (let i = 0; i + 1 < m; i++) if (!turn(T, j, i) && across.every((a) => turn(a.U, a.jj, m - 2 - i))) want++;
      }
      expect(n).toBe(want);
      expect(n).toBeLessThanOrEqual(certainPokes(st).certain);
    }
    let left = 0;
    const stable = depokedState(RULE, COMBO, 4);
    for (const T of HEX_TYPES) for (const j of SIDES) left += inspectEdge(stable, T, j).removable;
    expect(left).toBe(0);
  });

  it('closes a circle across the side only where both have U-turns', () => {
    const st = stateAfter(3, 0);
    for (const T of HEX_TYPES) for (const j of SIDES) {
      const x = inspectEdge(st, T, j);
      for (const g of x.neighbours) for (const c of g.circles) {
        expect(c.length % 2).toBe(0);
        for (let k = 0; k < c.length; k += 2) {
          expect(x.near[c[k]]).toEqual({ kind: 'back', to: c[k + 1] });
          expect(g.joins[c[k + 1]]).toEqual({ kind: 'back', to: c[(k + 2) % c.length] });
        }
      }
    }
  });
});
