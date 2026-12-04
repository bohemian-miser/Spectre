import { describe, expect, it } from 'vitest';
import { DEFAULT_STATE, afterPick, heightsOf, optionsAt, ordered, passing, readState, spread, stackOf, stackText, stepIn, withCell, writeState, type Filed } from '../stacks';

// level 1 first: a Psi's slot 3 or 5, then what holds that
const TEXTS = ['83', '8351', '8381', '8381' + '02', '8551', '8571'];

describe('stack text', () => {
  it('names a stack two digits a level, bottom up, and reads it back', () => {
    const stack = [{ parent: 'Psi', slot: 3 }, { parent: 'Pi', slot: 1 }] as const;
    expect(stackText(stack)).toBe('8351');
    expect(stackOf('8351')).toEqual(stack);
    expect(stackOf('')).toEqual([]);
  });

  it('refuses text that names no stack', () => {
    for (const bad of ['8', '98', '38x', '88']) expect(stackOf(bad)).toBeNull();
  });
});

describe('ordered', () => {
  it('keeps each stack once, the ones that share their lowest levels together, a shorter one before those above it', () => {
    const stacks = [...TEXTS].reverse().map((t) => stackOf(t)!);
    expect(ordered([...stacks, stacks[0]])).toEqual(TEXTS);
  });

  it('counts the stacks of each height', () => {
    expect([...heightsOf(TEXTS)]).toEqual([[1, 1], [2, 4], [3, 1]]);
  });
});

describe('optionsAt', () => {
  it('offers at a level only what the levels below allow', () => {
    expect(optionsAt(TEXTS, '8381', 1).map((o) => [o.cell, o.count])).toEqual([['83', 4], ['85', 2]]);
    expect(optionsAt(TEXTS, '8381', 2).map((o) => [o.cell, o.count])).toEqual([['', 1], ['51', 1], ['81', 2]]);
    expect(optionsAt(TEXTS, '8571', 2).map((o) => o.cell)).toEqual(['51', '71']);
    expect(optionsAt(TEXTS, '838102', 3)).toEqual([{ cell: '', parent: null, slot: -1, count: 1 }, { cell: '02', parent: 'Gamma', slot: 2, count: 1 }]);
  });
});

describe('withCell', () => {
  it('keeps the levels above where a stack has them', () => {
    expect(withCell(TEXTS, '8351', 1, '85')).toBe('8551');
  });

  it('takes the first stack above the new cell where none has them', () => {
    expect(withCell(TEXTS, '8381', 1, '85')).toBe('8551');
    expect(withCell(TEXTS, '838102', 2, '51')).toBe('8351');
  });

  it('stops the stack at a level set to nothing', () => {
    expect(withCell(TEXTS, '838102', 2, '')).toBe('83');
    expect(withCell(TEXTS, '838102', 3, '')).toBe('8381');
  });
});

describe('spread', () => {
  it('takes every index once', () => {
    for (const n of [0, 1, 2, 9, 480, 2988]) expect([...spread(n)].sort((a, b) => a - b)).toEqual(Array.from({ length: n }, (_, i) => i));
  });

  it('starts with indices spaced over the whole list', () => {
    const first = spread(2988).slice(0, 15).sort((a, b) => a - b);
    const gaps = first.slice(1).map((x, i) => x - first[i]);
    expect(Math.max(...gaps)).toBeLessThan(2 * Math.min(...gaps));
    expect(first[0]).toBeLessThan(200);
    expect(first[14]).toBeGreaterThan(2788);
  });
});

describe('passing', () => {
  const filed: Record<number, [Filed, Filed]> = {
    0: [{ ring: 'r3.a', things: ['57.x'] }, { ring: 'r3.b', things: [] }],
    2: [{ ring: 'r3.a', things: ['57.x', '447.y'] }, { ring: 'r3.c', things: ['open'] }],
    3: [{ ring: 'r4.a', things: [] }, { ring: 'r3.b', things: ['57.x'] }],
  };
  const of = (at: number, layers: 1 | 2): Filed | undefined => filed[at]?.[layers - 1];

  it('passes every hierarchy with no filter', () => {
    expect(passing(4, of, null)).toEqual([0, 1, 2, 3]);
  });

  it('keeps the hierarchies whose result with that many layers removed has the ring or the strand', () => {
    expect(passing(4, of, { layers: 1, key: '57.x' })).toEqual([0, 2]);
    expect(passing(4, of, { layers: 2, key: '57.x' })).toEqual([3]);
    expect(passing(4, of, { layers: 2, key: 'r3.b' })).toEqual([0, 3]);
    expect(passing(4, of, { layers: 1, key: '447.y' })).toEqual([2]);
    expect(passing(4, of, { layers: 1, key: 'none' })).toEqual([]);
  });
});

describe('afterPick', () => {
  it('turns the picture to the layers the thing picked came out at', () => {
    expect(afterPick({ at: 2, layers: 2 }, { layers: 1, key: '57.x' }, [0, 2])).toEqual({ at: 2, layers: 1 });
    expect(afterPick({ at: 2, layers: 1 }, { layers: 2, key: '57.x' }, [2])).toEqual({ at: 2, layers: 2 });
  });

  it('goes to the first hierarchy that gives it when the one shown does not', () => {
    expect(afterPick({ at: 1, layers: 2 }, { layers: 1, key: '57.x' }, [0, 2])).toEqual({ at: 0, layers: 1 });
    expect(afterPick({ at: 1, layers: 1 }, { layers: 1, key: 'none' }, [])).toEqual({ at: 1, layers: 1 });
  });

  it('leaves the view alone when the filter is cleared', () => {
    expect(afterPick({ at: 3, layers: 2 }, null, [0, 1, 2, 3])).toEqual({ at: 3, layers: 2 });
  });
});

describe('stepIn', () => {
  const list = [2, 5, 9];
  it('steps along the list and wraps', () => {
    expect(stepIn(list, 5, 1)).toBe(9);
    expect(stepIn(list, 9, 1)).toBe(2);
    expect(stepIn(list, 2, -1)).toBe(9);
  });

  it('goes to the nearest on that side from an index not in the list', () => {
    expect(stepIn(list, 3, 1)).toBe(5);
    expect(stepIn(list, 3, -1)).toBe(2);
    expect(stepIn(list, 11, 1)).toBe(2);
    expect(stepIn(list, 11, -1)).toBe(9);
    expect(stepIn(list, 0, -1)).toBe(9);
    expect(stepIn([], 4, 1)).toBe(4);
  });
});

describe('the page address', () => {
  it('reads nothing as the 57 of 140000001', () => {
    expect(readState('')).toEqual(DEFAULT_STATE);
  });

  it('writes a state and reads it back', () => {
    const state = { rule: '023468', combo: '120000001', level: 6, tiles: 516, above: 3, stack: '83815102', layers: 2 as const, chooser: 'scroller' as const, filter: { layers: 2 as const, key: '57.1x9a' } };
    expect(readState(`?${writeState(state)}`)).toEqual(state);
    expect(readState(writeState({ ...state, filter: null, chooser: 'picker', stack: '' }))).toEqual({ ...state, filter: null, chooser: 'picker', stack: '' });
  });

  it('falls back where a value names nothing', () => {
    const s = readState('?rule=023468&combo=12&level=40&tiles=-3&above=9&h=99&layers=3&by=wheel&only=3:x');
    expect(s).toEqual(DEFAULT_STATE);
  });
});
