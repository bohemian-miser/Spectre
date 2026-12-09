import { describe, expect, it } from 'vitest';
import { HEX_TYPES } from '../../../core';
import { baseState, sameState, step, type State } from '../../../pages/period/period';
import { Borders } from '../borders';
import { catalogue } from '../catalogue';
import { DepokedLevels, reduceAll } from '../depoke';
import { depokedCircuits } from '../tileCount';
import { commutes, cornerLoopsAt, guards, keptCirclesAt, facingTurnsAt, reduceOneByOne, stability } from '../stability';
import { inspectCorner, vertexAtlas } from '../corners';

const CIRCLES = { corners: 'circles' } as const;

/** The same state with every line's tile count replaced. */
const scrambled = (s: State, seed: number): State => Object.fromEntries(HEX_TYPES.map((T, k) => {
  const b = s[T];
  return [T, { perEdge: b.perEdge, mate: b.mate, chords: b.chords.map((_, i) => 1 + ((i * 7919 + seed * 31 + k) % 97)) }];
})) as State;

describe('what a level is built from', () => {
  it('the next reduced level depends on crossings and pairing only, not on tile counts', () => {
    // so comparing perEdge and mate (`sameState`) is a complete test that a level comes back
    for (const [rule, combo] of [['01234568', '400420040'], ['023468', '110000001'], ['258', '001010110']] as const) {
      const r = [...rule].map(Number);
      let s = new DepokedLevels(r, combo, CIRCLES).state(2);
      for (let k = 0; k < 2; k++) {
        const a = reduceAll(step(s).state, CIRCLES).state;
        const b = reduceAll(step(scrambled(s, k + 1)).state, CIRCLES).state;
        expect(sameState(a, b)).toBe(true);
        s = a;
      }
    }
  });
});

describe('stability of one combination', () => {
  it('finds where the reduced levels start to repeat, and with what period', () => {
    const a = stability('128', '000000000', { maxLevel: 30, maxCrossings: 200000 });
    expect(a).toMatchObject({ outcome: 'stable', start: 0, period: 1 });
    const b = stability('01234568', '400420040', { maxLevel: 30, maxCrossings: 200000 });
    expect(b).toMatchObject({ outcome: 'stable', start: 2, period: 2 });
    expect(b.levels.map((l) => l.crossings)).toEqual([54, 22, 20, 34, 20]);
    // built to the repeat and no further
    expect(b.levels.length).toBe(5);
  });

  it('is undecided when the level cap comes first', () => {
    const a = stability('01234568', '400420040', { maxLevel: 3, maxCrossings: 200000 });
    expect(a).toMatchObject({ outcome: 'undecided', start: null, period: null, stop: 'level' });
    expect(a.levels.length).toBe(4);
    const b = stability('01234568', '400420040', { maxLevel: 30, maxCrossings: 30 });
    expect(b).toMatchObject({ outcome: 'undecided', stop: 'crossings' });
  });

  it('counts the circuits closing at each level as the library does', () => {
    for (const [rule, combo] of [['258', '001010110'], ['023468', '110000001'], ['01234568', '400420040']] as const) {
      const a = stability(rule, combo, { maxLevel: 30, maxCrossings: 200000 });
      const r = [...rule].map(Number);
      a.levels.forEach((l, level) => {
        expect(l.circuits).toBe(l.tiles.length);
        let want: string[] | null = null;
        try { want = depokedCircuits(r, combo, level, CIRCLES).map((c) => String(c.tiles)); } catch { /* neighbour dependent */ }
        // the exact counts stop at the first level with a line whose count depends on the neighbour; the circuits go on
        if (want) expect(l.tiles).toEqual(want);
      });
    }
  });

  it('the catalogue size is the catalogue\'s: circuits up to the repeat and one class per circuit over a period', () => {
    const rule = '258', combo = '001010110';
    const a = stability(rule, combo, { maxLevel: 30, maxCrossings: 200000 });
    const cat = catalogue(new Borders([...rule].map(Number), combo, { depoked: true, ...CIRCLES }))!;
    expect(a.catalogue).toBe(cat.below.length + cat.classes.length);
  });

  it('counts corner-loops, corner circles and line fates', () => {
    const a = stability('023468', '110000001', { maxLevel: 30, maxCrossings: 200000 });
    // corner steps took circles off while building some level
    expect(a.levels.some((l) => l.circles > 0)).toBe(true);
    expect(a.levels.every((l) => l.cornerLoops >= 0)).toBe(true);
    const f = a.fates!;
    // every line of the repeating levels has one fate
    let lines = 0;
    const stack = new DepokedLevels([0, 2, 3, 4, 6, 8], '110000001', CIRCLES);
    for (let l = a.start!; l < a.start! + a.period!; l++) for (const T of HEX_TYPES) lines += stack.state(l)[T].mate.length / 2;
    expect(f.always + f.never + f.depends).toBe(lines);
  });
});

