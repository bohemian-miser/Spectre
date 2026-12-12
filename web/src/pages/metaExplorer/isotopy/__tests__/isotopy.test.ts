import { describe, expect, it } from 'vitest';
import { HEX_TYPES, type HexType } from '../../../../core';
import { Borders } from '../../borders';
import { LINE_COMBO, LINE_RULE } from '../../line';
import { firstContact, type Moving } from '../certificate';
import { hitsAmong, mixed, type Polyline } from '../crossings';
import { FIRST_PART, buildIsotopy, knotAt, loopsAt, strandsAt } from '../isotopy';
import { SAMPLES, isotopyRow } from '../measure';
import { ownCluster } from '../own';
import { DEEP, isotopyRows } from './rows';

const bordersOf = new Map<string, Borders>();
const borders = (rule: string, combo: string): Borders => {
  const key = `${rule}.${combo}`;
  if (!bordersOf.has(key)) bordersOf.set(key, new Borders([...rule].map(Number), combo));
  return bordersOf.get(key)!;
};

describe('lines moved with none ever meeting', () => {
  it('every piece of the motion passes the test for all t, outline included: both combinations, levels 0 and 1', () => {
    let built = 0;
    // without ISOTOPY_DEEP: 128 at level 0, and three or two types of the rest
    const some = (level: number, few: readonly HexType[]): readonly HexType[] => (DEEP || level === 0 ? HEX_TYPES : few);
    for (const [rule, combo, few] of [[LINE_RULE, LINE_COMBO, ['Delta', 'Theta', 'Psi']], [[2, 5, 8], '001010110', ['Gamma', 'Psi']]] as const) for (const level of [0, 1]) for (const type of rule === LINE_RULE ? some(level, few) : (DEEP ? HEX_TYPES : few)) {
      const c = ownCluster(new Borders(rule, combo), level, type, SAMPLES);
      const iso = buildIsotopy(c);
      const side = (xy: Float64Array): Float64Array[] => c.sides.map((s) => Float64Array.from(s.flatMap((v) => [xy[2 * v], xy[2 * v + 1]])));
      const from = side(c.from), to = side(c.to);
      for (let k = 0; k + 1 < iso.strands[0].length; k++) {
        const lines: Moving[] = iso.strands.map((f) => ({ from: f[k], to: f[k + 1] }));
        if (k === 0) iso.loops.forEach((l) => lines.push({ from: l.from, to: l.mesh }));
        to.forEach((xy, J) => lines.push({ from: k === 0 ? from[J] : xy, to: xy }));
        expect(firstContact(lines), `${rule.join('')} level ${level} ${type} piece ${k}`).toBeNull();
      }
      // the ends: the children's lines as the page has them, and the metatile's lines as the page has them
      c.strands.forEach((s, i) => {
        const f = iso.strands[i], n = f[0].length / 2;
        const last = f[f.length - 1];
        expect([f[0][0], f[0][1], f[0][2 * n - 2], f[0][2 * n - 1]]).toEqual([s.from[0], s.from[1], s.from[s.from.length - 2], s.from[s.from.length - 1]]);
        expect([last[0], last[1], last[2 * n - 2], last[2 * n - 1]]).toEqual([s.to[0], s.to[1], s.to[s.to.length - 2], s.to[s.to.length - 1]]);
        // every point the page draws is a point of the motion's line, at both ends
        let at = 0;
        for (let p = 0; p < s.from.length / 2; p++) {
          while (at < n && Math.hypot(f[0][2 * at] - s.from[2 * p], f[0][2 * at + 1] - s.from[2 * p + 1]) > 1e-12) at++;
          expect(at).toBeLessThan(n);
          expect(Math.hypot(last[2 * at] - s.to[2 * p], last[2 * at + 1] - s.to[2 * p + 1])).toBeLessThan(1e-9);
        }
      });
      built++;
    }
    expect(built).toBe(DEEP ? 36 : 16);
  }, 3600000);

  // ISOTOPY.md, "Cost": generous bounds; the times measured are in the text
  it('building takes under a minute of processor time with a triangulation and under ten seconds without', () => {
    const cpu = (rule: readonly number[], combo: string, level: number, type: 'Psi' | 'Delta'): { ms: number; pieces: number; vertices: number } => {
      const c = ownCluster(new Borders(rule, combo), level, type, SAMPLES);
      const before = process.cpuUsage();
      const iso = buildIsotopy(c);
      const used = process.cpuUsage(before);
      return { ms: (used.user + used.system) / 1000, pieces: iso.stats.pieces, vertices: iso.stats.vertices };
    };
    const more = cpu(LINE_RULE, LINE_COMBO, 1, 'Psi'), two = cpu([2, 5, 8], '001010110', 1, 'Delta');
    expect([more.pieces, more.vertices]).toEqual([4, 4799]);
    expect(more.ms).toBeLessThan(60000);
    expect([two.pieces, two.vertices]).toEqual([2, 0]);
    expect(two.ms).toBeLessThan(10000);
  }, 3600000);

  it('the time of a knot: the first piece takes the first share, the rest follow `at`', () => {
    const iso = buildIsotopy(ownCluster(new Borders(LINE_RULE, LINE_COMBO), 1, 'Psi', SAMPLES));
    expect(iso.stats.pieces).toBe(iso.at.length - 1);
    expect(knotAt(iso, 0)).toEqual({ k: 0, u: 0 });
    expect(knotAt(iso, FIRST_PART / 2)).toEqual({ k: 0, u: 0.5 });
    expect(knotAt(iso, FIRST_PART)).toEqual({ k: 1, u: 0 });
    expect(knotAt(iso, 1)).toEqual({ k: iso.at.length - 2, u: 1 });
    expect(strandsAt(iso, 1)[0]).toEqual(iso.strands[0][iso.at.length - 1]);
    expect(strandsAt(iso, FIRST_PART)[0]).toEqual(iso.strands[0][1]);
    expect(loopsAt(iso, FIRST_PART).opacity).toBe(0);
    expect(loopsAt(iso, 0).opacity).toBe(1);
    // sampled as well: nothing crosses
    for (let s = 0; s <= 400; s++) {
      const lines: Polyline[] = strandsAt(iso, s / 400).map((xy, id) => ({ xy, id }));
      expect(hitsAmong(lines).length + hitsAmong(lines, true).length).toBe(0);
    }
    // the page's own morph of the same supertile does cross
    const c = ownCluster(new Borders(LINE_RULE, LINE_COMBO), 1, 'Psi', SAMPLES);
    let worst = 0;
    for (let s = 0; s <= 400; s++) worst = Math.max(worst, hitsAmong(c.strands.map((l, id) => ({ xy: mixed(l.from, l.to, s / 400), id })), true).length);
    expect(worst).toBeGreaterThan(0);
  }, 3600000);

  it('the saved rows are what the code gives', () => {
    const rows = isotopyRows.filter((r) => DEEP || (r.rule === '128' ? r.level === 0 || r.type === 'Psi' : r.level === 0 && r.type === 'Gamma'));
    expect(rows.length).toBeGreaterThanOrEqual(12);
    for (const r of rows) expect(isotopyRow(borders(r.rule, r.combo), r.level, r.type)).toEqual(r);
  }, 36000000);

  // ISOTOPY.md, "How many straight pieces" and "Cost"
  it('no crossing at any sampled t in any saved row; pieces and sizes per level', () => {
    const table = new Map<string, number[]>();
    for (const r of isotopyRows) {
      expect(r.crossings).toBe(0);
      const key = `${r.rule} ${r.level}`;
      // types, types where two pieces do, fewest pieces, most pieces, most points, most vertices, most triangles
      const row = table.get(key) ?? [0, 0, 99, 0, 0, 0, 0];
      row[0]++;
      if (r.straight === null) { row[1]++; expect(r.pieces).toBe(2); expect(r.vertices).toBe(0); }
      row[2] = Math.min(row[2], r.pieces); row[3] = Math.max(row[3], r.pieces);
      row[4] = Math.max(row[4], r.points); row[5] = Math.max(row[5], r.vertices); row[6] = Math.max(row[6], r.triangles);
      table.set(key, row);
    }
    expect(Object.fromEntries(table)).toEqual(SIZES);
  });

  it('turning: the most any strand unwinds', () => {
    let most = 0, where = '';
    for (const r of isotopyRows) if (r.turnsFrom - r.turnsTo > most) { most = r.turnsFrom - r.turnsTo; where = `${r.rule} ${r.level} ${r.type}`; }
    expect([where, Math.round(most * 1000) / 1000]).toEqual(TURNING);
  });
});

const SIZES: Record<string, number[]> = {
  '128 0': [9, 9, 2, 2, 117, 0, 0],
  '128 1': [9, 2, 2, 4, 228, 7513, 15012],
  '128 2': [9, 2, 2, 4, 221, 6516, 13016],
  '258 0': [9, 9, 2, 2, 126, 0, 0],
  '258 1': [9, 9, 2, 2, 639, 0, 0],
};
const TURNING: [string, number] = ['128 1 Theta', 0.974];
