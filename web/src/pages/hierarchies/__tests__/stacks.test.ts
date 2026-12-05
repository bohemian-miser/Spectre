import { describe, expect, it } from 'vitest';
import { childType } from '../../../core';
import { DEFAULT_STATE, atHeight, optionsAt, ordered, readState, span, spread, stackOf, stackText, stepIn, through, withCell, writeState } from '../stacks';

// level 1 first: a Psi's slot 3 or 5, then what holds that; sorted, all three levels high
const TEXTS = ['835102', '835104', '838102', '838104', '838117', '855102', '857104'];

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
  it('keeps each stack once, the ones that share their lowest levels together', () => {
    const stacks = [...TEXTS].reverse().map((t) => stackOf(t)!);
    expect(ordered([...stacks, stacks[0]])).toEqual(TEXTS);
  });
});

describe('atHeight', () => {
  it('keeps a stack of that height as it is, and leaves out a taller one', () => {
    expect(atHeight(['8381', '838102'], 2)).toEqual(['8381']);
  });

  it('puts the top supertile of a shorter stack in every cell that holds its type', () => {
    const up = atHeight(['8381'], 3);
    expect(up.length).toBeGreaterThan(1);
    for (const t of up) {
      expect(t).toHaveLength(6);
      expect(t.startsWith('8381')).toBe(true);
      // the cell holds a Psi, which the stack ends in
      const [top] = stackOf(t.slice(4))!;
      expect(childType(top.parent, top.slot)).toBe('Psi');
    }
    expect([...up].sort()).toEqual(up);
    expect(new Set(up).size).toBe(up.length);
    // two levels up is every way of going on from each of those
    expect(atHeight(['8381'], 4)).toEqual(up.flatMap((t) => atHeight([t], 4)).sort());
  });
});

describe('span', () => {
  it('finds the texts that start with a prefix', () => {
    expect(span(TEXTS, '8381')).toEqual([2, 5]);
    expect(span(TEXTS, '')).toEqual([0, 7]);
    expect(span(TEXTS, '84')).toEqual([5, 5]);
  });
});

describe('optionsAt', () => {
  it('offers at a level only what the levels below allow', () => {
    expect(optionsAt(TEXTS, '838102', 1).map((o) => [o.cell, o.count])).toEqual([['83', 5], ['85', 2]]);
    expect(optionsAt(TEXTS, '838102', 2).map((o) => [o.cell, o.count])).toEqual([['51', 2], ['81', 3]]);
    expect(optionsAt(TEXTS, '857104', 2).map((o) => o.cell)).toEqual(['51', '71']);
    expect(optionsAt(TEXTS, '838117', 3)).toEqual([{ cell: '02', parent: 'Gamma', slot: 2, count: 1 }, { cell: '04', parent: 'Gamma', slot: 4, count: 1 }, { cell: '17', parent: 'Delta', slot: 7, count: 1 }]);
  });

  it('adds up to the whole list at level 1', () => {
    expect(optionsAt(TEXTS, TEXTS[3], 1).reduce((n, o) => n + o.count, 0)).toBe(TEXTS.length);
  });
});

describe('withCell', () => {
  it('keeps the levels below', () => {
    for (const t of TEXTS) for (const o of optionsAt(TEXTS, t, 2)) expect(withCell(TEXTS, t, 2, o.cell).slice(0, 2)).toBe(t.slice(0, 2));
  });

  it('keeps every level above that a stack still has', () => {
    expect(withCell(TEXTS, '838104', 2, '51')).toBe('835104');
    expect(withCell(TEXTS, '835102', 1, '85')).toBe('855102');
  });

  it('keeps a level above while it can and takes the first choice from where it cannot', () => {
    // 85 has no 81 above it: level 2 falls to its first choice, 51, and level 3 to what 8551 has
    expect(withCell(TEXTS, '838117', 1, '85')).toBe('855102');
    // 8351 has no 17: level 3 falls to its first choice
    expect(withCell(TEXTS, '838117', 2, '51')).toBe('835102');
    // 8571 is kept at level 2, and 04 is all it has above
    expect(withCell(TEXTS, '835104', 1, '85')).toBe('855102');
    expect(withCell(TEXTS, '855102', 2, '71')).toBe('857104');
  });

  it('gives a stack of the list, or the one it was given when no stack has the cell', () => {
    for (const t of TEXTS) for (let level = 1; level <= 3; level++) for (const o of optionsAt(TEXTS, t, level)) expect(TEXTS).toContain(withCell(TEXTS, t, level, o.cell));
    expect(withCell(TEXTS, '838102', 2, '77')).toBe('838102');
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
    const state = { rule: '023468', combo: '120000001', level: 6, tiles: 516, height: 7, stack: '83815102', layers: 2 as const, chooser: 'levels' as const, pick: '57.1x9a', colour: true, all: true };
    expect(readState(`?${writeState(state)}`)).toEqual(state);
    expect(readState(writeState({ ...state, pick: null, chooser: 'nested', stack: '', height: null, colour: false, all: false }))).toEqual({ ...state, pick: null, chooser: 'nested', stack: '', height: null, colour: false, all: false });
    expect(readState(writeState({ ...state, pick: 'open' })).pick).toBe('open');
  });

  it('falls back where a value names nothing', () => {
    const s = readState('?rule=023468&combo=12&level=40&tiles=-3&height=99&h=99&layers=3&by=wheel&only=3:x');
    expect(s).toEqual(DEFAULT_STATE);
  });
});

describe('through', () => {
  it('takes the hierarchy with the types asked that keeps most levels from the bottom, the nearest after on a tie', () => {
    expect(through(TEXTS, 0, new Map([[2, 'Pi']]))).toBe(0);
    expect(through(TEXTS, 0, new Map([[2, 'Psi']]))).toBe(2);
    expect(through(TEXTS, 0, new Map([[3, 'Delta']]))).toBe(4);
    expect(through(TEXTS, 6, new Map([[1, 'Psi'], [2, 'Psi']]))).toBe(2);
    expect(through(TEXTS, 0, new Map([[1, 'Xi']]))).toBe(-1);
  });

  it('keeps to the places preferred when one of them has the types', () => {
    expect(through(TEXTS, 0, new Map([[2, 'Psi']]), new Set([3]))).toBe(3);
    expect(through(TEXTS, 0, new Map([[2, 'Psi']]), new Set([6]))).toBe(2);
  });
});
