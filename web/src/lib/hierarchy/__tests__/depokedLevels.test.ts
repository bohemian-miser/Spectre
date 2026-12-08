import { describe, expect, it } from 'vitest';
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
});
