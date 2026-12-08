import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HEX_TYPES, buildSystem, flatten, unrootedEngineFor, type HexType } from '../../../core';
import { baseLevels, setup, testAt, type Pick } from '../compute';
import { edgePairs, supertileStrands } from '../edgeSummary';
import { INFINITE_SEED } from '../../explorer/locate';
import { pickStrand, worldAncestors } from '../pickStrand';
import { repeatingTypes } from '../repeat';

const R128 = [1, 2, 8];

/**
 * The combinations of 128 that `repeating.html` lists as repeating with
 * period 2 (`web/public/data/repeating/repeating.json`). Its `clusterS` is
 * the upper of the two levels compared; the base level here is the lower,
 * clusterS - 2, which the test checks with its own comparison.
 */
const data = JSON.parse(readFileSync(new URL('../../../../public/data/repeating/repeating.json', import.meta.url), 'utf8')) as { rules: { rule: string; rows: { combo: string; same: { p: number } | null }[] }[] };
// The repeating page lists which combinations repeat; the level each repeats from
// (two levels up, by this page's own comparison) is found here, not read from the data.
const REPEATING: readonly string[] = data.rules.find((r) => r.rule === '128')!.rows
  .filter((r) => r.same !== null)
  .map((r) => r.combo);

describe('metatiles that come back two levels up', () => {
  it('128 · 011100000: every type from L2, none from L1 (its L1 Lambda pairs like L3, but its children differ)', () => {
    const s = setup('011100000', R128, 5);
    expect(repeatingTypes(s.u.states, R128, '011100000', 2).size).toBe(9);
    expect(repeatingTypes(s.u.states, R128, '011100000', 1).size).toBe(0);
    expect(repeatingTypes(s.u.states, R128, '011100000', 0).size).toBe(0);
    // the pairing at L1 and L3 is the same for Lambda
    expect([...s.u.states[1].Lambda.mate]).toEqual([...s.u.states[3].Lambda.mate]);
  });

  it('023468 · 110000001 has none', () => {
    const s = setup('110000001', [0, 2, 3, 4, 6, 8], 5);
    for (const k of [1, 2, 3]) expect(repeatingTypes(s.u.states, [0, 2, 3, 4, 6, 8], '110000001', k).size).toBe(0);
  });
});

/** Stretches of strands, tested like open strands: the arc of each strand crossing a level-`level` supertile, two per type. */
function arcs(s: ReturnType<typeof setup>, level: number): Pick[] {
  return HEX_TYPES.flatMap((T) => edgePairs(s.u.states, level, T).slice(0, 2).map((e): Pick => {
    const passes = s.u.childPasses(level, T, e.p);
    return { level, type: T, passes, length: s.u.length(level, T, passes), open: true };
  }));
}

describe('strong harmonic from level k', () => {
  for (const combo of REPEATING) {
    it(`128 · ${combo}: every metatile repeats two levels up from some level, and the circuits and strands there pass`, () => {
      const probe = setup(combo, R128, 9);
      let from = 0;
      while (from < 6 && repeatingTypes(probe.u.states, R128, combo, from).size < 9) from++;
      expect(repeatingTypes(probe.u.states, R128, combo, from).size).toBe(9);
      const s = setup(combo, R128, Math.max(5, from + 2));
      // the circuits that close high enough to have pieces at L`from`, and strands crossing a level-(from + 1) supertile
      const tested = [...s.circuits.filter((c) => baseLevels(s, c).includes(from)).slice(0, 8), ...arcs(s, from + 1)];
      for (const c of tested) {
        expect(baseLevels(s, c)).toContain(from);
        expect([c.type, c.length, testAt(s, c, from).strong]).toEqual([c.type, c.length, true]);
      }
    }, 120000);
  }

  it('the data lists all 32 combinations of 128, and none of 023468', () => {
    expect(REPEATING.length).toBe(32);
    expect(data.rules.find((r) => r.rule === '023468')!.rows.every((r) => r.same === null)).toBe(true);
  });

  it('the old tile-level test fails on some of these circuits', () => {
    let failed = 0;
    for (const combo of REPEATING.slice(0, 6)) {
      const s = setup(combo, R128, 5);
      for (const c of s.circuits.slice(0, 6)) if (!testAt(s, c, 0).strong) failed++;
    }
    expect(failed).toBeGreaterThan(0);
  }, 120000);

  it('128 · 011100000, the 2958-tile circuit: fails at tile level, passes from L1 (matched crossings) and at L2 on (same metatiles)', () => {
    const s = setup('011100000', R128, 5);
    const c = s.circuits.find((x) => x.length === 2958)!;
    expect(c).toBeDefined();
    const r = baseLevels(s, c).map((k) => testAt(s, c, k));
    expect(r[0].strong).toBe(false);
    expect(r.find((x) => x.strong)!.k).toBe(1);
    expect(r[1].identity.size).toBe(0);
    expect(r[2].identity.size).toBe(9);
    expect(r.filter((x) => x.k >= 2).every((x) => x.strong)).toBe(true);
  }, 120000);

  it('the infinite line of 128 · 010100000: its stretch fails at tile level and passes from L2', () => {
    const s = setup('010100000', R128, 5);
    // the strand into the world's first tile (under its level-4 ancestor) by its first edge with a strand
    const e = unrootedEngineFor(INFINITE_SEED, 'hex');
    e.ensureLevel(4);
    const t = flatten(buildSystem('hex', 4)[e.ancestorType(4) as HexType])[0];
    const edge = s.states[0][t.type as HexType].perEdge.findIndex((x) => x > 0);
    const p = pickStrand(s, worldAncestors(e, t.id.split('.').map(Number), 5), edge);
    expect(p.closed).toBe(false);
    const r = baseLevels(s, p.pick).map((k) => testAt(s, p.pick, k));
    expect(r[0].strong).toBe(false);
    expect(r[2].strong).toBe(true);
  }, 120000);
});

describe('the one-tile strand of 128 · 011100000, Lambda L3', () => {
  it('runs 3.0 to 4.0 through a single Xi at 2.2.2', () => {
    const s = setup('011100000', R128, 5);
    const st = supertileStrands(s.u, 3, 'Lambda');
    const x = st.pairs.find((p) => p.from.j === 3 && p.from.i === 0 && p.to.j === 4 && p.to.i === 0)!;
    expect(x).toBeDefined();
    expect(x.steps.length).toBe(1);
    expect(x.steps[0].type).toBe('Xi');
    expect([...x.steps[0].path]).toEqual([2, 2, 2]);
    expect(HEX_TYPES).toContain(x.steps[0].type);
  });
});
