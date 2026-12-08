import { describe, expect, it } from 'vitest';
import { depokedState } from '../../../lib/hierarchy/depoke';
import { chainNode } from '../address';
import { Trail, next, posAt, seat, up, type Line } from '../follow';
import { MetaEngine } from '../view/engine';

/**
 * A trail in the Depoked mode walks the depoked lines: every line it walks
 * is a line of the depoked metatile of its level, and a position goes up a
 * level onto the depoked line drawn there.
 */
describe('following in the Depoked mode', () => {
  for (const [rule, combo] of [['258', '001010110'], ['023468', '110000001']] as const) it(`${rule} · ${combo}`, { timeout: 300000 }, () => {
    const digits = [...rule].map(Number);
    const engine = new MetaEngine({ rule: digits, combo, unit: 150, samples: 4, depoke: true });
    const src = engine.followSource();
    for (const level of [1, 2]) {
      const parent = chainNode(engine.firstChain, level + 1);
      const lines = src.lines(level, parent.type);
      expect(lines.strands.length).toBe(depokedState(digits, combo, level + 1)[parent.type].mate.length / 2);
      // walk 40 lines from the first depoked line's first child line
      let line: Line | null = posAt(src, level, parent, false, 0, 0.5);
      let walked = 0, ups = 0;
      for (let k = 0; k < 40 && line; k++) {
        const state = depokedState(digits, combo, level)[line.node.type];
        expect(state.mate[line.a]).toBe(line.b);
        expect(() => seat(src, { ...line!, u: 0.5 })).not.toThrow();
        const above = up(src, { ...line, u: 0.5 });
        if (above) {
          ups++;
          expect(depokedState(digits, combo, level + 1)[above.node.type].mate[above.a]).toBe(above.b);
        }
        line = next(src, line);
        walked++;
      }
      expect(walked).toBeGreaterThan(5);
      expect(ups).toBeGreaterThan(0);
      // a trail walked at this level is the same trail a level up
      const trail = new Trail(src, posAt(src, level, parent, false, 0, 0.5));
      trail.advance(level, 25);
      expect(trail.headAt(level + 1)).not.toBeNull();
      expect(trail.lines).toBeGreaterThan(0);
    }
  });
});
