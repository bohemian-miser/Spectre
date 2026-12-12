import { describe, expect, it } from 'vitest';
import { HEX_TYPES, childType, comboDigitsFromIndex, comboOptionCounts } from '../../../core';
import { neighboursByEdge } from '../../harmonicProof/adjacency';
import { offsets } from '../../harmonicProof/simulation';
import { stepBorders } from '../../period/fastStep';
import { baseState, step } from '../../period/period';
import { Borders } from '../borders';
import { LINE_COMBO, LINE_RULE } from '../line';
import { Substructures, families, proves, restrict, settles, sizes, tileKey } from '../substructure';

const total = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);

describe('line families', () => {
  it('the infinite line is one family at every level, and it recurs every two levels as the whole metatile', () => {
    const s = new Substructures(LINE_RULE, LINE_COMBO);
    for (let L = 0; L <= 8; L++) expect(s.families(L).count).toBe(1);
    const found = s.recurring(8);
    expect(found).toHaveLength(1);
    const line = found[0];
    expect(line.period).toBe(2);
    expect(line.firstLevel).toBe(1);
    expect(line.whole).toBe(true);
    expect(line.partial).toBe(false);
    expect(line.interleaved).toBe(false);
    expect(line.growth).toBeGreaterThan(1);
    // every line of every type is in it: its tile is the metatiles themselves
    for (let L = 1; L <= 8; L++) expect(line.tiles[(L - 1) % 2] && tileKey(line.tiles[(L - 1) % 2])).toBe(tileKey(s.state(L)));
    expect(line.at.every((a) => a.length === 1)).toBe(true);
    expect(line.settles).toEqual({ after: 0, period: 2 });
  });

  it('128 · 000000000: the 14 lines of the tiles recur at every level and shed other families', () => {
    const s = new Substructures([1, 2, 8], '000000000');
    const found = s.recurring(6);
    expect(found).toHaveLength(1);
    expect(found[0].period).toBe(1);
    expect(found[0].firstLevel).toBe(0);
    expect(total(sizes(found[0].tiles[0]))).toBe(14);
    expect(found[0].whole).toBe(false);
    expect(found[0].growth).toBeGreaterThan(1);
    expect(s.families(3).count).toBe(6);
    // the 14 lines make the level-1 metatiles, and those repeat
    expect(found[0].settles).toEqual({ after: 1, period: 1 });
  });

  it('a line never meets a line of another family, across any edges that can meet', () => {
    const s = new Substructures([0, 2, 3, 4, 6, 8], '000000000');
    const nb = neighboursByEdge();
    const state = s.state(4), f = s.families(4);
    expect(f.count).toBeGreaterThan(1);
    for (const T of HEX_TYPES) {
      const b = state[T], o = offsets(b);
      for (let p = 0; p < b.mate.length; p++) expect(f.of[T][b.mate[p]]).toBe(f.of[T][p]);
      for (let j = 0; j < 6; j++) for (const { U, jj } of nb.get(`${T}.${j}`) ?? []) {
        const uo = offsets(state[U]), m = b.perEdge[j];
        for (let i = 0; i < m; i++) expect(f.of[U][uo[jj] + m - 1 - i]).toBe(f.of[T][o[j] + i]);
      }
    }
  });

  it('`below` is the family of the child crossing each border crossing is', () => {
    const s = new Substructures([0, 2, 3, 4, 6, 8], '000000000');
    const hi = s.families(4), lo = s.families(3), down = s.below(4);
    for (const T of HEX_TYPES) {
      new Borders([0, 2, 3, 4, 6, 8], '000000000').composition(3, T).border.forEach((c, p) => {
        expect(down[hi.of[T][p]]).toBe(lo.of[childType(T, c.slot)!][c.pos]);
      });
    }
  });

  it('a family stepped on its own makes exactly the families of the next level that lie over it', () => {
    const s = new Substructures([0, 2, 3, 4, 6, 8], '000000000');
    const down = s.below(4);
    for (let f = 0; f < s.families(3).count; f++) {
      const up = step(s.tile(3, f)).state, g = families(up);
      const made = Array.from({ length: g.count }, (_, c) => tileKey(restrict(up, (T, pos) => g.of[T][pos] === c))).sort();
      const over: string[] = [];
      down.forEach((under, c) => { if (under === f) over.push(s.key(4, c)); });
      expect(made).toEqual(over.sort());
    }
  });

  it('023468 · 000000000 to level 5: families recur beside lines that do not, each the same pieces at every level', () => {
    const s = new Substructures([0, 2, 3, 4, 6, 8], '000000000');
    const found = s.recurring(5);
    expect(found.length).toBeGreaterThan(0);
    for (const r of found) {
      expect(r.partial).toBe(true);
      expect(r.growth).toBe(1);
      expect(proves(r.tiles[0], r.period).recurs).toBe(true);
      // found again at every level after the first
      expect(r.at.every((a) => a.length > 0)).toBe(true);
      expect(s.key(r.firstLevel, r.family)).toBe(tileKey(r.tiles[0]));
    }
    expect(found.some((r) => r.interleaved)).toBe(true);
    // the largest family keeps growing and is not among them
    const most = (L: number): number => Math.max(...s.families(L).lines);
    expect(most(5)).toBeGreaterThan(most(4));
    expect(found.every((r) => total(sizes(r.tiles[0])) < most(5))).toBe(true);
  }, 60_000);

  it('a family\'s key is the text of its tile, and its tile is the borders restricted to it', () => {
    const s = new Substructures([0, 2, 3, 4, 6, 8], '000000000');
    const f = s.families(3);
    for (let c = 0; c < f.count; c++) {
      expect(s.key(3, c)).toBe(tileKey(s.tile(3, c)));
      expect(s.key(3, c)).toBe(tileKey(restrict(s.state(3), (T, pos) => f.of[T][pos] === c)));
    }
  });

  it('rule 128: the longest line stops growing exactly in the combinations whose recurring families are the same pieces at every level', () => {
    const counts = comboOptionCounts('hex', [1, 2, 8]);
    const all = counts.reduce((a, b) => a * b, 1);
    let growing = 0;
    for (let i = 0; i < all; i++) {
      const combo = comboDigitsFromIndex(counts, i).join('');
      const longest: number[] = [];
      let b = baseState([1, 2, 8], [...combo].map(Number));
      for (let L = 0; L <= 12; L++) {
        longest.push(Math.max(...HEX_TYPES.map((T) => b[T].chords.reduce((x, y) => Math.max(x, y), 0))));
        b = stepBorders(b);
      }
      const longer = new Substructures([1, 2, 8], combo).recurring(8).some((r) => r.growth > 1);
      expect(longest[12] > longest[10]).toBe(longer);
      if (longer) growing++;
    }
    expect(growing).toBeGreaterThan(0);
    expect(growing).toBeLessThan(all);
  });

  it('`longerOver` counts the infinite line and not the families that are the same pieces', () => {
    const line = new Substructures(LINE_RULE, LINE_COMBO).longerOver(6);
    expect(line.longer).toBeGreaterThan(0);
    expect(line.longer).toBe(line.same);
    const still = new Substructures([1, 2, 8], '000000001').longerOver(6);
    expect(still.same).toBeGreaterThan(0);
    expect(still.longer).toBe(0);
    const tangled = new Substructures([0, 2, 3, 4, 6, 8], '000000000').longerOver(5);
    expect(tangled.same).toBeGreaterThan(0);
    expect(tangled.longer).toBe(0);
  }, 60_000);

  it('`proves` says no for a tile that does not come back', () => {
    const s = new Substructures([0, 2, 3, 4, 6, 8], '000000000');
    expect(proves(s.state(2), 1).recurs).toBe(false);
    expect(proves(s.state(2), 2).recurs).toBe(false);
  });

  it('`settles` is null for lines that make more and more lines', () => {
    const s = new Substructures([0, 2, 3, 4, 6, 8], '000000000');
    expect(settles(s.state(0))).toBeNull();
  });

  it('`restrict` refuses half a line', () => {
    const s = new Substructures(LINE_RULE, LINE_COMBO);
    expect(() => restrict(s.state(1), (_T, pos) => pos === 0)).toThrow();
  });
});
