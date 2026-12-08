import { describe, expect, it } from 'vitest';
import { HEX_TYPES } from '../../../core';
import { baseState, compose, step, type State } from '../../../pages/period/period';
import { depokedState } from '../depoke';
import { NeighbourDependent, depokedCircuits, depokedTiles } from '../tileCount';

/** Rule 258 repeats once depoked; 128 · 000000001 has circuits at every level; 023468 does not repeat. */
const WORLDS = [
  { rule: [2, 5, 8], combo: '001010110', top: 4 },
  { rule: [2, 5, 8], combo: '011010110', top: 4 },
  { rule: [2, 5, 8], combo: '000000000', top: 4 },
  { rule: [1, 2, 8], combo: '000000001', top: 5 },
  { rule: [0, 2, 3, 4, 6, 8], combo: '110000001', top: 4 },
];

/** Tile counts of the circuits closing inside the full supertiles, levels 1 to `top`. */
function rawSizes(rule: readonly number[], combo: string, top: number): Set<bigint> {
  const out = new Set<bigint>();
  let raw: State = baseState(rule, [...combo].map(Number));
  for (let level = 1; level <= top; level++) {
    for (const T of HEX_TYPES) {
      const c = compose(raw, T);
      const typeOf = new Map(c.kids.map((k) => [k.slot, k.type]));
      for (const w of c.circuits) out.add(w.reduce((a, e) => a + BigInt(raw[typeOf.get(e.slot)!].chords[e.pos]), 0n));
    }
    raw = step(raw).state;
  }
  return out;
}

const depokedSizes = (rule: readonly number[], combo: string, top: number): Set<bigint> => {
  const out = new Set<bigint>();
  for (let level = 0; level <= top; level++) for (const c of depokedCircuits(rule, combo, level)) out.add(c.tiles);
  return out;
};

describe.each(WORLDS)('tile counts, $rule · $combo', ({ rule, combo, top }) => {
  it('every circuit size of the full supertiles occurs depoked by the same level, and every depoked one in the full supertiles within two levels more', () => {
    const dep = depokedSizes(rule, combo, top);
    for (const n of rawSizes(rule, combo, top)) expect(dep).toContain(n);
    const raw = rawSizes(rule, combo, top + 2);
    for (const n of dep) expect(raw).toContain(n);
  }, 120_000);

  it('a count for both ends of every depoked line, more than none', () => {
    for (let level = 0; level <= top; level++) {
      const t = depokedTiles(rule, combo, level), d = depokedState(rule, combo, level);
      for (const T of HEX_TYPES) {
        expect(t[T].length).toBe(d[T].mate.length);
        t[T].forEach((n, p) => { expect(t[T][d[T].mate[p]]).toBe(n); expect(n > 0n).toBe(true); });
      }
    }
  }, 120_000);
});

describe('258 · 001010110', () => {
  it('the depoked lines repeat with period 2 while their counts grow', () => {
    const a = depokedTiles([2, 5, 8], '001010110', 4), b = depokedTiles([2, 5, 8], '001010110', 6);
    let grew = false;
    for (const T of HEX_TYPES) {
      expect(b[T].length).toBe(a[T].length);
      a[T].forEach((n, p) => { expect(b[T][p] >= n).toBe(true); if (b[T][p] > n) grew = true; });
    }
    expect(grew).toBe(true);
  });
});

describe('01234568 · 400420040', () => {
  it('has a pair whose neighbours hold turns of different tile counts', () => {
    expect(() => depokedTiles([0, 1, 2, 3, 4, 5, 6, 8], '400420040', 1)).toThrow(NeighbourDependent);
  });
});
