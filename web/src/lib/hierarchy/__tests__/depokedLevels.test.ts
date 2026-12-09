import { describe, expect, it } from 'vitest';
import { HEX_TYPES } from '../../../core';
import { Borders } from '../borders';
import { depokedLevels } from '../depoke';
import { Depoked } from '../depokedLevels';

describe('one stack of depoked levels', () => {
  it('Borders, the Meta Explorer\'s Depoked and depokedState read the same levels, and the repeat is found once', () => {
    const rule = [2, 5, 8], combo = '001010110';
    const borders = new Borders(rule, combo, { depoked: true });
    const view = new Depoked(rule, combo);
    for (let l = 0; l <= 5; l++) expect(borders.state(l)).toBe(view.state(l));
    expect(view.stack).toBe(depokedLevels(rule, combo));
    expect(borders.repeat()).toEqual({ start: 1, length: 2 });
    expect(view.repeat()).toEqual({ start: 1, length: 2 });
    // a level's steps are the ones the stack built it with
    expect(borders.build(4)).toBe(view.stack.build(4));
  });

  it('with corner circles removed they read that stack, and `above` marks the crossings corner steps took off', () => {
    const rule = [0, 2, 3, 4, 6, 8], combo = '110000001';
    const borders = new Borders(rule, combo, { depoked: true, corners: 'circles' });
    const view = new Depoked(rule, combo, null, Infinity, -1, { corners: 'circles' });
    for (let l = 0; l <= 5; l++) expect(borders.state(l)).toBe(view.state(l));
    expect(view.stack).toBe(depokedLevels(rule, combo, { corners: 'circles' }));
    expect(view.stack).not.toBe(depokedLevels(rule, combo));
    let marked = 0, removed = 0;
    for (const T of HEX_TYPES) {
      const a = view.above(3, T);
      for (let p = 0; p < a.corner.length; p++) if (a.corner[p]) { marked++; expect(a.partner[p]).toBeGreaterThanOrEqual(0); expect(a.corner[a.partner[p]]).toBe(1); expect(a.into[p]).toBe(-1); }
      for (const s of view.stack.build(4)) removed += 2 * (s.types[T].corners?.length ?? 0);
      // every crossing left is one of the depoked metatile's
      expect(Array.from(a.partner).filter((x) => x < 0).length).toBe(a.depoked.mate.length);
    }
    expect(marked).toBe(removed);
    expect(marked).toBeGreaterThan(0);
  });
});
