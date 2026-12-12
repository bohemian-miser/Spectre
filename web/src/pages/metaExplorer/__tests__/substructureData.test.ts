import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { comboOptionCounts } from '../../../core';
import { LINE_COMBO } from '../line';
import { slimRow, substructureRow, type SubstructureData } from '../substructureData';

const data = JSON.parse(readFileSync(resolve(__dirname, '../../../../public/data/repeating-substructures/substructures.json'), 'utf8')) as SubstructureData;
const meta = JSON.parse(readFileSync(resolve(__dirname, '../../../../public/data/classifications/meta.json'), 'utf8')) as { blocks: { family: string; rule: string }[] };
const block = (rule: string) => data.rules.find((r) => r.rule === rule)!;

describe('substructures.json', () => {
  it('has every combination of every hexagon rule on the Classifications page', () => {
    expect(data.rules.map((r) => r.rule)).toEqual(meta.blocks.filter((b) => b.family === 'hex').map((b) => b.rule));
    for (const r of data.rules) {
      expect(r.rows).toHaveLength(comboOptionCounts('hex', [...r.rule].map(Number)).reduce((a, b) => a * b, 1));
      expect(new Set(r.rows.map((x) => x.combo)).size).toBe(r.rows.length);
    }
  });

  it('each row covers levels 0 to top, and each recurring family is found at every level from its first', () => {
    const wrong: string[] = [];
    const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);
    for (const r of data.rules) for (const row of r.rows) {
      const bad = (why: string): void => { wrong.push(`${r.rule} ${row.combo}: ${why}`); };
      if ([row.families, row.lines, row.largest].some((xs) => xs.length !== data.top + 1)) bad('levels');
      for (const x of row.recurring) {
        if (x.count.length !== data.top - x.firstLevel + 1 || x.count.some((n) => n <= 0)) bad('count');
        if (x.sizes.length !== x.period) bad('sizes');
        if (!(x.growth >= 1)) bad('growth');
        if (!!x.tiles !== x.growth > 1 || !!x.where !== x.growth > 1) bad('tiles kept');
        if (!x.tiles || !x.where) continue;
        if (JSON.stringify(x.tiles.map((t) => t.map((b) => b.lines.length))) !== JSON.stringify(x.sizes)) bad('tiles');
        if (sum(x.where.map((ps) => ps.length)) !== 2 * sum(x.sizes[0])) bad('where');
      }
    }
    expect(wrong).toEqual([]);
  });

  it('rule 128 is what the module computes now', () => {
    for (const row of block('128').rows) expect(row).toEqual(slimRow(substructureRow([1, 2, 8], row.combo, data.top)));
  });

  it('023468 · 000000000 to level 5 finds families the file has, with the same first level, period and sizes', () => {
    const row = block('023468').rows.find((r) => r.combo === '000000000')!;
    const now = substructureRow([0, 2, 3, 4, 6, 8], '000000000', 5);
    expect(now.recurring.length).toBeGreaterThan(0);
    const inFile = new Set(row.recurring.map((x) => JSON.stringify([x.firstLevel, x.period, x.sizes, x.interleaved, x.copies])));
    for (const x of now.recurring) expect(inFile.has(JSON.stringify([x.firstLevel, x.period, x.sizes, x.interleaved, x.copies]))).toBe(true);
    expect(now.families).toEqual(row.families.slice(0, 6));
  }, 60_000);

  it('the infinite line is one family, the whole metatile, with lines that get longer', () => {
    const row = block('128').rows.find((r) => r.combo === LINE_COMBO)!;
    expect(row.families.every((n) => n === 1)).toBe(true);
    expect(row.recurring).toHaveLength(1);
    expect(row.recurring[0].period).toBe(2);
    expect(row.recurring[0].whole).toBe(true);
    expect(row.recurring[0].growth).toBeGreaterThan(1);
  });

  it('every combination has a recurring family; outside rule 128 none has lines that get longer', () => {
    const none: string[] = [], longer: string[] = [], looser: string[] = [];
    for (const r of data.rules) for (const row of r.rows) {
      const grows = row.recurring.some((x) => x.growth > 1);
      if (row.recurring.length === 0) none.push(`${r.rule} ${row.combo}`);
      if (r.rule !== '128' && grows) longer.push(`${r.rule} ${row.combo}`);
      // with no tiles compared: outside rule 128 no family has a longer longest line than a family below it with the same line counts
      if (r.rule !== '128' ? row.over.longer > 0 : grows && row.over.longer === 0) looser.push(`${r.rule} ${row.combo}`);
    }
    expect(none).toEqual([]);
    expect(longer).toEqual([]);
    expect(looser).toEqual([]);
    expect(block('128').rows.filter((row) => row.recurring.some((x) => x.growth > 1))).toHaveLength(11);
  });
});
