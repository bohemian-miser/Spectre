/**
 * The Breakdowns page's chains (`public/data/breakdowns/*-lifts.json`,
 * written by `circuit-classes/lift-sweep.ts`): for each circuit of the index,
 * the circuits its lifts gave (`lift.ts`), and the chain a circuit sits in.
 *
 * Pure: no React, no DOM.
 */
import type { Circuit } from './data';

export interface LiftRow {
  /** Combination, level and tiles of the index's circuit. */
  readonly c: string;
  readonly l: number;
  readonly n: number;
  /** Its lifts in order: tiles, levels above the one before (1 or 2), and the level of the index's circuit when the lift is one. */
  readonly up: readonly (readonly [number, number] | readonly [number, number, number])[];
}

export interface LiftData {
  readonly rule: string;
  /** Strands were followed this far, so no lifted circuit is longer. */
  readonly cap: number;
  /** Combinations lifted so far. */
  readonly swept: number;
  readonly lifts: readonly LiftRow[];
}

/**
 * A circuit of a chain. `level` is the index's, null for a circuit lifting
 * found that the index does not hold. `up` is how many levels it is above the
 * member before it: 1 or 2, and 0 for the first.
 */
export interface Member { readonly tiles: number; readonly level: number | null; readonly up: number }

export interface Chain {
  /** Smallest to largest. */
  readonly members: readonly Member[];
  /** Where the circuit itself is in `members`. */
  readonly at: number;
  /** The index's largest circuit on the chain: the same for every circuit that lifts to it. */
  readonly key: string;
}

const keyOf = (combo: string, level: number, tiles: number): string => `${combo}/${level}/${tiles}`;

/** Chains longer than this are cut: a guard against a loop in the data. */
const LONGEST = 12;

/**
 * The chain of each circuit, by `combination/level/tiles`. Above a circuit
 * are its lifts; where a lift is in the index, that circuit's own lifts carry
 * on from it. Below it are the index's circuits that lift to it, the shortest
 * when there are several. A circuit with nothing above or below has no chain.
 */
export function chainsOf(data: LiftData): (c: Pick<Circuit, 'combo' | 'level' | 'tiles'>) => Chain | null {
  const rows = new Map(data.lifts.map((r) => [keyOf(r.c, r.l, r.n), r]));
  const below = new Map<string, LiftRow>();
  for (const r of data.lifts) {
    const [tiles, , level] = r.up[0];
    if (level === undefined) continue;
    const k = keyOf(r.c, level, tiles);
    const b = below.get(k);
    if (!b || r.n < b.n) below.set(k, r);
  }
  const made = new Map<string, Chain | null>();
  return (c) => {
    const own = keyOf(c.combo, c.level, c.tiles);
    if (made.has(own)) return made.get(own)!;
    // downwards: [tiles, level, levels up to the member after]
    const down: [number, number, number][] = [];
    const met = new Set([own]);
    for (let k = own; down.length < LONGEST; ) {
      const b = below.get(k);
      if (!b || met.has((k = keyOf(b.c, b.l, b.n)))) break;
      met.add(k);
      down.unshift([b.n, b.l, b.up[0][1]]);
    }
    const up: Member[] = [];
    let topKey = own;
    for (let row = rows.get(own); row && up.length < LONGEST; ) {
      let next: LiftRow | undefined;
      for (const [tiles, levels, level] of row.up) {
        if (level === undefined) { up.push({ tiles, level: null, up: levels }); continue; }
        const k = keyOf(c.combo, level, tiles);
        if (met.has(k)) break;
        met.add(k);
        up.push({ tiles, level, up: levels });
        topKey = k;
        // the index's circuit carries on with its own lifts
        next = rows.get(k);
        if (next) break;
      }
      row = next;
    }
    const lower = down.map(([tiles, level], i): Member => ({ tiles, level, up: i ? down[i - 1][2] : 0 }));
    const members = [...lower, { tiles: c.tiles, level: c.level, up: down.length ? down[down.length - 1][2] : 0 }, ...up];
    const chain = members.length > 1 ? { members, at: down.length, key: topKey } : null;
    made.set(own, chain);
    return chain;
  };
}
