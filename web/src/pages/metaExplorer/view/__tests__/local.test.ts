import { describe, expect, it } from 'vitest';
import { seededChain } from '../../address';
import { Borders } from '../../borders';
import type { MorphCluster } from '../../cluster';
import { LINE_COMBO, LINE_RULE } from '../../line';
import { SCALE } from '../../shape';
import { MetaTiling } from '../../tiling';
import { fromXf, localCluster, toXf, xfX, xfY, type Xf } from '../local';

/** Largest distance between a placed cluster's points and the shared one's under the two maps. */
function worst(placed: MorphCluster, local: MorphCluster, f: Xf, t: Xf): number {
  let w = 0;
  const cmp = (a: Float64Array, b: Float64Array, m: Xf): void => {
    expect(a.length).toBe(b.length);
    for (let i = 0; i < a.length; i += 2) w = Math.max(w, Math.hypot(a[i] - xfX(m, b[i], b[i + 1]), a[i + 1] - xfY(m, b[i], b[i + 1])));
  };
  cmp(placed.from, local.from, f);
  cmp(placed.to, local.to, t);
  expect(placed.strands.length).toBe(local.strands.length);
  expect(placed.loops.length).toBe(local.loops.length);
  placed.strands.forEach((s, i) => {
    expect(s.ends).toEqual(local.strands[i].ends);
    cmp(s.from, local.strands[i].from, f);
    cmp(s.to, local.strands[i].to, t);
  });
  placed.loops.forEach((s, i) => { cmp(s.from, local.loops[i].from, f); cmp(s.to, local.loops[i].to, t); });
  expect([...placed.inner]).toEqual([...local.inner]);
  expect(placed.sides).toEqual(local.sides);
  return w;
}

describe.each([
  ['023468 · 110000001', [0, 2, 3, 4, 6, 8], '110000001', 3],
  ['023468 · 020000000', [0, 2, 3, 4, 6, 8], '020000000', 3],
  ['the line', LINE_RULE, LINE_COMBO, 5],
] as const)('one cluster per type and level: %s', (_n, rule, combo, top) => {
  it('every placed supertile is the shared cluster under its two maps, to 1e-9', () => {
    const borders = new Borders(rule, combo);
    const tiling = new MetaTiling(seededChain('Delta', 7), borders, 6);
    let all = 0, count = 0;
    const types = new Set<string>();
    for (let L = 0; L <= top; L++) {
      const m = tiling.morph(L);
      const shared = new Map<string, MorphCluster>();
      for (const p of m.layout.within(1.5, -2, 5)) {
        let local = shared.get(p.node.type);
        if (!local) shared.set(p.node.type, (local = localCluster(borders, L, p.node.type, 6)));
        all = Math.max(all, worst(m.cluster(p), local, fromXf(p), toXf(m.sim, p)));
        count++;
        types.add(p.node.type);
      }
      tiling.keep(L, L + 1);
    }
    expect(count).toBeGreaterThan(100);
    expect(types.size).toBeGreaterThanOrEqual(8);
    console.log(`${count} placed supertiles, ${types.size} types, worst ${all.toExponential(2)}`);
    expect(all).toBeLessThan(1e-9 * SCALE);
  }, 120_000);
});
