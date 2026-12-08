import { describe, expect, it } from 'vitest';
import { depokedState } from '../../../lib/hierarchy/depoke';
import { chainNode } from '../address';
import { Trail, next, posAt, seat, up, type Line } from '../follow';
import { MetaEngine } from '../view/engine';
import { Follower, trailSegment } from '../view/followEngine';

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

/**
 * The trail drawn at the level it was walked at and at the levels below
 * is one line: each end of a drawn segment is the end of another, but for
 * the trail's own two ends and where it leaves the supertiles laid out.
 * The turns given up at a level (`turnUp`) are lit with the line they
 * join a level up.
 */
describe('a trail in the Depoked mode, drawn below the level it is kept at', () => {
  it('258 · 001010110', { timeout: 600000 }, () => {
    const e = new MetaEngine({ rule: [2, 5, 8], combo: '001010110', unit: 120, samples: 3, depoke: true });
    const f = new Follower(e);
    const L = 2;
    e.setLevel(L);
    const view = (l: number) => e.around(l, e.camera(l, { x: 0, y: 0 }), 6000, 6000, 120);
    const p = view(L).find((q) => q.key === '')!;
    expect(f.pick(L, p.key, false, 0, 1.3)).toBe(true);
    f.walk(L, 40, null);
    // drawing it a level up keeps the record there
    f.level(L + 1, view(L + 1));
    for (const l of [L, L - 1]) {
      const tl = f.level(l, view(l));
      const ends: number[][] = [];
      for (let i = 0; i < tl.segments; i++) {
        const g = trailSegment(tl.verts, i);
        if (Math.hypot(g.from[2] - g.from[0], g.from[3] - g.from[1]) > 1e-9) ends.push([g.from[0], g.from[1], g.tau[0]], [g.from[2], g.from[3], g.tau[1]]);
      }
      const [lo, hi] = f.state().tau;
      const key = (x: number, y: number): string => `${Math.round(x * 1e5)},${Math.round(y * 1e5)}`;
      const count = new Map<string, number>();
      for (const [x, y] of ends) count.set(key(x, y), (count.get(key(x, y)) ?? 0) + 1);
      const loose = ends.filter(([x, y, tau]) => count.get(key(x, y)) === 1 && Math.abs(tau - lo) > 1e-6 && Math.abs(tau - hi) > 1e-6);
      expect(ends.length, `level ${l}`).toBeGreaterThan(100);
      expect(loose.map(([x, y, tau]) => `${x.toFixed(3)},${y.toFixed(3)} at ${tau.toFixed(3)}`), `loose ends of the trail drawn at level ${l}`).toEqual([]);
    }
  });
});
