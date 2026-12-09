import { describe, expect, it } from 'vitest';
import { HEX_TYPES } from '../../../core';
import { Borders } from '../borders';
import { linesOf } from '../climb';
import { depokedState } from '../depoke';
import { Fates, type Fate } from '../fates';
import { tilesAt } from '../catalogue';
import { Climb, type Step } from '../graph';

/** Rule 128 combinations: no circuits at all; circuits at level 1 only; circuits every level; circuits at alternate counts. */
const COMBOS = ['010100000', '000010000', '000000000', '000000001', '011100000', '011010000'];

describe('fates are null until the borders repeat', () => {
  it('023468 has not repeated by level 3', () => {
    const borders = new Borders([0, 2, 3, 4, 6, 8], '110000001');
    borders.state(3);
    expect(Fates.of(borders)).toBeNull();
  });
});

/**
 * Each line's fate, from level 0 to the first repeat, against the climb
 * over every way up: an `always` line has every path closed by `within`
 * levels and not sooner, a `never` line has no path closing, and a
 * `depends` line has a path that closes and an escape that, followed one
 * way up at a time, never closes and comes back to the same line of the
 * same border set after each lap. Returns how many lines have each fate.
 */
function crossCheck(borders: Borders): Record<Fate['kind'], number> {
  const fates = Fates.of(borders)!;
  const r = borders.repeat()!;
  const deep = r.start + 2 * r.length + 2;
  const kinds = { always: 0, never: 0, depends: 0 };
  for (let level = 0; level <= r.start + r.length; level++) for (const T of HEX_TYPES) for (const low of linesOf(borders, level, T)) {
    const fate = fates.fate(level, T, low);
    kinds[fate.kind]++;
    const climb = new Climb(borders, { level, type: T, low }, { kind: 'all' });
    if (fate.kind === 'always') {
      // every path has closed by `within` levels up, and not one level sooner
      climb.climbTo(level + fate.within);
      expect(climb.done).toBe(true);
      expect(climb.top).toBe(level + fate.within);
      continue;
    }
    if (fate.kind === 'never') {
      climb.climbTo(level + deep);
      for (const l of climb.levels) expect(l.closes.size).toBe(0);
      continue;
    }
    // some path closes, within as many levels as the folded graph has nodes
    let closes = false;
    for (let l = level; l < level + fates.size && !closes; l++) closes = climb.climbTo(l + 1).levels[l + 1 - level].closes.size > 0;
    expect(closes).toBe(true);
    // and the escape never closes: after the prefix and after each lap of the cycle the line is the same line of the same border set
    const { prefix, cycle } = fate.escape;
    expect(cycle.length).toBeGreaterThan(0);
    const laps = 3;
    const steps: Step[] = [...prefix, ...Array.from({ length: laps }, () => cycle).flat()];
    const along = new Climb(borders, { level, type: T, low }, { kind: 'steps', at: (i) => steps[i] }).climbTo(level + steps.length);
    expect(along.top).toBe(level + steps.length);
    for (const l of along.levels) expect(l.closes.size).toBe(0);
    const at = (i: number) => { const [x] = along.levels[i].lines.values(); return `${borders.id(level + i)}|${x.type}|${x.low}`; };
    for (let k = 1; k <= laps; k++) expect(at(prefix.length + k * cycle.length)).toBe(at(prefix.length));
  }
  return kinds;
}

describe.each(COMBOS.map((c) => [c]))('rule 128 · %s', (combo) => {
  const borders = new Borders([1, 2, 8], combo);
  // build until the borders repeat
  for (let l = 1; !borders.repeat(); l++) borders.state(l);

  it('each line\'s fate agrees with climbing every chain of links', () => {
    const kinds = crossCheck(borders);
    if (combo === '010100000') expect(kinds).toMatchObject({ always: 0, depends: 0 });
    expect(kinds.always + kinds.never + kinds.depends).toBeGreaterThan(0);
  });
});

