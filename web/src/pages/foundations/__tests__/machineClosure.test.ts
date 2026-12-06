/**
 * The closure check on hand-made machines: an equation whose two sides
 * unfold alike passes, one whose sides move differently or end in different
 * exact maps fails, and a chain composes through a weld that reverses
 * digits.
 */
import { describe, expect, it } from 'vitest';
import { checkClosure, type Machine } from '../machineClosure';

function machine(rows: [number, [number, number, number][]][], base: [number, number[]][], edges: [number, string, string][]): Machine {
  return {
    rows: new Map(rows),
    base: new Map(base.map(([c, m]) => [c, Int32Array.from(m)])),
    edges: new Map(edges.map(([c, from, to]) => [c, { from, to }])),
    splits: 0,
    baseConflicts: 0,
  };
}

describe('checkClosure', () => {
  // class 1 loops on itself through digits (0,0) and (1,1), exact map identity on 2 points
  const m = machine(
    [[1, [[0, 0, 1], [1, 1, 1]]], [2, [[0, 0, 2]]], [3, [[0, 1, 3], [1, 0, 3]]]],
    [[1, [0, 1]], [2, [0, -1]], [3, [1, 0]]],
    [[1, 'a', 'a'], [2, 'a', 'a'], [3, 'a', 'a']],
  );
  const parts = () => 2;

  it('passes an equation whose sides are one class', () => {
    const r = checkClosure(m, [{ label: 'x', lhs: [{ kind: 'one', q: 1 }], rhs: [{ kind: 'one', q: 1 }] }], parts);
    expect(r.moveMismatches).toEqual([]);
    expect(r.baseMismatches).toEqual([]);
  });

  it('fails when the sides move differently', () => {
    const r = checkClosure(m, [{ label: 'x', lhs: [{ kind: 'one', q: 1 }], rhs: [{ kind: 'one', q: 2 }] }], parts);
    expect(r.baseMismatches.length + r.moveMismatches.length).toBeGreaterThan(0);
  });

  it('composes a chain through a weld that reverses digits', () => {
    // identity ; rev ; swap = identity (rev and swap both send 0 <-> 1)
    const r = checkClosure(m, [{ label: 'x', lhs: [{ kind: 'one', q: 1 }], rhs: [{ kind: 'chain', q: 1, r: 3 }] }], parts);
    expect(r.moveMismatches).toEqual([]);
    expect(r.baseMismatches).toEqual([]);
  });
});
