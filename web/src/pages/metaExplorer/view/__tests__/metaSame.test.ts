import { describe, expect, it } from 'vitest';
import { HEX_TYPES, comboOptionCounts, matchingIndicesToCombo, validEdgeSubsets } from '../../../../core';
import { LINE_COMBO, LINE_RULE } from '../../line';
import { MetaEngine, type CachedMetatile } from '../engine';
import { likeness, mirrorMeta, sameMeta, type MetaPrint } from '../metaSame';
import { findRepeat } from '../repeats';

const SLOW = 120_000;

/** Every type's metatile at levels 0 to `top`, compared. */
function panel(rule: readonly number[], combo: string, top: number): CachedMetatile[] {
  const e = new MetaEngine({ rule, combo, unit: 150, samples: 2 });
  for (let L = 0; L < top; L++) for (const T of HEX_TYPES) e.mesh(L, T);
  return e.cached();
}

/** A hexagon with side 1, corners anticlockwise from (1, 0), and lines between crossings (side, share along the side). */
function print(lines: readonly [number, number, number, number][], perEdge: readonly number[]): MetaPrint {
  const corner = (j: number): [number, number] => [Math.cos((j * Math.PI) / 3), Math.sin((j * Math.PI) / 3)];
  const at = (j: number, i: number): [number, number] => {
    const a = corner(j), b = corner(j + 1), u = (i + 1) / (perEdge[j] + 1);
    return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
  };
  return {
    perEdge,
    pairs: lines.flat(),
    corners: [0, 1, 2, 3, 4, 5].flatMap(corner),
    ends: lines.flatMap(([j, i, k, l]) => [...at(j, i), ...at(k, l)]),
  };
}

describe('the same metatile, and its mirror image', () => {
  const a = print([[0, 0, 2, 0], [1, 0, 1, 1]], [1, 2, 1, 0, 0, 0]);

  it('the same pairs in the same places are the same; a moved end or another pairing is not', () => {
    expect(sameMeta(a, print([[0, 0, 2, 0], [1, 0, 1, 1]], [1, 2, 1, 0, 0, 0]))).toBe(true);
    expect(sameMeta(a, print([[0, 0, 1, 0], [1, 1, 2, 0]], [1, 2, 1, 0, 0, 0]))).toBe(false);
    expect(sameMeta(a, { ...a, ends: a.ends.map((v, i) => (i === 3 ? v + 1e-6 : v)) })).toBe(false);
  });

  it('a mirror image is told apart from the same, whichever way it is turned and however its lines are listed', () => {
    // reflected in the x axis: side j becomes side 5 − j run the other way, so crossing i of n becomes n − 1 − i
    const flip = print([[4, 1, 4, 0], [3, 0, 5, 0]], [0, 0, 0, 1, 2, 1]);
    expect(sameMeta(a, flip)).toBe(false);
    expect(mirrorMeta(a, flip)).toBe(true);
    // the same reflection turned by two sixths
    const turned = print([[0, 1, 0, 0], [5, 0, 1, 0]], [2, 1, 0, 0, 0, 1]);
    expect(mirrorMeta(a, turned)).toBe(true);
    // not a mirror image: one line joins other crossings
    expect(mirrorMeta(a, print([[4, 1, 5, 0], [3, 0, 4, 0]], [0, 0, 0, 1, 2, 1]))).toBe(false);
    // a metatile is not called a mirror image of what it is simply the same as
    expect(likeness([a, a, flip])).toEqual([{ sameAs: 0, mirrorOf: -1 }, { sameAs: 0, mirrorOf: -1 }, { sameAs: 2, mirrorOf: 0 }]);
  });
});

describe('the panel\'s comparison on real combinations', () => {
  it('the line: L4, L6 and L8 are labelled with the earliest they are the same as, never a later one', () => {
    const items = panel(LINE_RULE, LINE_COMBO, 9);
    const by = new Map(items.map((c) => [c.key, c]));
    expect(items.filter((c) => c.level === 0).length).toBe(9);
    for (const T of HEX_TYPES) {
      const row = items.filter((c) => c.type === T);
      const l2 = row.find((c) => c.level === 2)!;
      // the earliest of its kind in the row: level 2, or something before it
      const earliest = by.get(l2.sameAs)!;
      expect(earliest.level).toBeLessThanOrEqual(2);
      for (const level of [4, 6, 8]) {
        const c = row.find((x) => x.level === level)!;
        expect(c.sameAs, `${T} L${level}`).toBe(earliest.key);
        // and that earliest one is the first of everything it is the same as
        expect(by.get(c.sameAs)!.sameAs).toBe(c.sameAs);
      }
      for (const level of [5, 7, 9]) expect(row.find((x) => x.level === level)!.sameAs).toBe(row.find((x) => x.level === 3)!.sameAs);
    }
    const r = findRepeat(items);
    expect(r).not.toBeNull();
    expect(r!.period).toBe(2);
    console.log(`the line: ${JSON.stringify(r)}; ${items.filter((c) => c.sameAs === c.key && c.mirrorOf).length} mirror images`);
  }, SLOW);

  it('the line: a level is the mirror image of the one before it, and is not called the same', () => {
    const items = panel(LINE_RULE, LINE_COMBO, 5);
    const mirrors = items.filter((c) => c.sameAs === c.key && c.mirrorOf !== '');
    expect(mirrors.length).toBeGreaterThan(0);
    for (const c of mirrors) expect(c.mirrorOf).not.toBe(c.key);
    // a copy of an earlier metatile is never also called a mirror image
    for (const c of items) if (c.sameAs !== c.key) expect(c.mirrorOf).toBe('');
  }, SLOW);

  it('some combination has a metatile that is the same as its own tile: found by comparing, over the rules and their first combinations', () => {
    const found: string[] = [];
    let tried = 0;
    for (const v of validEdgeSubsets('hex')) {
      if (v.edges.length === 0) continue;
      const counts = comboOptionCounts('hex', v.edges);
      const total = counts.reduce((x, y) => x * y, 1);
      for (let n = 0; n < Math.min(total, 12) && found.length === 0; n++) {
        const matching: number[] = [];
        let k = n;
        for (const c of counts) { matching.push(k % c); k = Math.floor(k / c); }
        const combo = matchingIndicesToCombo('hex', v.edges, matching);
        if (!combo) continue;
        tried++;
        let items: CachedMetatile[];
        try { items = panel(v.edges, combo, 3); } catch { continue; }
        const by = new Map(items.map((c) => [c.key, c]));
        for (const c of items) {
          const first = by.get(c.sameAs)!;
          if (c.level >= 1 && first.level === 0 && first.type === c.type) found.push(`${v.edges.join('')} · ${combo}: ${c.type} L${c.level} is the same as its tile`);
        }
      }
      if (found.length) break;
    }
    console.log(`${tried} combinations tried; ${found.join('; ')}`);
    expect(found.length).toBeGreaterThan(0);
  }, SLOW);

  it('023468 · 110000001: nothing is the same as anything, and nothing repeats', () => {
    const items = panel([0, 2, 3, 4, 6, 8], '110000001', 3);
    for (const c of items.filter((x) => x.level >= 1)) expect(c.sameAs).toBe(c.key);
    expect(findRepeat(items)).toBeNull();
  }, SLOW);
});
