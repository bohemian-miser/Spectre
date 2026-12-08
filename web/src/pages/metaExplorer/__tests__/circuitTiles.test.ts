import { describe, expect, it } from 'vitest';
import { chainNode } from '../address';
import { posAt, type Line, type Pos } from '../follow';
import { MetaEngine, type CircuitStat } from '../view/engine';
import { cycleFrom } from '../view/circuitName';
import { NeighbourDependent, depokedTiles } from '../../../lib/hierarchy/tileCount';

/**
 * A tapped depoked circuit's tiles, counted in the page's own tiling
 * (`circuitTilesInTiling`), are the tiles of the circuit itself: walked
 * tile by tile on the full metatiles of the same tiling, from a tile of it
 * (`tileOn`), it has as many lines as the count says. That holds where the
 * library's counts depend on what could lie across (01234568 · 400420040
 * from level 1), as well as where they do not.
 */
const climb = (e: MetaEngine, at: Pos): CircuitStat => {
  for (;;) {
    const r = e.climbCircuit(at, 64);
    if (r.stat) return r.stat;
    at = r.at;
  }
};

describe('a depoked circuit\'s tiles, counted in the tiling', () => {
  for (const [rule, combo, levels] of [['01234568', '400420040', [1, 2]], ['258', '001010110', [1, 2, 3]]] as const) {
    it(`${rule} · ${combo}`, { timeout: 600000 }, () => {
      const digits = [...rule].map(Number);
      const depoked = new MetaEngine({ rule: digits, combo, unit: 120, samples: 3, depoke: true });
      const raw = new MetaEngine({ rule: digits, combo, unit: 120, samples: 3 });
      const src = depoked.followSource(), rawSrc = raw.followSource();
      let checked = 0;
      for (const level of levels) {
        const parent = chainNode(depoked.firstChain, level + 1);
        const lines = src.lines(level, parent.type);
        const picks = [...lines.strands.map((_, i) => [false, i] as const), ...lines.loops.map((_, i) => [true, i] as const)];
        for (const [loop, i] of picks) {
          const at = posAt(src, level, parent, loop, i, 0.5);
          const stat = climb(depoked, at);
          if (stat.kind !== 'closed') continue;
          const tiles = BigInt(stat.tiles);
          expect(tiles).toBeGreaterThan(0n);
          // tile by tile, on the full metatiles
          if (tiles > 50_000n) continue;
          const tile: Line = depoked.tileOn(at);
          const walked = cycleFrom(rawSrc, tile, Number(tiles) + 1);
          expect(walked, `${rule} · ${combo}: a level-${level + 1} line closing at L${stat.closesAt}`).not.toBeNull();
          expect(walked!.length).toBe(Number(tiles));
          checked++;
        }
      }
      expect(checked).toBeGreaterThan(0);
      if (rule === '01234568') expect(() => depokedTiles(digits, combo, 1)).toThrow(NeighbourDependent);
    });
  }
});
