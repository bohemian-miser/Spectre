import { describe, expect, it } from 'vitest';
import { HEX_TYPES } from '../../../core';
import { LINE_COMBO, LINE_RULE } from '../../metaExplorer/line';
import { hexCorners } from '../../strongHarmonics/edgeSummary';
import { Metatiles, classify } from '../classify';

describe('classify', () => {
  it('the infinite line settles with period 2, and its clusters one level later', () => {
    const v = classify(LINE_RULE, LINE_COMBO);
    expect(v.same?.p).toBe(2);
    expect(v.same?.s).toBe(3);
    expect(v.clusterS).toBe(4);
    expect(v.checked).toBeGreaterThanOrEqual(Math.max(10, 3 + 3 * 2));
  });

  it('the line\'s metatiles differ one level apart and match two apart, type by type', () => {
    const m = new Metatiles(LINE_RULE, LINE_COMBO);
    for (const T of HEX_TYPES) {
      expect(m.match('same', 6, 5, T)).toBe(false);
      expect(m.match('same', 6, 4, T)).toBe(true);
    }
  });

  it('a `same` match is the borders and the hand matching', () => {
    const m = new Metatiles(LINE_RULE, LINE_COMBO);
    for (let a = 0; a <= 6; a++) for (let b = 0; b < a; b++) for (const T of HEX_TYPES) {
      const x = m.borders.state(a)[T], y = m.borders.state(b)[T];
      const borders = x.perEdge.join() === y.perEdge.join() && x.mate.join() === y.mate.join();
      expect(m.match('same', a, b, T)).toBe(borders && (a - b) % 2 === 0);
    }
  });

  it('a reflection matches the metatile one level up, which `same` cannot (the hand differs)', () => {
    const v = classify(LINE_RULE, '000000000');
    expect(v.same?.p).toBe(2);
    expect(v.mirror?.p).toBe(1);
  });

  it('023468 · 110000001 grows and does not settle under either comparison', () => {
    const v = classify([0, 2, 3, 4, 6, 8], '110000001');
    expect(v.same).toBeNull();
    expect(v.mirror).toBeNull();
    expect(v.checked).toBe(30);
    for (let L = 1; L <= 12; L++) expect(v.crossings[L]).toBeGreaterThan(v.crossings[L - 1]);
  });

  it('counts from the count recurrence match the borders', () => {
    const m = new Metatiles([0, 2, 3, 4, 6, 8], '110000001');
    for (let L = 0; L <= 4; L++) for (const T of HEX_TYPES) expect([...m.perEdge(L, T)]).toEqual([...m.borders.state(L)[T].perEdge]);
  });
});

describe('hexCorners', () => {
  it('the hexagon corners alternate with the level', () => {
    for (const T of HEX_TYPES) for (let k = 2; k <= 4; k++) {
      const a = hexCorners(T, k), b = hexCorners(T, k - 2);
      a.forEach((p, i) => { expect(p.x).toBeCloseTo(b[i].x, 9); expect(p.y).toBeCloseTo(b[i].y, 9); });
    }
  });
});
