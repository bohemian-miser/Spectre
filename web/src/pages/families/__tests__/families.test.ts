import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { unpackWord } from '../../breakdowns/data';
import { ringForm } from '../../breakdowns/template';
import type { PageCombo } from '../../foundations/pageData';
import { OVERVIEW, readAddress, writeAddress, type Address } from '../address';
import { familiesIn, filterRows, NO_FILTERS, sortRows, type CountsFile } from '../catalogue';
import { combosPerKind, groupKinds, kindsIn, turnLetters, unitOf, type KindsData } from '../kinds';
import { comboStatus, familyStatus, readStatus, statusText } from '../status';

const data = resolve(__dirname, '../../../../public/data');
const json = <T,>(p: string): T => JSON.parse(readFileSync(resolve(data, p), 'utf8')) as T;
const counts = json<CountsFile>('foundations/hex-023468/families.json');
const status = readStatus(json('families/hex-023468-status.json'));
const kinds = json<KindsData>('families/hex-023468-kinds.json');
const combo = (c: string): PageCombo => json<PageCombo>(`foundations/hex-023468/${c}.json`);

describe('the family count against each combination’s Foundations file', () => {
  it('has every combination once, and the same families, chains and nuggets', () => {
    expect(counts.rows.length).toBe(320);
    expect(new Set(counts.rows.map((r) => r.combo)).size).toBe(320);
    for (const r of counts.rows) {
      const fams = familiesIn(combo(r.combo));
      expect([fams.length, fams.filter((f) => !f.nugget).length, fams.filter((f) => f.nugget).length], r.combo).toEqual([r.families, r.chains, r.nuggets]);
    }
  });

  it('gives the families shares that add up to the share known by the level built', () => {
    for (const r of counts.rows) {
      const p = combo(r.combo);
      const total = familiesIn(p).reduce((a, f) => a + f.share, 0) + p.unseen.reduce((a, b) => a + b, 0);
      // each share is rounded to 1e-7
      expect(Math.abs(total - r.knownByBuilt), r.combo).toBeLessThan(1e-6);
    }
  });

  it('lists a chain’s harmonics level by level, and a nugget none', () => {
    const fams = familiesIn(combo('140000001'));
    const the57 = fams.find((f) => f.tiles === 57)!;
    expect(the57.nugget).toBe(false);
    expect(the57.members.slice(0, 2).map((m) => [m.level, m.tiles, m.predicted])).toEqual([
      [7, 3090, false],
      [9, 153327, false],
    ]);
    for (const f of fams) if (f.nugget) expect(f.members).toEqual([]);
  });
});

describe('kinds', () => {
  it('has a kind for every family of every combination, under its Foundations id', () => {
    expect(Object.keys(kinds.combos).length).toBe(320);
    for (const r of counts.rows) expect(kinds.combos[r.combo].map(([id]) => id), r.combo).toEqual(combo(r.combo).found.map((f) => f[0]));
    for (const list of Object.values(kinds.combos)) for (const [, k] of list) expect(kinds.kinds[k]).toBeDefined();
  });

  it('keeps each ring with as many tiles as the family’s circuit, in its ring form', () => {
    for (const r of counts.rows) {
      const p = combo(r.combo);
      const of = kindsIn(kinds, r.combo);
      for (const f of p.found) {
        const k = kinds.kinds[of.get(f[0])!];
        expect(k.n).toBe(f[2]);
        const unit = unitOf(k);
        if (unit !== null) expect(ringForm(unit.repeat(k.k))).toBe(unit.repeat(k.k));
        else expect(k.n).toBeGreaterThan(kinds.wordCap);
        expect(k.t === undefined).toBe(k.n > kinds.cap);
      }
    }
  });

  it('agrees with the Breakdowns index on the 57 of 140000001', () => {
    const index = json<{ circuits: { c: string; n: number; k: number; w?: string }[] }>('breakdowns/hex-023468.json');
    const row = index.circuits.find((c) => c.c === '140000001' && c.n === 57)!;
    const id = combo('140000001').found.find((f) => f[2] === 57)![0];
    const k = kinds.kinds[kindsIn(kinds, '140000001').get(id)!];
    expect(unitOf(k)!.repeat(k.k)).toBe(unpackWord(row.w!, 57 / row.k).repeat(row.k));
  });

  it('groups every family once, by ring and by template', () => {
    const families = counts.rows.reduce((a, r) => a + r.families, 0);
    for (const by of ['shape', 'template'] as const) {
      const groups = groupKinds(kinds, by);
      expect(groups.reduce((a, g) => a + g.families.length, 0)).toBe(families);
      for (let i = 1; i < groups.length; i++) expect(groups[i - 1].combos.length).toBeGreaterThanOrEqual(groups[i].combos.length);
    }
    const perKind = combosPerKind(kinds);
    for (const g of groupKinds(kinds, 'shape')) expect(perKind.get(Number(g.key))).toBe(g.combos.length);
  });

  it('reads turns from the edges a tile is entered and left by', () => {
    // entered by edge 0: left by 3 straight on, by 1 and 5 a third of a turn, by 2 and 4 a sixth
    const code = (entry: number, exit: number): number => 64 + entry * 8 + exit;
    expect(turnLetters([code(0, 3), code(0, 1), code(0, 5), code(0, 2), code(0, 4), code(4, 1)])).toBe('SRLrlS');
    expect(() => turnLetters([code(2, 2)])).toThrow();
  });
});

