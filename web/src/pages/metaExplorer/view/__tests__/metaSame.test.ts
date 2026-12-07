import { describe, expect, it } from 'vitest';
import { HEX_TYPES, comboOptionCounts, matchingIndicesToCombo, validEdgeSubsets } from '../../../../core';
import { LINE_COMBO, LINE_RULE } from '../../line';
import { MetaEngine, type CachedMetatile } from '../engine';
import { drawMetatile } from '../metaDraw';
import { flipped, likeness, mirrorMeta, sameMeta, type MetaPrint } from '../metaSame';
import { firstRepeat } from '../repeats';

const SLOW = 120_000;

/** Every type's metatile at levels 0 to `top`, compared. */
function panel(rule: readonly number[], combo: string, top: number, cacheSegments?: number): CachedMetatile[] {
  const e = new MetaEngine({ rule, combo, unit: 150, samples: 2, cacheSegments });
  for (let L = 0; L < top; L++) for (const T of HEX_TYPES) e.mesh(L, T);
  return e.cached();
}

describe('the same pairing, and a pairing the other way round', () => {
  const a: MetaPrint = { perEdge: [1, 2, 1, 0, 0, 0], pairs: [0, 0, 2, 0, 1, 0, 1, 1] };

  it('the same pairs are the same however they are listed; another pairing or another count is not', () => {
    expect(sameMeta(a, { perEdge: [1, 2, 1, 0, 0, 0], pairs: [1, 1, 1, 0, 2, 0, 0, 0] })).toBe(true);
    expect(sameMeta(a, { perEdge: [1, 2, 1, 0, 0, 0], pairs: [0, 0, 1, 0, 1, 1, 2, 0] })).toBe(false);
    expect(sameMeta(a, { perEdge: [1, 2, 1, 0, 0, 2], pairs: [0, 0, 2, 0, 1, 0, 1, 1] })).toBe(false);
  });

  it('a pairing read the other way round is a mirror, whichever side it starts from, and is not the same', () => {
    for (let k = 0; k < 6; k++) {
      const m = flipped(a, k);
      expect(mirrorMeta(a, m)).toBe(true);
      expect(flipped(m, k)).toEqual({ perEdge: [...a.perEdge], pairs: [...a.pairs] });
    }
    expect(sameMeta(a, flipped(a, 3))).toBe(false);
    // one line moved: no longer a mirror
    const m = flipped(a, 2);
    expect(mirrorMeta(a, { perEdge: m.perEdge, pairs: [...m.pairs.slice(0, 4), m.pairs[4], m.pairs[5], m.pairs[0], m.pairs[1]] })).toBe(false);
    // a copy is never also called a mirror
    expect(likeness([a, a, flipped(a, 1)])).toEqual([{ sameAs: 0, mirrorOf: -1 }, { sameAs: 0, mirrorOf: -1 }, { sameAs: 2, mirrorOf: 0 }]);
  });

  it('is drawn one way round whatever level it is from: the same pairing, the same picture', () => {
    const d = drawMetatile(a.perEdge, a.pairs, 9);
    expect(d.corners.length).toBe(12);
    expect(d.paths.length).toBe(2 * 9 * 2);
    // corners anticlockwise from (1, 0); the first line starts at the middle of side 0
    expect(d.corners.slice(0, 4)).toEqual([1, 0, Math.cos(Math.PI / 3), Math.sin(Math.PI / 3)]);
    expect(d.paths[0]).toBeCloseTo((1 + Math.cos(Math.PI / 3)) / 2, 12);
    expect(d.paths[1]).toBeCloseTo(Math.sin(Math.PI / 3) / 2, 12);
    expect(drawMetatile(a.perEdge, a.pairs, 9)).toEqual(d);
  });
});

