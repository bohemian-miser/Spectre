import { describe, expect, it } from 'vitest';
import { chainsOf, type LiftData } from '../liftData';

const data: LiftData = {
  rule: '023468',
  cap: 200000,
  swept: 2,
  lifts: [
    // each lift found again in the index, the last one not
    { c: 'a', l: 5, n: 57, up: [[447, 1, 6], [3090, 1, 7], [21705, 1]] },
    { c: 'a', l: 6, n: 447, up: [[3090, 1, 7], [21705, 1], [153327, 1]] },
    { c: 'a', l: 7, n: 3090, up: [[21705, 1], [153327, 1]] },
    // two circuits that lift to one, both two levels up
    { c: 'b', l: 5, n: 69, up: [[23988, 2, 7]] },
    { c: 'b', l: 5, n: 516, up: [[23988, 2, 7]] },
    // the same tiles in another combination
    { c: 'c', l: 5, n: 57, up: [[500, 1]] },
  ],
};
const chainOf = chainsOf(data);
const lengths = (combo: string, level: number, tiles: number): number[] | null => chainOf({ combo, level, tiles })?.members.map((m) => m.tiles) ?? null;

describe('chainsOf', () => {
  it('carries on from a lift that is in the index with that circuit\'s own lifts', () => {
    expect(lengths('a', 5, 57)).toEqual([57, 447, 3090, 21705, 153327]);
  });

  it('puts the circuits that lift to a circuit below it', () => {
    const chain = chainOf({ combo: 'a', level: 7, tiles: 3090 })!;
    expect(chain.members).toEqual([{ tiles: 57, level: 5, up: 0 }, { tiles: 447, level: 6, up: 1 }, { tiles: 3090, level: 7, up: 1 }, { tiles: 21705, level: null, up: 1 }, { tiles: 153327, level: null, up: 1 }]);
    expect(chain.at).toBe(2);
  });

  it('gives one key to every circuit of a chain', () => {
    const keys = [[5, 57], [6, 447], [7, 3090]].map(([level, tiles]) => chainOf({ combo: 'a', level, tiles })!.key);
    expect(new Set(keys).size).toBe(1);
    expect(chainOf({ combo: 'b', level: 5, tiles: 69 })!.key).toBe(chainOf({ combo: 'b', level: 5, tiles: 516 })!.key);
    expect(chainOf({ combo: 'c', level: 5, tiles: 57 })!.key).not.toBe(keys[0]);
  });

  it('takes the shortest of several circuits that lift to one', () => {
    expect(lengths('b', 7, 23988)).toEqual([69, 23988]);
    expect(chainOf({ combo: 'b', level: 7, tiles: 23988 })!.members.map((m) => m.up)).toEqual([0, 2]);
    expect(lengths('b', 5, 516)).toEqual([516, 23988]);
  });

  it('gives no chain to a circuit with nothing above or below', () => {
    expect(chainOf({ combo: 'a', level: 3, tiles: 60 })).toBeNull();
    expect(chainOf({ combo: 'c', level: 6, tiles: 500 })).toBeNull();
  });
});
