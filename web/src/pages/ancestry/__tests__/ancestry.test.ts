import { describe, expect, it } from 'vitest';
import { codeAbove, handedForm, mirrorForm, placedIn, startTiles } from '../../breakdowns/starts';
import { strandFrom, walkerOf } from '../../breakdowns/lift';
import { circuitOf } from '../../hierarchies/job';
import { findStacks } from '../../hierarchies/outcomes';
import { MOST_ABOVE, atHeight, ordered, stackOf, stackText } from '../../hierarchies/stacks';
import { cellAt, cellName, cellOf, placeAll, summaryAt, tallOf, tileAncestries, type Depth } from '../ancestry';
import { sampleSize, work, type Reply } from '../job';
import { DEFAULT_STATE, readState, writeState } from '../address';

function drain<T, R>(g: Generator<T, R>): R { for (;;) { const r = g.next(); if (r.done) return r.value; } }

const RULE = [0, 2, 3, 4, 6, 8];
// the walks take seconds each on a small machine

function counted(combo: string, level: number, tiles: number, height: number | null) {
  const walker = walkerOf(RULE, combo);
  const circuit = circuitOf(walker, level, tiles);
  const found = drain(findStacks(walker, circuit, height, MOST_ABOVE));
  const texts = atHeight(ordered(found.stacks), found.height);
  const p = placeAll(walker, circuit, found.stacks);
  const tall = tallOf(p, texts, found.height);
  const depths = Array.from({ length: p.tiles }, (_, t) => tileAncestries(p, tall, t, null));
  return { walker, circuit, found, texts, p, tall, depths };
}

const counts = (depths: readonly (readonly Depth[])[], d: number): number[] => depths.map((t) => t[d - 1].count);

describe('placeAll and tallOf', { timeout: 120_000 }, () => {
  const c = counted('140000001', 5, 57, 6);

  it('gives every tile the address it has when the circuit is placed in the whole hierarchy', () => {
    const { walker, circuit, texts, p, tall } = c;
    for (let h = 0; h < texts.length; h += 97) {
      const states = placedIn(walker, { address: { leaf: circuit[0].address.leaf, path: [] }, entry: circuit[0].entry }, stackOf(texts[h])!, circuit.length + 1).states;
      states.slice(0, circuit.length).forEach((st, i) => {
        st.address.path.forEach((l, level) => expect(cellAt(p, tall, h, p.tileOf[i], level)).toBe(cellOf(l.parent, l.slot)));
      });
    }
  });

  it('finds stacks none of which is the bottom of another, so each hierarchy extends exactly one', () => {
    const texts = c.found.stacks.map(stackText);
    const set = new Set(texts);
    for (const t of texts) for (let len = 2; len < t.length; len += 2) expect(set.has(t.slice(0, len))).toBe(false);
  });

  it('numbers the 57 tiles of the circuit as its 42 tiles, a tile met twice keeping one number', () => {
    expect(c.p.tileOf).toHaveLength(57);
    expect(c.p.tiles).toBe(42);
    const states = placedIn(c.walker, { address: { leaf: c.circuit[0].address.leaf, path: [] }, entry: c.circuit[0].entry }, c.found.stacks[0], 58).states.slice(0, 57);
    states.forEach((a, i) => states.forEach((b, j) => expect(c.p.tileOf[i] === c.p.tileOf[j]).toBe(codeAbove(a.address, 0) === codeAbove(b.address, 0))));
  });
});

describe('tileAncestries', { timeout: 120_000 }, () => {
  // [combo, level, tiles, height, hierarchies]
  const cases: [string, number, number, number | null, number][] = [
    ['140000001', 5, 57, null, 480],
    ['140000001', 5, 57, 6, 6288],
    ['140000001', 3, 60, 5, 559],
    ['000000000', 5, 27, 4, 559],
    ['120000001', 5, 516, null, 135],
  ];
  for (const [combo, level, tiles, height, total] of cases) {
    it(`is flat at the full height: the ${tiles} of ${combo} ${height ?? 'lowest'}`, () => {
      const { texts, found, depths } = counted(combo, level, tiles, height);
      expect(texts).toHaveLength(total);
      expect(new Set(counts(depths, found.height))).toEqual(new Set([total]));
      // the counts never fall going up, and what is listed and what is not add up to every hierarchy
      for (const t of depths) {
        for (let d = 1; d < found.height; d++) expect(t[d].count).toBeGreaterThanOrEqual(t[d - 1].count);
        for (const x of t) expect(x.top.reduce((a, s) => a + s.hierarchies, 0) + x.rest).toBe(total);
      }
    });
  }

  it('gives the 57 of 140000001 the same count on every tile at every depth', () => {
    const { depths } = counted('140000001', 5, 57, 6);
    expect([1, 2, 3, 4, 5, 6].map((d) => [...new Set(counts(depths, d))])).toEqual([[1], [2], [19], [134], [786], [6288]]);
    // one tile's short address tells the others': the same split of the hierarchies on every tile
    for (const t of depths) expect(t[2].top.map((s) => s.hierarchies)).toEqual(depths[0][2].top.map((s) => s.hierarchies));
    expect(depths[0][1].top.map((s) => `${s.cells.map(cellName).join(' · ')}: ${s.hierarchies}`)).toEqual(['Phi·5 · Psi·6: 3802', 'Phi·5 · Pi·6: 2486']);
  });

  it('varies over the tiles of the 27 of 000000000 at depth 1 and of the 516 of 120000001 at depths 2 and 3', () => {
    const a = counted('000000000', 5, 27, null).depths;
    expect(summaryAt(a, 1)).toMatchObject({ min: 1, max: 3 });
    const b = counted('120000001', 5, 516, null).depths;
    expect(summaryAt(b, 2)).toMatchObject({ min: 1, max: 2 });
    expect(summaryAt(b, 3)).toMatchObject({ min: 6, max: 7 });
  });

  it('counts over a sample when asked, flat at its size', () => {
    const { p, tall } = counted('140000001', 5, 57, 6);
    const which = Int32Array.from({ length: 500 }, (_, i) => i * 12);
    const t = tileAncestries(p, tall, 3, which);
    expect(t[5].count).toBe(500);
    expect(t[0].count).toBe(1);
  });
});

