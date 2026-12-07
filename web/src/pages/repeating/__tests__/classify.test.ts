import { describe, expect, it } from 'vitest';
import { HEX_TYPES } from '../../../core';
import { LINE_COMBO, LINE_RULE } from '../../metaExplorer/line';
import { hexCorners } from '../../strongHarmonics/edgeSummary';
import { cornersAt } from '../../RepeatingPage';
import { Metatiles, classify } from '../classify';
import { digitsByType } from '../data';

const RULE = [1, 2, 8];
const PSI = HEX_TYPES.indexOf('Psi');
const GAMMA = HEX_TYPES.indexOf('Gamma');

describe('classify', () => {
  it('the infinite line repeats with period 2 from level 1', () => {
    const v = classify(LINE_RULE, LINE_COMBO);
    expect(v.same?.p).toBe(2);
    expect(v.same?.from).toBe(1);
    expect(v.same?.proved).toBe(true);
    expect(v.checked).toBeGreaterThanOrEqual(Math.max(10, 1 + 4 * 2));
  });

  it('128 · 000000000 has the same pairings at every level from 1: period 1 from level 1', () => {
    const v = classify(RULE, '000000000');
    expect(v.same?.p).toBe(1);
    expect(v.same?.from).toBe(1);
    expect(v.same?.entry).toEqual([1, 1, 1, 1, 0, 0, 1, 1, 0]);
  });

  it('128 · 000000001 repeats from level 3, and Psi, whose tile is in the cycle, is back at level 0', () => {
    const v = classify(RULE, '000000001');
    expect(v.same?.p).toBe(1);
    expect(v.same?.from).toBe(3);
    expect(v.same?.back[PSI]).toBe(0);
    expect(v.same?.back[GAMMA]).toBeNull();
  });

  it('the largest Entry is the level the period starts from', () => {
    for (const combo of ['000000000', '000000001', '011010000', LINE_COMBO]) {
      const v = classify(RULE, combo).same!;
      expect(Math.max(...v.entry)).toBe(v.from);
    }
  });

  it('Back is 0 or one of the levels drawn (from to from + p − 1)', () => {
    for (const combo of ['000000000', '000000001', '011010000', '010100000']) {
      const v = classify(RULE, combo).same!;
      v.back.forEach((b, i) => {
        if (b === null) return;
        if (v.entry[i] === 0) expect(b).toBe(0);
        else { expect(b).toBeGreaterThanOrEqual(v.from); expect(b).toBeLessThan(v.from + v.p); }
      });
    }
  });

  it('same pairings is the borders matching, whatever the levels\' parity', () => {
    const m = new Metatiles(LINE_RULE, LINE_COMBO);
    for (let a = 0; a <= 6; a++) for (let b = 0; b < a; b++) for (const T of HEX_TYPES) {
      const x = m.borders.state(a)[T], y = m.borders.state(b)[T];
      expect(m.match('same', a, b, T)).toBe(x.perEdge.join() === y.perEdge.join() && x.mate.join() === y.mate.join());
    }
  });

  it('a row whose borders repeat is proved under either comparison', () => {
    for (const combo of ['000000000', '000000001', '010100000']) {
      const v = classify(RULE, combo);
      expect(v.same?.proved).toBe(true);
      expect(v.mirror?.proved).toBe(true);
    }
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

describe('thumbnails and labels', () => {
  it('every level is drawn in the tile\'s hand', () => {
    for (const T of HEX_TYPES) for (let L = 0; L <= 6; L++) {
      const a = cornersAt(T, L), b = hexCorners(T, 0);
      a.forEach((p, i) => { expect(p.x).toBeCloseTo(b[i].x, 9); expect(p.y).toBeCloseTo(b[i].y, 9); });
    }
  });

  it('a combination\'s digits are labelled by the type they set: the last is Gamma\'s', () => {
    const d = digitsByType('000000001');
    expect(d.map((x) => x.type)).toEqual(['Delta', 'Theta', 'Lambda', 'Xi', 'Pi', 'Sigma', 'Phi', 'Psi', 'Gamma']);
    expect(d[8]).toEqual({ type: 'Gamma', digit: '1' });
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
