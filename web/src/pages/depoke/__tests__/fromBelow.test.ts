import { describe, expect, it } from 'vitest';
import { HEX_TYPES } from '../../../core';
import { Borders } from '../../../lib/hierarchy/borders';
import { depokeAll, depokedState } from '../../../lib/hierarchy/depoke';
import { sameState } from '../../period/period';
import { rawCrossings } from '../rawCounts';

/**
 * What the page checks at the low levels: a level depoked from its full
 * metatiles is the level built from the depoked level below.
 */
describe('a level depoked from the full metatiles and built from the depoked level below', () => {
  for (const combo of ['001010110', '000000000', '011110110']) it(`258 · ${combo}, levels 1 to 7`, { timeout: 900_000 }, () => {
    const rule = [2, 5, 8], borders = new Borders(rule, combo);
    for (let level = 1; level <= 7; level++) {
      const fromRaw = depokeAll(borders.state(level)).state;
      expect(sameState(fromRaw, depokedState(rule, combo, level)), `level ${level}`).toBe(true);
    }
  });

  it('the crossings of the full metatiles, from the counts alone, are those of the borders', () => {
    const borders = new Borders([2, 5, 8], '001010110');
    for (let level = 0; level <= 5; level++) {
      const s = borders.state(level);
      expect(rawCrossings(borders.state(0), 'check', level)).toBe(HEX_TYPES.reduce((n, T) => n + s[T].mate.length, 0));
    }
  });
});
