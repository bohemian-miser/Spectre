import { describe, expect, it } from 'vitest';
import { addressFromId, type StrandState } from '../../../core';
import { findCircuits } from '../../repeats/circuit';
import { backwards, mirrored } from '../../repeats/word';
import { strandFrom, surrounded, walkerOf } from '../lift';
import { apart, broken, forget, handedForm, hierarchiesOf, mirrorForm, placedIn, reach, sameRound, startsOver, supertilesOf, visitsOf } from '../starts';
import { ringForm } from '../template';

const RULE = [0, 2, 3, 4, 6, 8];
const walker = walkerOf(RULE, '140000001');

function circuitOf(level: number, length: number): readonly StrandState[] {
  const [hit] = findCircuits({ subset: RULE, combo: walker.combo, level, length });
  return strandFrom(walker, { address: addressFromId(hit.root, hit.id), entry: hit.entry }, length + 1)!.states;
}

const c60 = circuitOf(3, 60);
const c57 = circuitOf(5, 57);
const stacks57 = hierarchiesOf(walker, c57, 5).stacks;
/** The 57 in the first stack it occurs in, off the boundary of its root. */
const base57 = surrounded(placedIn(walker, c57[0], stacks57[0], 58).states);
const under57 = startsOver(walker, base57, { levels: 1, cap: 30000, budget: 1e9 });
const longest = (n: number): readonly StrandState[] => strandFrom(walker, under57.strands.find((s) => s.end === 'circuit' && s.length === n)!.start, 30000)!.states;

describe('hierarchiesOf', () => {
  it('finds the nine stacks of height 3 the 60 occurs in, and places it in each', () => {
    const { stacks, cut } = hierarchiesOf(walker, c60, 4);
    expect(stacks.map((s) => s.length)).toEqual(new Array(9).fill(3));
    // and nine more where it lies across a boundary that takes more than four levels to close
    expect(cut).toBe(9);
    const word = strandFrom(walker, c60[0], 61)!.word;
    for (const stack of stacks) expect(placedIn(walker, c60[0], stack, 61)).toMatchObject({ end: 'circuit', word });
  });

  it('finds none below the height a circuit needs, and more the higher it may go', () => {
    // the 57 runs round a point where three level-4 supertiles meet
    expect(hierarchiesOf(walker, c57, 4).stacks).toHaveLength(0);
    expect(stacks57).toHaveLength(480);
    expect(stacks57.every((s) => s.length === 5)).toBe(true);
    expect(hierarchiesOf(walker, c57, 5).cut).toBeGreaterThan(0);
  });
});

describe('startsOver', () => {
  it('counts every choice under the 57 once, most of them on the 447', () => {
    expect(under57.complete).toBe(true);
    expect(under57.tiles).toBe(42);
    expect(under57.drawn).toBe(under57.choices);
    expect(under57.strands.reduce((a, s) => a + s.drawn, 0)).toBe(under57.choices);
    expect(under57.strands.reduce((a, s) => a + s.starts, 0)).toBe(under57.choices);
    const top = [...under57.strands].sort((a, b) => b.drawn - a.drawn)[0];
    expect(top).toMatchObject({ end: 'circuit', length: 447, tiles: 42 });
    expect(top.drawn / under57.drawn).toBeCloseTo(0.591, 3);
    expect(top.bySlots.reduce((a, b) => a + b, 0)).toBe(top.drawn);
  });

  it('stops at the budget with a sample', () => {
    const r = startsOver(walker, base57, { levels: 2, cap: 30000, budget: 2000 });
    expect(r.complete).toBe(false);
    expect(r.drawn).toBeLessThan(r.choices);
    expect(r.strands.reduce((a, s) => a + s.drawn, 0)).toBe(r.drawn);
  });

  it('with no level put under, gives the strands through the tiles themselves', () => {
    const r = startsOver(walker, base57, { levels: 0, cap: 30000, budget: 1e9 });
    const self = r.strands.find((s) => s.length === 57)!;
    expect(self.tiles).toBe(42);
    expect(self.starts).toBe(2 * 57);
  });
});

describe('forget', () => {
  it('leaves a strand as it is when no level is dropped', () => {
    const f = forget(walker, base57, 0);
    expect(f.raw).toBe(57);
    expect(sameRound(f.visits, visitsOf(walker, base57))).toBe(1);
    expect(broken(walker, f.visits)).toBe(0);
  });

  it('leaves nothing of a circuit inside one supertile', () => {
    expect(forget(walker, c60, 3)).toEqual({ raw: 0, visits: [] });
  });

  it('does not turn the 447 back into the 57: one level forgotten leaves 84 visits that are no strand', () => {
    const f = forget(walker, longest(447), 1);
    expect(f.visits).toHaveLength(84);
    expect(f.raw).toBe(126);
    expect(broken(walker, f.visits)).toBeGreaterThan(0);
    expect(sameRound(f.visits, visitsOf(walker, base57))).toBe(0);
    expect(f.visits.reduce((a, v) => a + v.tiles, 0)).toBe(447);
  });

  it('reads the 447 three levels up as the 57 two levels up, address for address', () => {
    const up = forget(walker, longest(447), 3).visits;
    const below = forget(walker, base57, 2).visits;
    expect(below).toHaveLength(3);
    expect(sameRound(up, below)).toBe(1);
    expect(sameRound(forget(walker, longest(447), 2).visits, forget(walker, base57, 1).visits)).toBe(0);
  });
});

describe('forget, where it is exact', () => {
  it('turns the 513 of 000000000 back into the 27 it was found under, two levels up, tile for tile', () => {
    const zero = walkerOf(RULE, '000000000');
    const [hit] = findCircuits({ subset: RULE, combo: '000000000', level: 3, length: 27 });
    const c27 = surrounded(strandFrom(zero, { address: addressFromId(hit.root, hit.id), entry: hit.entry }, 28)!.states);
    const under = startsOver(zero, c27, { levels: 2, cap: 30000, budget: 1e9 });
    const d = strandFrom(zero, under.strands.find((s) => s.end === 'circuit' && s.length === 513)!.start, 30000)!.states;
    const two = forget(zero, d, 2).visits;
    expect(broken(zero, two)).toBe(0);
    expect(sameRound(two, visitsOf(zero, c27))).toBe(1);
    // one level is not enough
    expect(broken(zero, forget(zero, d, 1).visits)).toBeGreaterThan(0);
  });
});

describe('reach', () => {
  it('measures the 447 one level up against the 57: over every tile, and up to two steps off', () => {
    const r = reach(supertilesOf(base57, 0), supertilesOf(longest(447), 1), 4);
    expect(r.there).toEqual([42, 0, 0, 0, 0, 0]);
    expect(r.back.slice(0, 3)).toEqual([42, 15, 6]);
    expect(apart(r)).toBe(2);
  });

  it('counts tiles further than it looks as one step more', () => {
    const r = reach(supertilesOf(base57, 0), supertilesOf([base57[30]], 0), 1);
    expect(apart(r)).toBe(2);
  });
});

describe('handedForm', () => {
  const word = strandFrom(walker, c60[0], 61)!.word;
  it('is the same from any tile and either way round, and differs for the mirror image', () => {
    expect(handedForm(word.slice(7) + word.slice(0, 7))).toBe(handedForm(word));
    expect(handedForm(backwards(word))).toBe(handedForm(word));
    expect(mirrorForm(word)).toBe(handedForm(mirrored(word)));
    expect(mirrorForm(word)).not.toBe(handedForm(word));
    expect(ringForm(mirrored(word))).toBe(ringForm(word));
  });
});
