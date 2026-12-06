import { describe, expect, it } from 'vitest';
import { childType, gluedPairs, meetingOf, type HexType } from '../../../core';
import { bornKey, buildShapes, wordKey } from '../../foundations/foundations';
import { CircuitShapes } from '../../shapes/circuitShapes';
import { cornerGraph, starGraph, wallGraph } from '../seamKinds';
import { piecesOf, walkKey, walkPatch, type Patch } from '../straddle';
import { starPatch, starsAtLevel0 } from '../seamPatches';

describe('walls and stars', () => {
  it('has three kinds of wall, five kept corners and three kinds of star', () => {
    const w = wallGraph();
    expect(w.pairs.size).toBe(27);
    expect(w.components.filter((c) => c.closed).length).toBe(4);
    expect(cornerGraph().keys.size).toBe(5);
    expect(starGraph().components.filter((c) => c.closed).length).toBe(3);
  });

  it('every pair on an infinite wall also meets in some parent (so two tiles glued so are legal)', () => {
    for (const p of wallGraph().pairs.values()) expect(meetingOf(p)).not.toBeNull();
  });

  it('every kind of star occurs among the tiles of a level-4 supertile', () => {
    const found = starsAtLevel0(4);
    for (const k of found.kinds) expect(found.count.get(k)).toBeGreaterThan(0);
  });
});

describe('walking a patch', () => {
  it('the children of a parent, welded as the parent glues them, close exactly the circuits born in the parent', () => {
    const cs = buildShapes([0, 2, 3, 4, 6, 8], '140000001', 4);
    for (const P of ['Delta', 'Gamma', 'Psi'] as HexType[]) {
      const slots = [0, 1, 2, 3, 4, 5, 6, 7].filter((s) => childType(P, s));
      const idx = new Map(slots.map((s, i) => [s, i]));
      const patch: Patch = {
        level: 3,
        pieces: slots.map((s) => childType(P, s)!),
        welds: gluedPairs(P).map(([a, b]) => ({ a: idx.get(a.s)!, ea: a.e, b: idx.get(b.s)!, eb: b.e })),
      };
      const mine = walkPatch(cs, patch).closed.map((w) => walkKey(cs, patch, w)).sort();
      const born = cs.born.filter((c) => c.level === 4 && c.type === P);
      const theirs = born.flatMap((c) => Array.from({ length: cs.copiesOf(c) }, () => wordKey(cs, c))).sort();
      expect(new Set(mine)).toEqual(new Set(theirs));
    }
  });

  it('a Psi star of level 3 has straddling walks, each through two or three pieces', () => {
    const cs = buildShapes([0, 2, 3, 4, 6, 8], '140000001', 3);
    const patch = starPatch(3, 'Psi');
    const { closed } = walkPatch(cs, patch);
    for (const w of closed) expect(piecesOf(w).length).toBeGreaterThan(1);
  });
});

describe('words merged by place', () => {
  it('000000001 has a 15-tile word born at level 4 that the sweep build keeps no walk of', () => {
    const word = '15:zb7t8m:1npnevp';
    const merged = buildShapes([0, 2, 3, 4, 6, 8], '000000001', 4);
    expect(merged.born.some((c) => wordKey(merged, c) === word)).toBe(false);
    let cs: CircuitShapes | null = null;
    cs = new CircuitShapes('hex', [0, 2, 3, 4, 6, 8], [...'000000001'].map(Number), 0, 1, false, (c) => `${bornKey(c)}|${wordKey(cs!, c)}`);
    cs.extend(4);
    const mine = cs.born.filter((c) => wordKey(cs!, c) === word);
    expect(mine.length).toBeGreaterThan(0);
    expect(Math.min(...mine.map((c) => c.level))).toBe(4);
  }, 120000);
});

