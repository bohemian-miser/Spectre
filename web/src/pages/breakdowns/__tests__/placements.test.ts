import { describe, expect, it } from 'vitest';
import { idOf, type StrandState } from '../../../core';
import { circuitOf } from '../../hierarchies/job';
import { findStacks } from '../../hierarchies/outcomes';
import { atHeight, ordered, stackOf } from '../../hierarchies/stacks';
import { strandFrom, walkerOf, type Walker } from '../lift';
import { handedForm, mirrorForm, placedIn, startTiles } from '../starts';

const RULE = [0, 2, 3, 4, 6, 8];

function drain<T, R>(g: Generator<T, R>): R {
  for (;;) { const r = g.next(); if (r.done) return r.value; }
}

/** The hierarchies of `height` levels (the lowest the circuit fits in, for null), as the Hierarchies page lists them. */
const listed = (walker: Walker, circuit: readonly StrandState[], height: number | null): string[] => {
  const found = drain(findStacks(walker, circuit, height, 2));
  return atHeight(ordered(found.stacks), found.height);
};

/** The placements among them: the circuit's tiles in each, as a set, told apart by the top supertile's type and the tiles' places in it. */
const placements = (walker: Walker, circuit: readonly StrandState[], texts: readonly string[]): number =>
  new Set(texts.map((t) => {
    const stack = stackOf(t)!;
    const tiles = placedIn(walker, circuit[0], stack, circuit.length + 1).states.map((s) => idOf(s.address)).sort();
    return `${stack[stack.length - 1].parent} ${tiles.join(',')}`;
  })).size;

const w140 = walkerOf(RULE, '140000001');

describe('startTiles', () => {
  it('finds the 57 from three of its tiles, so its hierarchies are three per placement at every height', () => {
    const c57 = circuitOf(w140, 5, 57);
    expect(startTiles(w140, c57)).toBe(3);
    const five = listed(w140, c57, null), six = listed(w140, c57, 6);
    expect([five.length, six.length]).toEqual([480, 6288]);
    expect(placements(w140, c57, five)).toBe(160);
    expect(placements(w140, c57, six)).toBe(2096);
  }, 120_000);

  it('counts the 57 seven levels high a multiple of three', () => {
    const c57 = circuitOf(w140, 5, 57);
    const seven = listed(w140, c57, 7);
    expect(seven.length).toBe(60612);
    expect(seven.length % 3).toBe(0);
  }, 300_000);

  it('finds the 516 of 120000001 from three tiles, and the 60, 303 and 2,079 from one', () => {
    const w120 = walkerOf(RULE, '120000001');
    const c516 = circuitOf(w120, 5, 516);
    expect(startTiles(w120, c516)).toBe(3);
    const five = listed(w120, c516, null), six = listed(w120, c516, 6);
    expect([five.length, six.length]).toEqual([135, 2934]);
    expect([placements(w120, c516, five), placements(w120, c516, six)]).toEqual([45, 978]);
    for (const [level, tiles] of [[3, 60], [5, 303], [5, 2079]]) {
      const c = circuitOf(w140, level, tiles);
      expect(startTiles(w140, c)).toBe(1);
      const t = listed(w140, c, null);
      expect(t.length).toBe(9);
      expect(placements(w140, c, t)).toBe(9);
    }
  }, 120_000);

  it('adds nothing for a mirror axis: a circuit is never found the other way round', () => {
    const w0 = walkerOf(RULE, '000000000');
    for (const [tiles, k, hierarchies] of [[9, 1, 9], [15, 3, 267], [27, 1, 9]]) {
      const c = circuitOf(w0, 4, tiles);
      const word = strandFrom(w0, c[0], tiles + 1)!.word;
      expect(handedForm(word)).toBe(mirrorForm(word));
      expect(startTiles(w0, c)).toBe(k);
      const texts = listed(w0, c, null);
      expect(texts.length).toBe(hierarchies);
      expect(placements(w0, c, texts)).toBe(hierarchies / k);
    }
  });
});