describe('depoked 258 · 001010110', () => {
  // the full borders grow without end; the depoked ones repeat
  const borders = new Borders([2, 5, 8], '001010110', { depoked: true });
  for (let l = 1; !borders.repeat(); l++) borders.state(l);

  it('repeats, with the depoked metatiles of the library at each level', () => {
    const r = borders.repeat()!;
    for (let l = 0; l <= r.start + r.length + 1; l++) {
      const want = depokedState([2, 5, 8], '001010110', l);
      for (const T of HEX_TYPES) {
        expect([...borders.state(l)[T].mate]).toEqual([...want[T].mate]);
        expect(borders.state(l)[T].perEdge).toEqual(want[T].perEdge);
      }
    }
  });

  it('has lines with a decided fate, and each line\'s fate agrees with climbing every chain', () => {
    const kinds = crossCheck(borders);
    expect(kinds.always + kinds.never).toBeGreaterThan(0);
  });
});

describe.each([
  { rule: [0, 2, 3, 4, 6, 8], combo: '110000001' },
  { rule: [0, 1, 2, 3, 4, 5, 6, 8], combo: '400420040' },
  { rule: [2, 5, 8], combo: '001010110' },
])('$rule · $combo with corner circles removed', ({ rule, combo }) => {
  const borders = new Borders(rule, combo, { depoked: true, corners: 'circles' });
  for (let l = 1; !borders.repeat(); l++) borders.state(l);

  it('repeats, so every line has a fate, and each line\'s fate agrees with climbing every chain', () => {
    const kinds = crossCheck(borders);
    expect(kinds.always + kinds.never + kinds.depends).toBeGreaterThan(0);
  });
});

describe('the combinations above between them show every fate', () => {
  it('always, never and depends each occur', () => {
    const seen = new Set<string>();
    for (const combo of COMBOS) {
      const borders = new Borders([1, 2, 8], combo);
      for (let l = 1; !borders.repeat(); l++) borders.state(l);
      const fates = Fates.of(borders)!;
      for (const T of HEX_TYPES) for (const low of linesOf(borders, 0, T)) seen.add(fates.fate(0, T, low).kind);
    }
    expect([...seen].sort()).toEqual(['always', 'depends', 'never']);
  });
});

describe('carried and growing edges (FORMAL.md, Gap 6)', () => {
  const CASES = [
    { rule: [2, 5, 8], combo: '001010110' },
    { rule: [0, 2, 3, 4, 6, 8], combo: '110000001' },
  ];

  it.each(CASES)('$combo: a carried edge keeps the line\'s tiles, a growing edge adds some', ({ rule, combo }) => {
    const borders = new Borders(rule, combo, { depoked: true, corners: 'circles' });
    for (let l = 1; !borders.repeat(); l++) borders.state(l);
    const fates = Fates.of(borders)!;
    let carried = 0, growing = 0;
    for (const e of fates.edges()) {
      if (!e.to) continue;
      const a = tilesAt(borders, e.level)[e.type][e.low], b = tilesAt(borders, e.level + 1)[e.to.type][e.to.low];
      if (e.growing) { growing++; expect(b).toBeGreaterThan(a); } else { carried++; expect(e.hops).toBe(0); expect(b).toBe(a); }
    }
    expect(carried).toBeGreaterThan(0);
    expect(growing).toBeGreaterThan(0);
  });

  it('023468 · 110000001 and 01234568 · 400420040 have a growing cycle without hops, so infinite strands', () => {
    for (const [rule, combo] of [[[0, 2, 3, 4, 6, 8], '110000001'], [[0, 1, 2, 3, 4, 5, 6, 8], '400420040']] as const) {
      const borders = new Borders(rule, combo, { depoked: true, corners: 'circles' });
      for (let l = 1; !borders.repeat(); l++) borders.state(l);
      expect(Fates.of(borders)!.cycles()).toEqual({ growing: true, hopFree: true });
    }
  });

  it('a depends line is marked growing exactly when a non-closing path from it reaches a cycle with a growing edge', () => {
    const borders = new Borders([0, 2, 3, 4, 6, 8], '110000001', { depoked: true, corners: 'circles' });
    for (let l = 1; !borders.repeat(); l++) borders.state(l);
    const fates = Fates.of(borders)!;
    const r = borders.repeat()!;
    for (let level = r.start; level < r.start + r.length; level++) for (const T of HEX_TYPES) for (const low of linesOf(borders, level, T)) {
      const f = fates.fate(level, T, low);
      // FORMAL.md: every escape cycle of this combination has a growing edge
      if (f.kind === 'depends') expect(f.growing).toBe(true);
    }
  });
});