describe('placements', { timeout: 120_000 }, () => {
  // [combo, level, tiles, starts alike, mirror axis, hierarchies at the lowest height and one up]
  const cases: [string, number, number, number, boolean, number, number][] = [
    ['140000001', 5, 57, 3, false, 480, 6288],
    ['140000001', 3, 60, 1, false, 9, 71],
    ['140000001', 5, 303, 1, false, 9, 71],
    ['120000001', 5, 516, 3, false, 135, 2934],
    ['000000000', 5, 15, 3, true, 267, 3624],
    ['000000000', 5, 27, 1, true, 9, 71],
  ];
  for (const [combo, level, tiles, k, mirror, low, up] of cases) {
    it(`finds the ${tiles} of ${combo} ${k} times in each place`, () => {
      const walker = walkerOf(RULE, combo);
      const circuit = circuitOf(walker, level, tiles);
      // the k start tiles are all forwards (the orbits below are forward shifts), so a mirror axis adds nothing
      expect(startTiles(walker, circuit)).toBe(k);
      const word = strandFrom(walker, circuit[0], tiles + 1)!.word;
      expect(handedForm(word) === mirrorForm(word)).toBe(mirror);
      const lowest = drain(findStacks(walker, circuit, null, MOST_ABOVE));
      for (const [height, total] of [[lowest.lowest, low], [lowest.lowest + 1, up]]) {
        const found = height === lowest.lowest ? lowest : drain(findStacks(walker, circuit, height, MOST_ABOVE));
        const texts = atHeight(ordered(found.stacks), height);
        expect(texts).toHaveLength(total);
        expect(total % k).toBe(0);
        if (k === 1 || total > 3000) continue;
        // started a k-th of the way round, each hierarchy is another of the list: the list falls into placements of k hierarchies each
        const p = placeAll(walker, circuit, found.stacks);
        const tall = tallOf(p, texts, height);
        const set = new Set(texts);
        const step = tiles / k;
        const seen = new Set<string>();
        let orbits = 0;
        texts.forEach((t, h) => {
          if (seen.has(t)) return;
          orbits++;
          for (let j = 0; j < k; j++) {
            const tile = p.tileOf[(j * step) % tiles];
            const u = Array.from({ length: height }, (_, level) => { const c = cellAt(p, tall, h, tile, level); return `${c >> 3}${c & 7}`; }).join('');
            expect(set.has(u)).toBe(true);
            seen.add(u);
          }
        });
        expect(orbits).toBe(total / k);
        expect(seen.size).toBe(total);
      }
    });
  }
});

describe('work', { timeout: 120_000 }, () => {
  it('reports the stacks, then a result with a depth per level for every tile', () => {
    const replies: Reply[] = [];
    work({ subset: RULE, combo: '140000001', level: 3, tiles: 60, height: 4 }, (r) => replies.push(r));
    const stacks = replies.find((r) => r.type === 'stacks');
    expect(stacks).toMatchObject({ lowest: 3, height: 4, total: 71, sampled: 71, alike: 1 });
    const result = replies.find((r) => r.type === 'result');
    if (result?.type !== 'result') throw new Error('no result');
    expect(result.tileOf).toHaveLength(60);
    expect(result.depths).toHaveLength(43);
    for (const t of result.depths) expect(t.map((x) => x.count)).toEqual([1, 1, 9, 71]);
    expect(stackOf(result.drawn)!.length).toBeLessThanOrEqual(4);
  });

  it('samples when the hierarchies times the tiles times the height pass the budget', () => {
    expect(sampleSize(60612, 42, 7)).toBe(60612);
    expect(sampleSize(60612, 447, 8)).toBeLessThan(60612);
    expect(sampleSize(60612, 447, 8)).toBeGreaterThanOrEqual(1000);
  });
});

describe('state', () => {
  it('reads what it writes, and the defaults from nothing', () => {
    const s = { rule: '023468', combo: '120000001', level: 6, tiles: 516, height: 6, depth: 3 };
    expect(readState(`?${writeState(s)}`)).toEqual(s);
    expect(readState('')).toEqual(DEFAULT_STATE);
    expect(readState('?depth=x&height=0')).toMatchObject({ depth: 1, height: null });
  });
});
