import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { nodeKey } from '../../address';
import { next, type Line } from '../../follow';
import type { Placed } from '../../layout';
import { MetaEngine } from '../engine';

const CASES = (JSON.parse(readFileSync(new URL('../../../../../public/data/attractors/inventory.json', import.meta.url), 'utf8')) as { reps: { rule: string; combo: string }[] }[]).flatMap((a) => a.reps.map((r) => [r.rule, r.combo] as const));
const W = 1600, H = 1200;
/** Joints compared where both lines are on closed circuits, over every case. */
let closed = 0;
const key = (l: Line): string => `${nodeKey(l.node)}|${Math.min(l.a, l.b)}`;

/**
 * In the Depoked mode a line takes the colour of the circuit it closes on.
 * Two depoked lines that meet across a side (`next`) are on one circuit,
 * so where both are drawn as closed they are drawn in one colour, for the
 * combinations the Meta attractor page draws, with the corner circles off
 * (as there) and kept.
 */
describe('Depoked mode: a circuit has one colour', () => {
  for (const [rule, combo] of CASES) for (const [seed, corners] of [[0, true], [3, true], [0, false]] as const) {
    it(`${rule} · ${combo}, seed ${seed}${corners ? '' : ', corner circles kept'}`, { timeout: 600000 }, () => {
      const e = new MetaEngine({ rule: [...rule].map(Number), combo, unit: 60, samples: 2, depoke: true, corners, seed });
      const src = e.followSource();
      const bad: string[] = [];
      for (const L of [0, 1, 2, 3, 4]) {
        const at = new Map<string, { p: Placed; i: number }>();
        const placed = e.around(L, { level: L, x: 0, y: 0 }, W, H);
        for (const p of placed) {
          const node = e.toFirst(L + 1, p.node);
          src.lines(L, p.node.type).strands.forEach((s, i) => at.set(key({ level: L + 1, node, a: s.ends!.p, b: s.ends!.q }), { p, i }));
        }
        const colour = (d: { p: Placed; i: number }): string => { const c = e.instance(L, d.p).colours; return c[4 * d.i + 3] === 255 ? `${c[4 * d.i]},${c[4 * d.i + 1]},${c[4 * d.i + 2]}` : 'open'; };
        for (const [k, d] of at) {
          const node = e.toFirst(L + 1, d.p.node);
          const s = src.lines(L, d.p.node.type).strands[d.i];
          const n = next(src, { level: L + 1, node, a: s.ends!.p, b: s.ends!.q });
          if (!n) continue;
          const o = at.get(key(n));
          if (!o) continue;
          const a = colour(d), b = colour(o);
          if (a !== 'open' && b !== 'open') closed++;
          if (a !== b) bad.push(`level ${L}: ${k} ${a} → ${key(n)} ${b}`);
        }
      }
      expect(bad.slice(0, 10), `${bad.length} joints`).toEqual([]);
    });
  }
  it('compares joints of closed circuits', () => expect(closed).toBeGreaterThan(1000));
});
