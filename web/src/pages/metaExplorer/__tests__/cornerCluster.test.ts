import { describe, expect, it } from 'vitest';
import { HEX_TYPES } from '../../../core';
import { Depoked } from '../../../lib/hierarchy/depokedLevels';
import { isCornerStep } from '../../../lib/hierarchy/corners';
import { depokedCircuits, NeighbourDependent } from '../../../lib/hierarchy/tileCount';
import { chainNode } from '../address';
import { depokeCluster } from '../depokeCluster';
import { posAt, type Line, type Pos } from '../follow';
import { MetaEngine, type CircuitStat } from '../view/engine';
import { cycleFrom } from '../view/circuitName';
import { localCluster } from '../view/local';

/**
 * Corner arcs in the Depoked mode (corner circles removed): the arc a
 * corner step takes off is a point at its corner's vertex at t = 1, and a
 * tapped line that closes on such an arc has the circle's tiles.
 */
const CIRCLES = { corners: 'circles' } as const;
const CASES = [['023468', '110000001'], ['01234568', '400420040']] as const;

describe('corner arcs of a cluster', () => {
  for (const [rule, combo] of CASES) it(`${rule} · ${combo}, levels 0 to 5`, { timeout: 300000 }, () => {
    const digits = [...rule].map(Number), d = new Depoked(digits, combo, null, Infinity, -1, CIRCLES);
    let found = 0;
    for (let L = 0; L <= 5; L++) for (const T of HEX_TYPES) {
      const source = d.source(L);
      const c = localCluster(source, L, T, 4, false, d.spacing(L, T));
      const above = d.above(L, T);
      const out = depokeCluster(c, above, false, source.composition(L, T));
      const taken = above.corner.reduce((n, x) => n + x, 0);
      // arcs are in the cluster exactly where a corner step took crossings off
      expect(out.arcs.size > 0).toBe(taken > 0);
      expect(out.arcs.size * 2).toBeLessThanOrEqual(taken);
      for (const l of out.loops) {
        if (!l.pick.loop || !out.arcs.has(l.pick.index)) continue;
        // all its points are one point at t = 1: a vertex of the supertile
        const x = l.to[0], y = l.to[1];
        for (let i = 0; i < l.to.length; i += 2) expect(Math.hypot(l.to[i] - x, l.to[i + 1] - y)).toBe(0);
        expect(Array.from({ length: 6 }, (_, j) => Math.hypot(out.corners[2 * j] - x, out.corners[2 * j + 1] - y)).some((e) => e < 1e-12)).toBe(true);
        found++;
      }
      // the arcs are given up to no supertile across
      for (const index of out.arcs.keys()) expect(out.turns.has(index)).toBe(false);
    }
    expect(found).toBeGreaterThan(0);
    // a level built with a corner step has arcs in its cluster
    expect(d.stack.build(1).concat(d.stack.build(2)).some(isCornerStep)).toBe(true);
  });
});

const climb = (e: MetaEngine, at: Pos): CircuitStat => {
  for (;;) {
    const r = e.climbCircuit(at, 64);
    if (r.stat) return r.stat;
    at = r.at;
  }
};

describe('a line closing on a corner arc: the circle\'s tiles', () => {
  for (const [rule, combo] of CASES) it(`${rule} · ${combo}`, { timeout: 600000 }, () => {
    const digits = [...rule].map(Number), d = new Depoked(digits, combo, null, Infinity, -1, CIRCLES);
    let checked = 0, walked = 0;
    for (const seed of [0, 1, 2, 3, 5, 8, 11]) {
      const e = new MetaEngine({ rule: digits, combo, unit: 120, samples: 3, depoke: true, corners: true, seed });
      const raw = new MetaEngine({ rule: digits, combo, unit: 120, samples: 3, seed });
      const src = e.followSource();
      for (let level = 0; level <= 4; level++) {
        const parent = chainNode(e.firstChain, level + 1), source = d.source(level);
        const c = localCluster(source, level, parent.type, 3, false, d.spacing(level, parent.type));
        const arcs = depokeCluster(c, d.above(level, parent.type), false, source.composition(level, parent.type)).arcs;
        for (const index of arcs.keys()) {
          const at = posAt(src, level, parent, true, index, 0.5);
          const stat = climb(e, at);
          expect(stat.kind).toBe('closed');
          if (stat.kind !== 'closed') continue;
          const tiles = BigInt(stat.tiles);
          // the library's circles closing at that level, where its counts do not depend on the neighbours
          try {
            const circles = depokedCircuits(digits, combo, stat.closesAt, CIRCLES).filter((x) => x.kind === 'corners').map((x) => x.tiles);
            expect(circles).toContain(tiles);
            checked++;
          } catch (err) { if (!(err instanceof NeighbourDependent)) throw err; }
          // and the circuit walked tile by tile on the full metatiles has that many lines
          if (tiles <= 50_000n) {
            const tile: Line = e.tileOn(at);
            expect(cycleFrom(raw.followSource(), tile, Number(tiles) + 1)?.length).toBe(Number(tiles));
            walked++;
          }
        }
      }
    }
    expect(checked + walked).toBeGreaterThan(0);
    if (rule === '023468') expect(checked).toBeGreaterThan(0);
  });
});