describe('the panel\'s comparison on real combinations', () => {
  it('the infinite line: period 2 from L1, and every copy labelled with the earliest of its kind', () => {
    const items = panel(LINE_RULE, LINE_COMBO, 9);
    const by = new Map(items.map((c) => [c.key, c]));
    expect(items.filter((c) => c.level === 0).map((c) => c.key)).toEqual(HEX_TYPES.map((T) => `tile.${T}`));
    // L3 is L1 again: the first whole column that is an earlier one
    expect(firstRepeat(items)).toEqual({ level: 3, same: 1, period: 2 });
    for (const T of HEX_TYPES) {
      const row = items.filter((c) => c.type === T);
      for (const c of row) {
        const first = by.get(c.sameAs)!;
        // labelled with the first of its kind, which is at or before its own level, and is itself the first
        expect(first.level).toBeLessThanOrEqual(c.level);
        expect(first.sameAs).toBe(first.key);
        // L3 on repeats L1 on: no label points past L2
        if (c.level >= 3) expect(first.level, `${T} L${c.level}`).toBeLessThanOrEqual(2);
      }
      // {L2, L4, L6, L8} and {L1, L3, L5, L7, L9} each under one label
      for (const level of [4, 6, 8]) expect(row.find((c) => c.level === level)!.sameAs).toBe(row.find((c) => c.level === 2)!.sameAs);
      for (const level of [3, 5, 7, 9]) expect(row.find((c) => c.level === level)!.sameAs).toBe(row.find((c) => c.level === 1)!.sameAs);
    }
  }, SLOW);

  it('128 · 000000000: every type is the same from L1 on, period 1', () => {
    const items = panel([1, 2, 8], '000000000', 5);
    expect(firstRepeat(items)).toEqual({ level: 2, same: 1, period: 1 });
    for (const T of HEX_TYPES) {
      const row = items.filter((c) => c.type === T && c.level >= 1);
      expect(new Set(row.map((c) => c.sameAs)).size).toBe(1);
    }
  }, SLOW);

  it('some combination has a metatile with the pairing of its own tile: found by comparing, over the rules and their first combinations', () => {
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
          if (c.level >= 1 && first.level === 0 && first.type === c.type) found.push(`${v.edges.join('')} · ${combo}: ${c.type} L${c.level} has its tile's pairing`);
        }
      }
      if (found.length) break;
    }
    console.log(`${tried} combinations tried; ${found.join('; ')}`);
    expect(found.length).toBeGreaterThan(0);
  }, SLOW);

  it('023468 · 110000001: no level repeats another', () => {
    const items = panel([0, 2, 3, 4, 6, 8], '110000001', 3);
    expect(firstRepeat(items)).toBeNull();
    // its borders grow every level, so no metatile of level 1 or more has an earlier one's pairing
    for (const c of items.filter((x) => x.level >= 1)) expect(c.sameAs).toBe(c.key);
  }, SLOW);
});

describe('the panel\'s records outlive the meshes', () => {
  it('every level built is still listed, with its early labels, after the mesh cache has dropped it', () => {
    // a cache of 3,000 segments holds two or three levels of the line
    const items = panel(LINE_RULE, LINE_COMBO, 9, 3000);
    expect([...new Set(items.map((c) => c.level))]).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(items.length).toBe(10 * HEX_TYPES.length);
    const by = new Map(items.map((c) => [c.key, c]));
    for (const c of items) if (c.level >= 3) expect(by.get(c.sameAs)!.level).toBeLessThanOrEqual(2);
  }, SLOW);

  it('and after the picture is drawn at another size, which rebuilds every mesh', () => {
    const engine = new MetaEngine({ rule: LINE_RULE, combo: LINE_COMBO, unit: 150 });
    for (let L = 0; L <= 6; L++) for (const T of HEX_TYPES) engine.mesh(L, T);
    expect(engine.setSize(450)).toBe(true);
    for (const T of HEX_TYPES) engine.mesh(7, T);
    const after = engine.cached().filter((c) => c.level >= 1);
    expect([...new Set(after.map((c) => c.level))]).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(after.length).toBe(8 * HEX_TYPES.length);
  }, SLOW);
});
