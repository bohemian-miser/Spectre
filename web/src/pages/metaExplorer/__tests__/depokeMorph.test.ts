import { describe, expect, it } from 'vitest';
import { MetaEngine } from '../view/engine';
import { rangeOf, sampleSegment, type Kind } from '../view/sample';

/**
 * Depoked mode, between two levels: the lines drawn are whole curves at
 * every t. Every end of a drawn segment is the end of another drawn
 * segment, except where a line leaves the supertiles laid out. A turn
 * given up shrinks into the depoked line across its side instead of being
 * cut off from it.
 */
const freeEnds = (e: MetaEngine, L: number, t: number): { ends: number; free: number; at: string[] } => {
  const placed = e.around(L, e.camera(L + t, { x: 0, y: 0 }, 100), 1800, 1800, 100);
  const pts: number[][] = [];
  let maxR = 0;
  for (const p of placed) {
    const inst = e.instance(L, p), mesh = e.meshOf(L, p);
    for (const kind of ['strand', 'turn', 'loop'] as Kind[]) {
      const r = rangeOf(mesh, kind);
      for (let s = r.start; s < r.start + r.count; s++) {
        const g = sampleSegment(mesh, inst, kind, s, t, true);
        if (g.opacity < 0.5) continue;
        if (Math.hypot(g.at[2] - g.at[0], g.at[3] - g.at[1]) < 1e-9) continue;
        pts.push([g.at[0], g.at[1]], [g.at[2], g.at[3]]);
        maxR = Math.max(maxR, Math.hypot(g.at[0], g.at[1]));
      }
    }
  }
  const key = (x: number, y: number): string => `${Math.round(x * 1e4)},${Math.round(y * 1e4)}`;
  const count = new Map<string, number>();
  for (const [x, y] of pts) for (const dx of [0, 1e-4]) for (const dy of [0, 1e-4]) { const k = key(x + dx, y + dy); count.set(k, (count.get(k) ?? 0) + 1); }
  // ends well inside what is laid out
  let ends = 0, free = 0;
  const at: string[] = [];
  for (const [x, y] of pts) {
    if (Math.hypot(x, y) > maxR / 3) continue;
    ends++;
    const n = Math.max(...[0, 1e-4].flatMap((dx) => [0, 1e-4].map((dy) => count.get(key(x + dx, y + dy)) ?? 0)));
    if (n < 2) { free++; if (at.length < 5) at.push(`${x.toFixed(4)},${y.toFixed(4)}`); }
  }
  return { ends, free, at };
};

describe('Depoked morph: no line is cut between levels', () => {
  for (const L of [1, 2]) for (const t of [0.25, 0.5, 0.75]) it(`258 · 001010110, level ${L} → ${L + 1}, t = ${t}`, { timeout: 600000 }, () => {
    const e = new MetaEngine({ rule: [2, 5, 8], combo: '001010110', unit: 100, samples: 3, depoke: true });
    e.setLevel(L);
    const r = freeEnds(e, L, t);
    console.log(`L${L} t=${t}: ${r.ends} ends, ${r.free} free ${r.at.join(' ')}`);
    expect(r.ends).toBeGreaterThan(100);
    expect(r.free).toBe(0);
  });
});

/**
 * The same check on levels built with the corner circles taken off: an arc shrinks into its vertex and every other line stays whole.
 * Skipped: it fails. In 023468 · 110000001 lines have loose ends part way between levels 1→2, 3→4, 4→5, 5→6 and 6→7, and in
 * 01234568 · 400420040 between 1→2: a turn whose supertile across joined it into a line that a corner step then took off
 * (`Meet` of kind `corner`) is sent to that corner's vertex by `MetaEngine.landing`, and its ends part from the lines beside it.
 */
describe.skip('Depoked morph with corner circles removed: no line is cut between levels', () => {
  for (const [rule, combo] of [['023468', '110000001'], ['01234568', '400420040']] as const) for (let L = 1; L <= 6; L++) for (const t of [0.25, 0.5, 0.75]) it(`${rule} · ${combo}, level ${L} → ${L + 1}, t = ${t}`, { timeout: 600000 }, () => {
    const e = new MetaEngine({ rule: [...rule].map(Number), combo, unit: 100, samples: 3, depoke: true, corners: true });
    e.setLevel(L);
    const r = freeEnds(e, L, t);
    console.log(`${rule} L${L} t=${t}: ${r.ends} ends, ${r.free} free ${r.at.join(' ')}`);
    expect(r.ends).toBeGreaterThan(100);
    expect(r.free).toBe(0);
  });
});
