import { describe, expect, it } from 'vitest';
import { HEX_TYPES } from '../../../core';
import { chainLinks } from '../../../pages/climb/model';
import { Borders } from '../borders';
import { down, linesOf, parentsOf, slotsOf, ups } from '../climb';
import { Climb, lineKey } from '../graph';

const RULE = [2, 5, 8];

describe.each(['001010110', '000000000', '011010110'])('depoked 258 · %s', (combo) => {
  const borders = new Borders(RULE, combo, { depoked: true });

  it('down takes a line to its own children\'s lines, and each of those goes up to it with no hop', () => {
    for (let level = 0; level <= 3; level++) for (const P of HEX_TYPES) for (const low of linesOf(borders, level + 1, P)) {
      const pieces = down(borders, level, P, low);
      expect(pieces.length).toBeGreaterThan(0);
      for (const x of pieces) {
        expect(slotsOf(P).some((k) => k.slot === x.slot && k.type === x.type)).toBe(true);
        expect(ups(borders, level, x.type, x.p, { slot: x.slot, parent: P })).toEqual([{ closes: false, type: P, low, hops: [] }]);
      }
    }
  });

  it('a child line goes up to a line or circuit of its parent, or is handed across an edge to every type that can lie there', () => {
    let hops = 0;
    for (let level = 0; level <= 3; level++) for (const T of HEX_TYPES) for (const link of parentsOf(T)) for (const low of linesOf(borders, level, T)) {
      const u = ups(borders, level, T, low, link);
      expect(u.length).toBeGreaterThan(0);
      for (const x of u) {
        if (x.hops.length === 0) { expect(x.type).toBe(link.parent); continue; }
        hops++;
        expect(x.hops[0].from).toBe(link.parent);
        for (let i = 1; i < x.hops.length; i++) expect(x.hops[i].from).toBe(x.hops[i - 1].to);
        expect(x.type).toBe(x.hops[x.hops.length - 1][x.closes ? 'from' : 'to']);
        if (!x.closes) expect(linesOf(borders, level + 1, x.type)).toContain(x.low);
      }
    }
    expect(hops).toBeGreaterThan(0);
  });

  it('along a seeded chain each hop goes to the neighbour the tiling has, and the line reached is one the climb over every way up reaches', () => {
    for (const T of HEX_TYPES) for (const seed of [1, 2, 3]) {
      const start = { level: 0, type: T, low: linesOf(borders, 0, T)[0] };
      const one = new Climb(borders, start, { kind: 'chain', at: chainLinks(T, seed) }).climbTo(6);
      const all = new Climb(borders, start, { kind: 'all' }).climbTo(one.top);
      for (const l of one.levels.slice(1)) {
        expect(l.lines.size + l.closes.size).toBe(1);
        const at = all.levels[l.level];
        for (const k of l.lines.keys()) expect(at.lines.has(k)).toBe(true);
        for (const k of l.closes.keys()) expect(at.closes.has(k)).toBe(true);
      }
    }
  });

  it('a path over every way up names the hops it takes, and following them reaches the same line', () => {
    const T = 'Phi';
    const start = { level: 0, type: T, low: linesOf(borders, 0, T)[0] } as const;
    const all = new Climb(borders, start, { kind: 'all' }).climbTo(3);
    for (const [key] of all.levels[all.levels.length - 1].lines) {
      const p = all.path(all.top, key, 0n);
      const along = new Climb(borders, start, { kind: 'steps', at: (i) => p.steps[i] }).climbTo(all.top);
      expect([...along.levels[all.top].lines.keys()]).toEqual([key]);
      p.lines.forEach((l, i) => expect(lineKey(l)).toBe([...along.levels[i].lines.keys()][0]));
    }
  });
});
