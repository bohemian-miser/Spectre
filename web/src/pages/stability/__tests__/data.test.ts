import { describe, expect, it } from 'vitest';
import { linksFor, readRows, shownRows, type StabilityIndex } from '../data';

const INDEX: StabilityIndex = {
  columns: ['rule', 'combo', 'outcome', 'L0', 'p', 'crossings', 'cornerLoops', 'loopsAbove0', 'keptCircles', 'facingTurns', 'catalogue', 'verify', 'always', 'never', 'depends', 'dependsGrowing', 'infinite', 'commute', 'guardsTo', 'checks', 'levels'],
  rules: [],
  rows: [
    ['15', '000000000', 'stable', 0, 1, 0, 0, 0, 0, 0, 11, 'pass', 0, 0, 0, 0, 'no', 3, 1, '', 2],
    ['258', '001010110', 'stable', 1, 2, 60, 2, 2, 1, 0, 40, 'pass', 10, 1, 3, 3, 'yes', 6, 3, '', 4],
    ['023468', '110000001', 'undecided', null, null, 9000, 0, 0, 0, 0, null, null, null, null, null, null, null, 7, 30, '', 31],
    ['023468', '140000001', 'stable', 3, 2, 52, 1, 1, 0, 2, 90, 'neighbour', 5, 0, 20, 18, 'open', 7, 5, 'other order differs at 2', 6],
  ],
};

describe('stability rows', () => {
  it('reads rows by column name, whatever the column order', () => {
    const rows = readRows(INDEX);
    expect(rows[1]).toMatchObject({ rule: '258', combo: '001010110', outcome: 'stable', L0: 1, p: 2, crossings: 60, cornerLoops: 2, loopsAbove0: 2, keptCircles: 1, facingTurns: 0, catalogue: 40, verify: 'pass', always: 10, never: 1, depends: 3, dependsGrowing: 3, infinite: 'yes', commute: 6, guardsTo: 3, checks: '', levels: 4 });
    const swapped = { ...INDEX, columns: [...INDEX.columns].reverse(), rows: INDEX.rows.map((r) => [...r].reverse()) };
    expect(readRows(swapped)).toEqual(rows);
  });

  it('filters by rule, outcome, corner-loops and combination, and sorts with empty values last', () => {
    const rows = readRows(INDEX);
    const pick = (f: Parameters<typeof shownRows>[1]) => shownRows(rows, f).map((r) => r.combo);
    const all = { rule: 'all', outcome: 'all', loops: false, flagged: false, text: '', sort: 'L0', desc: false } as const;
    expect(pick(all)).toEqual(['000000000', '001010110', '140000001', '110000001']);
    expect(pick({ ...all, desc: true })).toEqual(['140000001', '001010110', '000000000', '110000001']);
    expect(pick({ ...all, rule: '023468' })).toEqual(['140000001', '110000001']);
    expect(pick({ ...all, outcome: 'undecided' })).toEqual(['110000001']);
    expect(pick({ ...all, loops: true })).toEqual(['001010110', '140000001']);
    expect(pick({ ...all, flagged: true })).toEqual(['140000001']);
    expect(pick({ ...all, text: '0010' })).toEqual(['001010110']);
    expect(pick({ ...all, sort: 'combo' })).toEqual(['000000000', '001010110', '110000001', '140000001']);
  });

  it('links each row to Depoke, Climb and Build-up with corner circles removed', () => {
    expect(linksFor('/s/', '258', '001010110')).toEqual({
      depoke: '/s/depoke.html?rule=258&combo=001010110&corners=1',
      climb: '/s/climb.html?rule=258&combo=001010110&depoke=1&corners=1',
      buildup: '/s/buildup.html?rule=258&combo=001010110&depoke=1&corners=1',
    });
  });
});
