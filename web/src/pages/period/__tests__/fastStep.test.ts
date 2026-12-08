import { describe, expect, it } from 'vitest';
import { HEX_TYPES } from '../../../core';
import { stepBorders } from '../fastStep';
import { baseState, step } from '../period';

describe('stepBorders', () => {
  it('gives the borders `step` gives, crossings, pairs and tile passes, level after level', () => {
    for (const [rule, combo] of [['128', '010100000'], ['128', '000000001'], ['15', '000000000'], ['258', '010000000'], ['01346', '000000000'], ['03456', '000000000'], ['023468', '120000001']] as const) {
      let s = baseState([...rule].map(Number), [...combo].map(Number));
      for (let L = 0; L < 4; L++) {
        const slow = step(s).state, fast = stepBorders(s);
        for (const T of HEX_TYPES) {
          expect(fast[T].perEdge).toEqual(slow[T].perEdge);
          expect(fast[T].mate.length).toBe(slow[T].mate.length);
          expect(fast[T].mate.findIndex((m, p) => m !== slow[T].mate[p])).toBe(-1);
          expect(fast[T].chords.findIndex((n, p) => n !== slow[T].chords[p])).toBe(-1);
        }
        s = fast;
      }
    }
  }, 60_000);
});
