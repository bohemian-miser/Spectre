import { describe, expect, it } from 'vitest';
import { HEX_TYPES } from '../../../core';
import { depokedBuild } from '../../../lib/hierarchy/depoke';
import { depokedLevel, total } from '../depoked';

describe('depoked counts for the ladder', () => {
  it('258 · 001010110: 48 crossings at every level from 1 (DEPOKE.md)', () => {
    for (let l = 1; l <= 5; l++) expect(2 * total(depokedLevel([2, 5, 8], '001010110', l).lines)).toBe(48);
    expect(2 * total(depokedLevel([2, 5, 8], '001010110', 0).lines)).toBe(30);
  });

  it('circuits closed by depoking are the closed circuits of the depoking steps, type by type', () => {
    for (let l = 1; l <= 4; l++) {
      const d = depokedLevel([0, 2, 3, 4, 6, 8], '110000001', l);
      const steps = depokedBuild([0, 2, 3, 4, 6, 8], '110000001', l);
      expect(d.steps).toBe(steps.length);
      for (const T of HEX_TYPES) expect(d.joins[T]).toBe(steps.reduce((a, s) => a + s.types[T].closed.length, 0));
    }
  });
});
