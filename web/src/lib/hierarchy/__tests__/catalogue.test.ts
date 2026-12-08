import { describe, expect, it } from 'vitest';
import { Borders } from '../borders';
import { catalogue, circuitsAt, classCount, verify } from '../catalogue';

const build = (rule: number[], combo: string, upTo: number): Borders => {
  const b = new Borders(rule, combo, { depoked: true });
  b.state(upTo);
  return b;
};

describe.each([
  { rule: [2, 5, 8], combo: '001010110' },
  { rule: [2, 5, 8], combo: '011010110' },
  { rule: [2, 5, 8], combo: '000000000' },
  { rule: [2, 5, 8], combo: '011110110' },
  { rule: [1, 2, 8], combo: '000000001' },
  { rule: [1, 2, 8], combo: '011010000' },
])('catalogue, $rule · $combo', ({ rule, combo }) => {
  it('once the depoked metatiles repeat, the recurrence gives every circuit at every level, checked six periods on', () => {
    const borders = new Borders(rule, combo, { depoked: true });
    for (let l = 1; !borders.repeat(); l++) borders.state(l);
    const cat = catalogue(borders)!;
    expect(cat).not.toBeNull();
    // the first count of each class is the circuit built at its level
    for (const c of cat.classes) {
      const at = circuitsAt(borders, c.first).filter((x) => x.kind === c.kind && x.type === c.type).map((x) => x.tiles);
      expect(at).toContain(classCount(cat, c, 0));
    }
    const top = cat.start + 6 * cat.period + 1;
    borders.state(top);
    expect(verify(borders, cat, top)).toBeNull();
  }, 120_000);
});

describe('023468 · 110000001', () => {
  it('has no catalogue: its depoked metatiles have not repeated', () => {
    expect(catalogue(build([0, 2, 3, 4, 6, 8], '110000001', 8))).toBeNull();
  });
});
