import { describe, expect, it } from 'vitest';
import { Borders } from '../../borders';
import { currentRow } from '../measure';
import { DEEP, currentRows } from './rows';

const bordersOf = new Map<string, Borders>();
const borders = (rule: string, combo: string): Borders => {
  const key = `${rule}.${combo}`;
  if (!bordersOf.has(key)) bordersOf.set(key, new Borders([...rule].map(Number), combo));
  return bordersOf.get(key)!;
};

describe('the morph as the Meta Explorer draws it', () => {
  it('the saved rows are what the code gives', () => {
    const rows = currentRows.filter((r) => DEEP || (r.rule === '128' ? r.level <= 1 : r.level === 0));
    expect(rows.length).toBeGreaterThanOrEqual(54);
    for (const r of rows) expect(currentRow(borders(r.rule, r.combo), r.level, r.type, r.depoked)).toEqual(r);
  }, 3600000);

  // ISOTOPY.md, "What the page's morph does"
  it('raw: no two strands cross; strands cross themselves and circuits that fade', () => {
    const table = new Map<string, number[]>();
    for (const r of currentRows.filter((x) => !x.depoked)) {
      const key = `${r.rule} ${r.level}`;
      // types, types where a strand touches itself, earliest touch, most self-crossings at one t, types where a fading circuit crosses a strand, most such crossings at one t
      const row = table.get(key) ?? [0, 0, 1, 0, 0, 0];
      row[0]++;
      if (r.contact !== null && r.contact !== undefined) { row[1]++; row[2] = Math.min(row[2], r.contact); expect(r.own).toBe(true); }
      row[3] = Math.max(row[3], r.self);
      if (r.strandFading) row[4]++;
      row[5] = Math.max(row[5], r.strandFading);
      table.set(key, row);
      expect(r.strandStrand).toBe(0);
      expect(r.fadingFading).toBe(0);
      // circuits closed inside a supertile: only 258 from level 2
      expect(r.fading > 0).toBe(r.rule === '258' && r.level >= 2);
      if (r.rule === '128' && r.level === 1 && r.type === 'Psi') expect([r.strands, r.contact]).toEqual([1, 0.7673]);
    }
    expect(Object.fromEntries(table)).toEqual(RAW);
  });

  it('depoked: lines cross themselves and lines that fade', () => {
    const table = new Map<string, number[]>();
    for (const r of currentRows.filter((x) => x.depoked)) {
      const key = `${r.rule} ${r.level}`;
      // types, types with a line crossing itself, most at one t, types with a line crossing a fading one, most at one t
      const row = table.get(key) ?? [0, 0, 0, 0, 0];
      row[0]++;
      if (r.self) row[1]++;
      row[2] = Math.max(row[2], r.self);
      if (r.strandFading) row[3]++;
      row[4] = Math.max(row[4], r.strandFading);
      table.set(key, row);
      expect(r.strandStrand).toBe(0);
      expect(r.fadingFading).toBe(0);
    }
    expect(Object.fromEntries(table)).toEqual(DEPOKED);
  });
});

const RAW: Record<string, number[]> = {
  '128 0': [9, 0, 1, 0, 0, 0],
  '128 1': [9, 8, 0.6588, 6, 0, 0],
  '128 2': [9, 9, 0.4897, 4, 0, 0],
  '258 0': [9, 0, 1, 0, 0, 0],
  '258 1': [9, 0, 1, 0, 0, 0],
  '258 2': [9, 9, 0.5666, 12, 9, 12],
  '258 3': [9, 9, 0.22, 58, 9, 56],
};
const DEPOKED: Record<string, number[]> = {
  '128 0': [9, 2, 4, 0, 0],
  '128 1': [9, 2, 2, 0, 0],
  '128 2': [9, 2, 4, 0, 0],
  '258 0': [9, 4, 4, 0, 0],
  '258 1': [9, 2, 4, 3, 1],
  '258 2': [9, 2, 2, 0, 0],
  '258 3': [9, 2, 4, 3, 1],
};
