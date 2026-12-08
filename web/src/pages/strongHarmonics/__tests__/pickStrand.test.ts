import { describe, expect, it } from 'vitest';
import { buildSystem, flatten, unrootedEngineFor, type HexType } from '../../../core';
import { INFINITE_SEED } from '../../explorer/locate';
import { analyse, setup, type Setup } from '../compute';
import { pickStrand, worldAncestors } from '../pickStrand';

const RULE = [0, 2, 3, 4, 6, 8];
const world = () => unrootedEngineFor(INFINITE_SEED, 'hex');

/** Every tile under the world's level-4 ancestor, with each edge a strand crosses. */
function tilesOfWorld(s: Setup): { path: number[]; edge: number }[] {
  const e = world();
  e.ensureLevel(4);
  const out: { path: number[]; edge: number }[] = [];
  for (const t of flatten(buildSystem('hex', 4)[e.ancestorType(4) as HexType])) {
    const path = t.id.split('.').map(Number);
    const per = s.states[0][t.type as HexType].perEdge;
    for (let edge = 0; edge < 6; edge++) if (per[edge]) out.push({ path, edge });
  }
  return out;
}

describe('worldAncestors', () => {
  it('reads the types down the slot path, and the world chain above it', () => {
    const e = world();
    const a = worldAncestors(e, [0, 0, 0, 0], 7);
    const chain = e.chain();
    for (let n = 5; n <= 7; n++) { expect(a.types[n]).toBe(chain[n - 1].parentType); expect(a.slots[n]).toBe(chain[n - 1].slot); }
    expect(a.types[4]).toBe(e.ancestorType(4));
    expect(a.types[4]).toBe(chain[3].parentType);
  });
});

describe('pickStrand', () => {
  const s = setup('110000001', RULE, 5);
  const top = s.states.length - 1;

  it('a strand that closes in a Delta is one of the circuits offered, whichever tile names it', () => {
    const lengths = new Set(s.circuits.map((c) => c.length));
    let closed = 0;
    for (const t of tilesOfWorld(s)) {
      const r = pickStrand(s, worldAncestors(world(), t.path, top), t.edge);
      if (!r.closed) continue;
      closed++;
      expect(r.pick.length).toBe(s.u.length(r.pick.level, r.pick.type!, r.pick.passes));
      if (r.pick.type === 'Delta') expect(lengths.has(r.pick.length)).toBe(true);
    }
    expect(closed).toBeGreaterThan(0);
  });

  it('a strand that does not close by the top level is open: its stretch is an arc, tested like a circuit', () => {
    const t = setup('010100000', [1, 2, 8], 5);
    expect(t.circuits.length).toBe(0);
    const open = tilesOfWorld(t).map((x) => pickStrand(t, worldAncestors(world(), x.path, 5), x.edge)).find((r) => !r.closed)!;
    expect(open).toBeDefined();
    expect(open.reach).toBe(5);
    expect(open.pick.open).toBe(true);
    expect(open.pick.length).toBeLessThanOrEqual(3000);
    expect(t.u.rawAt(open.pick.level, open.pick.type!, open.pick.passes, 0).length).toBe(open.pick.length);
    const res = analyse(t, open.pick, 0);
    expect(res.verdict.v.reduce((a, x) => a + x, 0)).toBe(open.pick.length);
    expect(res.up).toBeNull();
  });
});
