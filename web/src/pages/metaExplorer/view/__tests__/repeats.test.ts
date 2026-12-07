import { describe, expect, it } from 'vitest';
import { HEX_TYPES } from '../../../../core';
import { LINE_COMBO, LINE_RULE } from '../../line';
import { MetaEngine } from '../engine';
import { findRepeat, type LevelItem } from '../repeats';

/** Levels whose types fall in the groups given: groups[level] names what every type at that level is the same as. */
const made = (groups: readonly string[], types = ['A', 'B', 'C']): LevelItem[] =>
  groups.flatMap((g, i) => types.map((type) => ({ type, level: i + 1, key: `${i}.${type}`, sameAs: `${g}.${type}` })));

describe('levels that repeat', () => {
  it('finds the smallest period and where it starts, once a whole repetition has been seen', () => {
    // levels 1 2 3 4 5: a b c b c, so 4 repeats 2 and 5 repeats 3
    expect(findRepeat(made(['a', 'b', 'c', 'b', 'c']))).toEqual({ period: 2, from: 4, showTo: 6 });
    // one more level of the same
    expect(findRepeat(made(['a', 'b', 'c', 'b', 'c', 'b', 'c', 'b']))).toEqual({ period: 2, from: 4, showTo: 6 });
    // a constant tail has period 1
    expect(findRepeat(made(['a', 'b', 'b', 'b']))).toEqual({ period: 1, from: 3, showTo: 4 });
  });

  it('half a repetition is not one', () => {
    expect(findRepeat(made(['a', 'b', 'c', 'b']))).toBeNull();
    expect(findRepeat(made(['a']))).toBeNull();
    expect(findRepeat(made(['a', 'b', 'c', 'd']))).toBeNull();
  });

  it('a level where only some types match does not count, and a later break undoes it', () => {
    const items = made(['a', 'b', 'c', 'b', 'c']);
    const broken = items.map((c) => (c.level === 5 && c.type === 'B' ? { ...c, sameAs: c.key } : c));
    expect(findRepeat(broken)).toBeNull();
    // the pattern holds to level 7 and breaks at 8
    expect(findRepeat(made(['a', 'b', 'c', 'b', 'c', 'b', 'c']))).not.toBeNull();
    expect(findRepeat(made(['a', 'b', 'c', 'b', 'c', 'b', 'c', 'z']))).toBeNull();
  });

  it('on the line, the cached data says every second level from level 4; on 023468 nothing repeats', () => {
    const line = new MetaEngine({ rule: LINE_RULE, combo: LINE_COMBO, unit: 150, samples: 4 });
    for (let L = 0; L <= 9; L++) for (const T of HEX_TYPES) line.mesh(L, T);
    const r = findRepeat(line.cached());
    console.log(`the line, levels 1 to 10 cached: ${JSON.stringify(r)}`);
    expect(r).not.toBeNull();
    expect(r!.period).toBe(2);
    expect(r!.from).toBeLessThanOrEqual(4);
    expect(r!.showTo).toBe(r!.from + 2);
    const grows = new MetaEngine({ rule: [0, 2, 3, 4, 6, 8], combo: '110000001', unit: 150, samples: 4 });
    for (let L = 0; L <= 3; L++) for (const T of HEX_TYPES) grows.mesh(L, T);
    expect(findRepeat(grows.cached())).toBeNull();
  }, 120_000);
});
