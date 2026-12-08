import { describe, expect, it } from 'vitest';
import { firstRepeat, shownLevel, type LevelItem } from '../repeats';

/** Levels 0, 1, 2, … whose types fall in the groups given: groups[level] names what every type at that level is the same as. */
const made = (groups: readonly string[], types = ['A', 'B', 'C']): LevelItem[] =>
  groups.flatMap((g, level) => types.map((type) => ({ type, level, key: `${level}.${type}`, sameAs: `${g}.${type}` })));

describe('the first column that repeats an earlier one', () => {
  it('is found as soon as it is there, with the level it repeats', () => {
    // levels 0 1 2 3: a b c b, so level 3 is level 1 again
    expect(firstRepeat(made(['a', 'b', 'c', 'b']))).toEqual({ level: 3, same: 1, period: 2 });
    // more levels after it change nothing
    expect(firstRepeat(made(['a', 'b', 'c', 'b', 'c', 'b', 'c']))).toEqual({ level: 3, same: 1, period: 2 });
    // every level the same from level 1 on
    expect(firstRepeat(made(['a', 'b', 'b', 'b']))).toEqual({ level: 2, same: 1, period: 1 });
    // level 0 counts as a column too
    expect(firstRepeat(made(['a', 'b', 'a']))).toEqual({ level: 2, same: 0, period: 2 });
  });

  it('nothing has repeated while every column is new', () => {
    expect(firstRepeat(made(['a']))).toBeNull();
    expect(firstRepeat(made(['a', 'b', 'c', 'd']))).toBeNull();
    expect(firstRepeat([])).toBeNull();
  });

  it('a column where only some types match is not a repeat, nor one with a type missing', () => {
    const items = made(['a', 'b', 'c', 'b']);
    expect(firstRepeat(items.map((c) => (c.level === 3 && c.type === 'B' ? { ...c, sameAs: c.key } : c)))).toBeNull();
    expect(firstRepeat(items.filter((c) => !(c.level === 3 && c.type === 'C')))).toBeNull();
  });
});

describe('the column a level is shown in', () => {
  it('is its own up to the last column, and above it the column of the last period that it repeats', () => {
    // levels 0 1 2 3: a b c b; the table stops at 3, which is 1 again
    const r = firstRepeat(made(['a', 'b', 'c', 'b']));
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((l) => shownLevel(l, r))).toEqual([0, 1, 2, 3, 2, 3, 2, 3]);
    const every = firstRepeat(made(['a', 'b', 'b']));
    expect([0, 1, 2, 3, 9].map((l) => shownLevel(l, every))).toEqual([0, 1, 2, 2, 2]);
    expect(shownLevel(9, null)).toBe(9);
  });
});
