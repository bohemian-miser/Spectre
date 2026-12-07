/**
 * A name for a closed circuit that is the same whichever level it was
 * found at.
 *
 * A circuit is a cycle of lines at every level: n lines of level k, fewer
 * of level k + 1 (each a run of the level-k ones), and so on up. Its name
 * is taken at one level that belongs to the circuit and not to the view:
 * the lowest level at which it has at most `SHORT` lines. From wherever
 * the circuit was walked, it is lifted while it is longer than that and
 * lowered while the level below is still that short, and named there by
 * the least of its lines.
 *
 * Lifting and lowering read the clusters of the levels they pass
 * (`up`, `down` of `follow.ts`); `canLift` and `canLower` say whether a
 * level's clusters may be built for it. Where they may not, the circuit is
 * named at the level reached.
 */
import { down, lineKey, next, up, type Line, type StrandSource } from '../follow';

/** A circuit is named at the lowest level where it has at most this many lines. */
export const SHORT = 32;
/** A circuit longer than this at the level it was walked at is named there, as it is. */
const LONGEST = 200_000;

export interface CircuitName {
  /** The level it is named at, and the name: that level and the least line of the circuit there. */
  readonly level: number;
  readonly id: string;
}

/** The circuit through `start`, as its lines in walking order; null if it does not come back within `most` lines. */
export function cycleFrom(src: StrandSource, start: Line, most: number): Line[] | null {
  const first = lineKey(start);
  const out: Line[] = [start];
  let line = next(src, start);
  while (line && lineKey(line) !== first) {
    if (out.length >= most) return null;
    out.push(line);
    line = next(src, line);
  }
  return line ? out : null;
}

const least = (cycle: readonly Line[]): string => {
  let low = lineKey(cycle[0]);
  for (const l of cycle) { const k = lineKey(l); if (k < low) low = k; }
  return low;
};

/**
 * The name of the circuit of `size` lines through `start`.
 * `canLift(level)`: the clusters that make level + 1 from `level` may be read.
 * `canLower(level)`: the clusters that make `level` from level − 1 may be read.
 */
export function circuitName(src: StrandSource, start: Line, size: number, canLift: (level: number) => boolean, canLower: (level: number) => boolean): CircuitName {
  let level = start.level;
  if (size > LONGEST) return { level, id: `${level}:${lineKey(start)}` };
  let cycle = cycleFrom(src, start, size + 1);
  if (!cycle) return { level, id: `${level}:${lineKey(start)}` };
  // up, while it is long: each line is part of one line of its parent
  while (cycle.length > SHORT && canLift(level)) {
    const seen = new Set<string>();
    const above: Line[] = [];
    let whole = true;
    for (const l of cycle) {
      const p = up(src, { ...l, u: 0.5 });
      if (!p) { whole = false; break; }
      const k = lineKey(p);
      if (!seen.has(k)) { seen.add(k); above.push({ level: p.level, node: p.node, a: p.a, b: p.b }); }
    }
    // a line that closes inside its parent has no line above: the circuit stays named here
    if (!whole || above.length === 0) break;
    cycle = above;
    level++;
  }
  // down, while the level below is still short
  while (cycle.length <= SHORT && level > 0 && canLower(level)) {
    const c = down(src, { ...cycle[0], u: 0.5 });
    const below = cycleFrom(src, { level: c.level, node: c.node, a: c.a, b: c.b }, SHORT);
    if (!below) break;
    cycle = below;
    level--;
  }
  return { level, id: `${level}:${least(cycle)}` };
}
