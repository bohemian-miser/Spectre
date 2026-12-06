import { describe, expect, it } from 'vitest';
import { HEX_TYPES, buildSystem, flatten } from '../../../core';
import { run } from '../../period/period';
import { Unfolder } from '../../harmonicProof/unfold';
import { edgePairs, hexCorners, onSide, supertileStrands } from '../edgeSummary';
import { crossingsOn } from '../metaEdge';

const RULE = [0, 2, 3, 4, 6, 8];
const COMBOS = ['110000001', '140000001', '000000000'];

describe('edgePairs', () => {
  for (const combo of COMBOS) {
    const states = run(RULE, [...combo].map(Number), 3).states;
    const u = new Unfolder(states);
    it(`${combo}: one pair per two border crossings, every crossing once`, () => {
      for (const T of HEX_TYPES) for (const k of [0, 1, 2]) {
        const pairs = edgePairs(states, k, T);
        const n = states[k][T].mate.length;
        expect(pairs.length * 2).toBe(n);
        const ends = pairs.flatMap((x) => [x.p, x.q]).sort((a, b) => a - b);
        expect(ends).toEqual(Array.from({ length: n }, (_, i) => i));
        for (const x of pairs) {
          expect(x.from.i).toBeLessThan(states[k][T].perEdge[x.from.j]);
          expect(x.to.i).toBeLessThan(states[k][T].perEdge[x.to.j]);
        }
      }
    });

    it(`${combo}: each strand starts and ends at the crossing of the supertile edge it names`, () => {
      for (const T of HEX_TYPES) for (const k of [1, 2]) {
        const st = supertileStrands(u, k, T);
        expect(st.crossings).toBe(2 * st.pairs.length);
        for (const x of st.pairs) {
          const a = crossingsOn(T, x.from.j, k, RULE)[x.from.i], b = crossingsOn(T, x.to.j, k, RULE)[x.to.i];
          const first = x.steps[0], last = x.steps[x.steps.length - 1];
          expect([first.path.join('.'), first.entry]).toEqual([a.path.join('.'), a.edge]);
          expect([last.path.join('.'), last.exit]).toEqual([b.path.join('.'), b.edge]);
        }
      }
    });

    it(`${combo}: strands crossing the border plus those closing inside use every chord of every tile once`, () => {
      for (const T of HEX_TYPES) for (const k of [1, 2]) {
        const st = supertileStrands(u, k, T);
        const chords = flatten(buildSystem('hex', k)[T]).reduce((a, t) => a + states[0][t.type as (typeof HEX_TYPES)[number]].mate.length / 2, 0);
        expect(st.pairs.reduce((a, x) => a + x.steps.length, 0) + st.inside.length).toBe(chords);
      }
    });
  }

  it('a U-turn comes back out the edge it went in by', () => {
    // somewhere in these combinations a strand leaves by the edge it entered
    const found = COMBOS.some((combo) => {
      const states = run(RULE, [...combo].map(Number), 3).states;
      return HEX_TYPES.some((T) => [1, 2].some((k) => edgePairs(states, k, T).some((x) => x.from.j === x.to.j)));
    });
    expect(found).toBe(true);
  });
});

describe('hexCorners', () => {
  it('is a regular hexagon whose sides keep the crossings in order', () => {
    for (const T of HEX_TYPES) for (const k of [1, 2]) {
      const c = hexCorners(T, k);
      const sides = c.map((p, j) => Math.hypot(c[(j + 1) % 6].x - p.x, c[(j + 1) % 6].y - p.y));
      for (const l of sides) expect(l).toBeCloseTo(sides[0], 6);
      // ends on one side run from corner j to corner j + 1
      const a = onSide(c, 0, 0, 3), b = onSide(c, 0, 2, 3);
      expect(Math.hypot(a.x - c[0].x, a.y - c[0].y)).toBeLessThan(Math.hypot(b.x - c[0].x, b.y - c[0].y));
    }
  });
});
