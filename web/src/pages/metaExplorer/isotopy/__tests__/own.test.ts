import { describe, expect, it } from 'vitest';
import { seededChain } from '../../address';
import { Borders } from '../../borders';
import { LINE_COMBO, LINE_RULE } from '../../line';
import { MetaTiling } from '../../tiling';
import { ownCluster } from '../own';

describe('a supertile on its own', () => {
  it('is every placed supertile of its type up to a motion of the whole and a shift of the hexagon', () => {
    let seen = 0;
    const types = new Set<string>();
    for (const [rule, combo] of [[LINE_RULE, LINE_COMBO], [[2, 5, 8], '001010110']] as const) for (const level of [0, 1]) {
      const borders = new Borders(rule, combo);
      const tiling = new MetaTiling(seededChain('Delta', 11), borders, 4);
      for (const c of tiling.morph(level).near(0, 0, 16)) {
        const own = ownCluster(borders, level, c.type, 4);
        expect(own.from.length).toBe(c.from.length);
        // the motion that takes the lone cluster's children onto the placed ones: from two of its points
        const z = (p: Float64Array, i: number): [number, number] => [p[2 * i], p[2 * i + 1]];
        const [a0, a1] = [z(own.from, 0), z(own.from, 1)], [b0, b1] = [z(c.from, 0), z(c.from, 1)];
        const dx = a1[0] - a0[0], dy = a1[1] - a0[1], ex = b1[0] - b0[0], ey = b1[1] - b0[1], d = dx * dx + dy * dy;
        const re = (ex * dx + ey * dy) / d, im = (ey * dx - ex * dy) / d;
        expect(Math.hypot(re, im)).toBeCloseTo(1, 9);
        const map = (p: [number, number]): [number, number] => [re * (p[0] - a0[0]) - im * (p[1] - a0[1]) + b0[0], im * (p[0] - a0[0]) + re * (p[1] - a0[1]) + b0[1]];
        let shift: [number, number] | null = null;
        for (let i = 0; i < own.from.length / 2; i++) {
          const f = map(z(own.from, i)), t = map(z(own.to, i));
          expect(Math.hypot(f[0] - c.from[2 * i], f[1] - c.from[2 * i + 1])).toBeLessThan(1e-9);
          const s: [number, number] = [c.to[2 * i] - t[0], c.to[2 * i + 1] - t[1]];
          shift ??= s;
          expect(Math.hypot(s[0] - shift[0], s[1] - shift[1])).toBeLessThan(1e-9);
        }
        // and the same for its lines
        c.strands.forEach((s, k) => {
          const o = own.strands[k];
          for (let i = 0; i < s.from.length / 2; i++) {
            const f = map(z(o.from, i)), t = map(z(o.to, i));
            expect(Math.hypot(f[0] - s.from[2 * i], f[1] - s.from[2 * i + 1])).toBeLessThan(1e-9);
            expect(Math.hypot(s.to[2 * i] - t[0] - shift![0], s.to[2 * i + 1] - t[1] - shift![1])).toBeLessThan(1e-9);
          }
        });
        seen++; types.add(c.type);
      }
    }
    expect(seen).toBeGreaterThan(40);
    expect(types.size).toBe(9);
  }, 120000);
});
