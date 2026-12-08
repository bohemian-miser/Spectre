import { describe, expect, it } from 'vitest';
import { HEX_TYPES } from '../../../core';
import { chainLinks } from '../../../pages/climb/model';
import { Borders } from '../borders';
import { down, linesOf, parentsOf, slotsOf, ups } from '../climb';
import { Climb, lineKey } from '../graph';

/** Rule 258, whose depoked metatiles repeat, and two whose depoked metatiles keep growing (DEPOKE.md). */
const WORLDS: { rule: number[]; combo: string; corners?: 'circles' }[] = [
  { rule: [2, 5, 8], combo: '001010110' },
  { rule: [2, 5, 8], combo: '000000000' },
  { rule: [2, 5, 8], combo: '011010110' },
  { rule: [0, 2, 3, 4, 6, 8], combo: '110000001' },
  { rule: [0, 1, 2, 3, 4, 5, 6, 8], combo: '400420040' },
  // the same with corner circles removed (CORNERS.md), where every type keeps a line at the tiles
  { rule: [2, 5, 8], combo: '001010110', corners: 'circles' },
  { rule: [0, 2, 3, 4, 6, 8], combo: '110000001', corners: 'circles' },
  { rule: [0, 1, 2, 3, 4, 5, 6, 8], combo: '400420040', corners: 'circles' },
];

describe.each(WORLDS)('depoked $rule · $combo $corners', ({ rule, combo, corners }) => {
  const borders = new Borders(rule, combo, { depoked: true, corners });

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
        // a line goes on in the last neighbour; a circuit closes there by joins, or against its turn on the near side
        const last = x.hops[x.hops.length - 1];
        if (x.closes) expect([last.from, last.to]).toContain(x.type);
        else expect(x.type).toBe(last.to);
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

describe('corner circles in the climb', () => {
  it('a child line that becomes an arc of a removed circle closes in its parent with no hop, once for each arc the corner steps take off', () => {
    for (const { rule, combo } of [{ rule: [0, 2, 3, 4, 6, 8], combo: '110000001' }, { rule: [0, 1, 2, 3, 4, 5, 6, 8], combo: '400420040' }]) {
      const borders = new Borders(rule, combo, { depoked: true, corners: 'circles' });
      let arcs = 0, closings = 0;
      for (let level = 0; level <= 5; level++) {
        for (const s of borders.build(level + 1)) for (const T of HEX_TYPES) arcs += (s.types[T].corners ?? []).filter((r) => r.kind === 'arc').length;
        const settle = borders.settle(level);
        for (const P of HEX_TYPES) {
          // each composed line once, from its lower end: where it lands
          const c = borders.composition(level, P);
          for (const r of c.routes) {
            const [to] = settle.land(P, r.from);
            if (to.closes && to.hops.length === 0 && to.circuit >= borders.circuits(level)[P]) closings++;
          }
        }
      }
      expect(arcs).toBeGreaterThan(0);
      // closings with no hop are circuits of joins too, so at least one per arc
      expect(closings).toBeGreaterThanOrEqual(arcs);
    }
  });
});
