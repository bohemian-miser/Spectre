/**
 * Whether the cached levels have started to repeat, read from the
 * comparison of the cached metatiles alone (`same.ts`, through
 * `CachedMetatile.sameAs`).
 *
 * A level repeats the one p below it when every type cached at it is the
 * same as that type p levels below. The levels repeat with period p from
 * level s when that holds for every level from s to the deepest cached, and
 * for at least p levels, so that one whole repetition has been seen.
 */
export interface LevelItem { readonly type: string; readonly level: number; readonly sameAs: string; readonly key: string }

export interface Repeat {
  /** The smallest period, in levels. */
  readonly period: number;
  /** The first level that repeats the one `period` below it, with every level after it. */
  readonly from: number;
  /** Levels above this one add nothing new: `from + period`. */
  readonly showTo: number;
}

export function findRepeat(items: readonly LevelItem[]): Repeat | null {
  const byLevel = new Map<number, Map<string, string>>();
  for (const c of items) {
    let m = byLevel.get(c.level);
    if (!m) byLevel.set(c.level, (m = new Map()));
    // the group: the first cached item this one is the same as
    m.set(c.type, c.sameAs);
  }
  const levels = [...byLevel.keys()].sort((a, b) => a - b);
  if (levels.length < 2) return null;
  const deepest = levels[levels.length - 1], first = levels[0];
  const repeats = (level: number, p: number): boolean => {
    const a = byLevel.get(level), b = byLevel.get(level - p);
    if (!a || !b || a.size === 0 || a.size !== b.size) return false;
    for (const [type, group] of a) if (b.get(type) !== group) return false;
    return true;
  };
  for (let p = 1; p <= deepest - first; p++) {
    let from = deepest + 1;
    while (from - 1 - p >= first && repeats(from - 1, p)) from--;
    if (deepest - from + 1 >= p) return { period: p, from, showTo: from + p };
  }
  return null;
}