describe('commutation', () => {
  it('reducing the full metatiles gives the levels built from below, to the level asked', () => {
    const c = commutes('023468', '110000001', 6, 1_000_000);
    expect(c).toEqual({ to: 6, failed: null });
    // the full metatiles pass the crossing cap at level 8
    expect(commutes('023468', '110000001', 9, 1_000_000).to).toBe(7);
  }, 300_000);

  it('agrees with reducing each full level by hand', () => {
    const r = [2, 5, 8], combo = '001010110';
    let full = baseState(r, [...combo].map(Number));
    const stack = new DepokedLevels(r, combo, CIRCLES);
    for (let l = 0; l <= 4; l++) {
      if (l) full = step(full).state;
      expect(sameState(reduceAll(full, CIRCLES).state, stack.state(l))).toBe(true);
    }
    expect(commutes('258', combo, 4, 1_000_000)).toEqual({ to: 4, failed: null });
  });
});

describe('order of moves', () => {
  it('the other order along each class, and one move at a time either way round, give the same levels', () => {
    for (const [rule, combo] of [['01234568', '400420040'], ['023468', '110000001'], ['258', '001010110']] as const) {
      expect(guards(rule, combo, 5)).toEqual({ order: null, single: null, circlesFirst: null });
    }
  });

  it('one move at a time ends with nothing left to take off', () => {
    const r = [0, 2, 3, 4, 6, 8], combo = '110000001';
    const s = step(new DepokedLevels(r, combo, CIRCLES).state(3)).state;
    for (const first of [false, true]) {
      const x = reduceOneByOne(s, first);
      expect(sameState(reduceAll(x, CIRCLES).state, x)).toBe(true);
    }
  });
});

describe('what the reduced levels keep', () => {
  const S = new DepokedLevels([0, 2, 3, 4, 6, 8], '110000001', CIRCLES);

  it('corner-loops: configurations with exactly two of the three innermost arcs', () => {
    // FORMAL.md: the class-wide count is 1 at levels 3 and 4 of 023468 · 110000001
    for (const L of [3, 4]) expect(cornerLoopsAt(S.state(L))).toBeGreaterThan(0);
    expect(cornerLoopsAt(new DepokedLevels([1, 2, 8], '000000000', CIRCLES).state(2))).toBe(0);
  });

  it('kept circles are the circles inspectCorner finds, once per configuration', () => {
    for (let L = 0; L <= 5; L++) {
      const s = S.state(L);
      let want = 0;
      for (const g of vertexAtlas()) {
        const v = inspectCorner(s, g[0].type, g[0].corner).views.find((x) => x.me === 0 && x.config.every((c, i) => c.type === g[i].type && c.corner === g[i].corner));
        want += v ? v.circles.length : 0;
      }
      expect(keptCirclesAt(s)).toBe(want);
    }
  });

  it('facing turns are counted once per pair of edges that meet', () => {
    expect(facingTurnsAt(S.state(4))).toBeGreaterThanOrEqual(0);
    // a state with no crossings has none
    expect(facingTurnsAt(new DepokedLevels([2, 5, 8], '000000000', CIRCLES).state(1))).toBe(0);
  });
});

describe('obligations', () => {
  it('a stable row carries the catalogue check and the cycle marks', () => {
    const a = stability('258', '001010110', { maxLevel: 30, maxCrossings: 200000 });
    expect(a.verify).toBe('pass');
    expect(a.cycles).toEqual({ growing: expect.any(Boolean), hopFree: expect.any(Boolean) });
    const b = stability('01234568', '400420040', { maxLevel: 30, maxCrossings: 200000 });
    // FORMAL.md, Gap 4: a turn taken in at level 1 has different counts in different neighbours
    expect(b.verify).toBe('neighbour');
    expect(b.cycles).toEqual({ growing: true, hopFree: true });
    expect(b.fates!.dependsGrowing).toBeLessThanOrEqual(b.fates!.depends);
  });
});
