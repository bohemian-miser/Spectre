import { describe, expect, it } from 'vitest';
import { buildSystem, flatten, type HexType } from '../../../core';
import { pointOnEdge } from '../../../lib/hexBoard';
import { analyse, setup } from '../compute';
import { ancestors, pickStrand } from '../pickStrand';
import { TILING_LEVEL, chordAt, chordsOf } from '../TilingPicker';

const RULE = [0, 2, 3, 4, 6, 8];

describe('ancestors', () => {
  it('reads the types down the slot path, and a Delta in a Delta above the root', () => {
    const a = ancestors([0, 1, 0, 4], 4, 6);
    expect(a.types[4]).toBe('Delta');
    expect(a.types[5]).toBe('Delta');
    expect(a.slots.slice(1, 5)).toEqual([4, 0, 1, 0]);
    const leaf = flatten(buildSystem('hex', 4).Delta).find((t) => t.id === '0.1.0.4')!;
    expect(a.types[0]).toBe(leaf.type);
  });
});

describe('pickStrand', () => {
  const s = setup('110000001', RULE, 5);

  it('a strand that closes is the circuit of its length, and lies in the tiling', () => {
    // the strand into tile 0.0.4.0 by edge 2 is the 60-tile circuit offered as a chip
    const r = pickStrand(s, [0, 0, 4, 0], TILING_LEVEL, 2);
    expect(r.closed).toBe(true);
    expect(r.pick.length).toBe(60);
    expect(s.circuits.some((c) => c.length === 60)).toBe(true);
    // it closes in a level-5 supertile, so the level-4 tiling holds the stretch of it through the tile
    expect(r.pick.level).toBe(5);
    expect(r.patch.length).toBe(32);
    expect(r.patch.some((x) => x.path.join('.') === '0.0.4.0')).toBe(true);
  });

  it('whichever of its tiles names it, a circuit comes out the same', () => {
    const r = pickStrand(s, [0, 0, 4, 0], TILING_LEVEL, 2);
    for (const x of r.patch.slice(0, 12)) {
      const again = pickStrand(s, x.path, TILING_LEVEL, x.entry);
      expect([again.closed, again.pick.length, again.pick.level]).toEqual([true, 60, r.pick.level]);
    }
  });

  it('a strand that does not close by the top level is open: its stretch is an arc through the tile, tested like a circuit', () => {
    const r = pickStrand(s, [1, 0, 0, 0], TILING_LEVEL, 4);
    expect(r.closed).toBe(false);
    expect(r.reach).toBe(5);
    expect(r.pick.open).toBe(true);
    expect(r.pick.length).toBeLessThanOrEqual(3000);
    // the stretch's tiles are its length, and the tile picked is one of them
    expect(s.u.rawAt(r.pick.level, r.pick.type!, r.pick.passes, 0).length).toBe(r.pick.length);
    expect(r.patch.some((x) => x.path.join('.') === '1.0.0.0' && (x.entry === 4 || x.exit === 4))).toBe(true);
    const res = analyse(s, r.pick, 0);
    expect(res.verdict.v.reduce((a, x) => a + x, 0)).toBe(r.pick.length);
    expect(res.up).toBeNull();
  });

  it('the infinite line of 128 · 010100000 is open, and its tile-lines are tested', () => {
    const t = setup('010100000', [1, 2, 8], 5);
    expect(t.circuits.length).toBe(0);
    const r = pickStrand(t, [0, 0, 0, 0], TILING_LEVEL, 0);
    expect(r.closed).toBe(false);
    expect(r.pick.length).toBe(1447);
    const res = analyse(t, r.pick, 0);
    expect(res.verdict.used).toBe(14);
    expect(res.verdict.failing.length).toBe(6);
  });
});

describe('chordAt', () => {
  it('picks the chord the click is on, and asks when the click is between chords', () => {
    const s = setup('110000001', RULE, 4);
    const T: HexType = 'Delta';
    const chords = chordsOf(s.states[0][T]);
    expect(chords.length).toBeGreaterThan(1);
    chords.forEach(([a], i) => {
      // just inside the tile from the chord's end on edge a
      const p = pointOnEdge(T, RULE, a)!;
      const q = { x: p.x + (0.5 - p.x) * 0.15, y: p.y + (Math.sqrt(3) / 2 - p.y) * 0.15 };
      expect(chordAt(T, RULE, chords, q)).toBe(i);
    });
    expect(chordAt(T, RULE, chords, { x: 0.5, y: 5 })).toBeNull();
  });
});
