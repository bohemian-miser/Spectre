/**
 * Whether the levels have started to repeat, read from the comparison of
 * the metatiles alone (`metaSame.ts`, through `CachedMetatile.sameAs`).
 *
 * A column is one level's metatiles, one per type. Once a whole column has
 * the pairings of an earlier whole column, the state of the borders has
 * come round again, and every level after it is determined: level s + i is
 * level k + i. So the first such column is where a table of levels can
 * stop.
 */
export interface LevelItem { readonly type: string; readonly level: number; readonly sameAs: string; readonly key: string }

export interface Repeat {
  /** The first level whose whole column is an earlier level's. */
  readonly level: number;
  /** The earlier level it is the same as. */
  readonly same: number;
  /** level − same: from `same` on, the levels repeat with this period. */
  readonly period: number;
}

export function firstRepeat(items: readonly LevelItem[]): Repeat | null {
  const byLevel = new Map<number, Map<string, string>>();
  const types = new Set<string>();
  for (const c of items) {
    let m = byLevel.get(c.level);
    if (!m) byLevel.set(c.level, (m = new Map()));
    // the group: the earliest item this one is the same as
    m.set(c.type, c.sameAs);
    types.add(c.type);
  }
  const levels = [...byLevel.keys()].sort((a, b) => a - b);
  // a column counts only when every type is in it
  const whole = (level: number): Map<string, string> | null => { const m = byLevel.get(level); return m && m.size === types.size ? m : null; };
  for (const level of levels) {
    const a = whole(level);
    if (!a) continue;
    for (const same of levels) {
      if (same >= level) break;
      const b = whole(same);
      if (!b) continue;
      let equal = true;
      for (const [type, group] of a) if (b.get(type) !== group) { equal = false; break; }
      if (equal) return { level, same, period: level - same };
    }
  }
  return null;
}

/**
 * The column a level is shown in when the table stops at `repeat.level`:
 * the level itself up to there, and above it the level of the last period
 * shown that it repeats.
 */
export function shownLevel(level: number, repeat: Repeat | null): number {
  if (!repeat || level <= repeat.level) return level;
  return repeat.level - ((((repeat.level - level) % repeat.period) + repeat.period) % repeat.period);
}