describe('status', () => {
  it('computes every combination to level 10 at least, and claims nothing proved', () => {
    for (const r of counts.rows) {
      const s = comboStatus(status, r.combo);
      expect(s.state).toBe('computed');
      expect(s.level).toBeGreaterThanOrEqual(r.built);
    }
    expect(statusText(comboStatus(status, '110000001'))).toBe('computed to level 15');
    expect(statusText(familyStatus(status, '140000001', 0))).toBe('computed to level 10');
  });

  it('carries a count of the words the sweep missed, where one has been made', () => {
    const s = readStatus({ ...status, combos: { ...status.combos, '000000001': { ...status.default, missedWords: 1 } } });
    expect(comboStatus(s, '000000001').missedWords).toBe(1);
    // the sweep tells words apart up to 1,000 tiles, so every combination's count is made
    expect(comboStatus(s, '000000000').missedWords).toBe(0);
    expect(comboStatus(readStatus({ ...status, default: { state: 'computed', level: 10 } }), '000000000').missedWords).toBeUndefined();
  });

  it('takes a family’s own entry over its combination’s, and refuses a state it does not know', () => {
    const s = readStatus({ ...status, families: { '140000001/2': { state: 'proved', source: 'x' } } });
    expect(statusText(familyStatus(s, '140000001', 2))).toBe('proved');
    expect(statusText(familyStatus(s, '140000001', 3))).toBe('computed to level 10');
    expect(() => readStatus({ ...status, combos: { '140000001': { state: 'likely' } } })).toThrow(/140000001/);
    expect(() => readStatus({ ...status, combos: { '140000001': { state: 'computed', level: 10, missedWords: -1 } } })).toThrow(/140000001/);
  });
});

describe('the overview and the address', () => {
  it('filters by digits, status and flags, and sorts by the share known', () => {
    expect(filterRows(counts.rows, { ...NO_FILTERS, search: '14' }, status).every((r) => r.combo.startsWith('14'))).toBe(true);
    expect(filterRows(counts.rows, { ...NO_FILTERS, weak: true }, status).length).toBe(counts.rows.filter((r) => r.weak.length).length);
    expect(filterRows(counts.rows, { ...NO_FILTERS, state: 'proved' }, status)).toEqual([]);
    const byKnown = sortRows(counts.rows, { key: 'known', desc: false }, status);
    expect(byKnown[0].knownByBuilt).toBe(Math.min(...counts.rows.map((r) => r.knownByBuilt)));
    const byStatus = sortRows(counts.rows, { key: 'status', desc: false }, status);
    expect(['110000001', '111000001']).toContain(byStatus[0].combo);
  });

  it('writes and reads back every view', () => {
    const views: Address[] = [
      OVERVIEW,
      { view: 'combos', sort: 'known', desc: true, filters: { search: '14', state: 'computed', weak: true } },
      { view: 'combo', combo: '140000001', family: 2 },
      { view: 'combo', combo: '000000000', family: null },
      { view: 'kinds', by: 'template', kind: 'main = A*3\nA = ·' },
      { view: 'kinds', by: 'shape', kind: null },
    ];
    for (const a of views) expect(readAddress(writeAddress(a))).toEqual(a);
    expect(readAddress('?combo=nonsense')).toEqual(OVERVIEW);
  });
});
