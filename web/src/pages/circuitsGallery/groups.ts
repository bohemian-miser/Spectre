/** Tile counts drawn as one shape in the Circuits gallery, from the distances between their outlines (`gallery.ts`, `nearShapes`). Pure, with no imports, for the page and its tests. */

/** Outlines this close are drawn as one shape. */
export const SAME_SHAPE = 0.1;

/**
 * Counts drawn as one shape: complete linkage under `SAME_SHAPE`, closest
 * pairs first, so every two counts in a group are that close. By count,
 * the least count of its group.
 */
export function shapeGroups(counts: readonly string[], near: readonly (readonly [string, string, number])[]): Map<string, string> {
  const d = new Map<string, number>();
  for (const [a, b, x] of near) { d.set(`${a}|${b}`, x); d.set(`${b}|${a}`, x); }
  const far = (a: string, b: string): number => d.get(`${a}|${b}`) ?? Infinity;
  let groups = counts.map((n) => [n]);
  for (;;) {
    let best: [number, number, number] | null = null;
    for (let i = 0; i < groups.length; i++) for (let j = i + 1; j < groups.length; j++) {
      let worst = 0;
      for (const a of groups[i]) for (const b of groups[j]) worst = Math.max(worst, far(a, b));
      if (worst < SAME_SHAPE && (!best || worst < best[2])) best = [i, j, worst];
    }
    if (!best) break;
    const [i, j] = best;
    groups = groups.filter((_, k) => k !== i && k !== j).concat([[...groups[i], ...groups[j]]]);
  }
  const out = new Map<string, string>();
  for (const g of groups) {
    const least = g.reduce((m, n) => (BigInt(n) < BigInt(m) ? n : m));
    for (const n of g) out.set(n, least);
  }
  return out;
}

