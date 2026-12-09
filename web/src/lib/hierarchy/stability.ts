/**
 * How many levels a combination's reduced metatiles take to repeat
 * (docs/research/stability).
 *
 * The reduced level L is the combination's stack of levels with depoking
 * and whole corner circles taken off (`DepokedLevels` with `corners:
 * 'circles'`): level L + 1 is the `step` of level L, reduced. Both `step`
 * and the reduction read only the crossings on each edge and the pairing
 * (`perEdge`, `mate`); tile counts are carried along and never decide
 * anything (test). So once level L₀ + p has the crossings and pairing of
 * level L₀ (`sameState`), every later level repeats with period p.
 *
 * `stability` builds levels until one repeats an earlier one, or until a
 * level cap or a crossing cap, and records per level the crossings, the
 * corner-loops left in (a poke round a vertex: two types hold the corner
 * arc and the third passes through, which whole-circle removal leaves), the
 * corner circles taken off while building it,
 * and the circuits closing there with their tile counts. Once the levels
 * repeat it adds the catalogue size and the fate of every line.
 *
 * `commutes` checks that the levels built from below are those of the full
 * metatiles reduced directly, as far as the full metatiles can be built.
 */
import { HEX_TYPES } from '../../core';
import { baseState, sameState, step, type State } from '../../pages/period/period';
import { Borders } from './borders';
import { isCornerStep, rings } from './corners';
import { DepokedLevels, reduceAll, type WholeStep } from './depoke';
import { Fates } from './fates';
import { PARTIAL, chordTiles, tilesComposed, tilesThrough, type LineTiles } from './tileCount';

const CIRCLES = { corners: 'circles' } as const;

export type Outcome = 'stable' | 'unstable' | 'undecided';

export interface StabilityOptions {
  /** Build no level above this one. */
  readonly maxLevel: number;
  /** Stop after the first level with more crossings than this. */
  readonly maxCrossings: number;
}

export interface StabilityLevel {
  readonly level: number;
  /** Crossings of the nine reduced metatiles. */
  readonly crossings: number;
  /** Corner-loops left in the reduced metatiles: corner classes where every configuration has at least two of the three arcs, and some only two. */
  readonly cornerLoops: number;
  /** Corner circles taken off while building this level, one per configuration. */
  readonly circles: number;
  /** Circuits closing at this level. */
  readonly circuits: number;
  /** Their tile counts, in the library's order; null for one whose count depends on what lies across. */
  readonly tiles: readonly (string | null)[];
}

export interface LineFates { readonly always: number; readonly never: number; readonly depends: number }

export interface Stability {
  readonly rule: string;
  readonly combo: string;
  readonly outcome: Outcome;
  /** Level L₀ + p has the metatiles of level L₀; null unless stable. */
  readonly start: number | null;
  readonly period: number | null;
  /** What ended the build: a repeat, the level cap or the crossing cap. */
  readonly stop: 'repeat' | 'level' | 'crossings';
  /** Levels 0 to L₀ + p, or to the cap. */
  readonly levels: readonly StabilityLevel[];
  /** Circuits closing at levels 0 to L₀, plus one class per circuit closing over one period after; null unless stable. */
  readonly catalogue: number | null;
  /** Fates of the lines of levels L₀ to L₀ + p − 1; null unless stable. */
  readonly fates: LineFates | null;
}

const crossingsOf = (s: State): number => HEX_TYPES.reduce((a, T) => a + s[T].mate.length, 0);

/** Corner classes with two arcs or three in every configuration, but not three in all: corner-loops, which whole-circle removal leaves. */
export const cornerLoops = (s: State): number => rings(s, { joins: true }).filter((r) => r.cases.some((c) => !c.circle)).length;

const circlesIn = (steps: readonly WholeStep[]): number => steps.filter(isCornerStep).reduce((a, s) => a + s.circles.length, 0);

const show = (x: bigint | null): string | null => (x === null ? null : String(x));

export function stability(rule: string, combo: string, opts: StabilityOptions): Stability {
  const r = [...rule].map(Number);
  const stack = new DepokedLevels(r, combo, CIRCLES);
  const base = baseState(r, [...combo].map(Number));
  const baseSteps = reduceAll(base, CIRCLES).steps;
  const levels: StabilityLevel[] = [];
  let tiles: LineTiles<bigint | null> | null = null;
  let stop: Stability['stop'] = 'level';
  for (let level = 0; level <= opts.maxLevel; level++) {
    const s = stack.state(level);
    let circuits: { tiles: bigint | null }[];
    if (level === 0) {
      const t = tilesThrough<bigint | null>(base, chordTiles(base), baseSteps, PARTIAL);
      tiles = t.tiles;
      circuits = t.circuits;
    } else {
      const below: LineTiles<bigint | null> = tiles!;
      const c: ReturnType<typeof tilesComposed<bigint | null>> = tilesComposed<bigint | null>(stack.state(level - 1), below, PARTIAL);
      const t: ReturnType<typeof tilesThrough<bigint | null>> = tilesThrough<bigint | null>(c.state, c.tiles, stack.build(level), PARTIAL);
      tiles = t.tiles;
      circuits = [...c.circuits, ...t.circuits];
    }
    levels.push({
      level,
      crossings: crossingsOf(s),
      cornerLoops: cornerLoops(s),
      circles: circlesIn(level ? stack.build(level) : baseSteps),
      circuits: circuits.length,
      tiles: circuits.map((c) => show(c.tiles)),
    });
    if (stack.repeat()) { stop = 'repeat'; break; }
    if (crossingsOf(s) > opts.maxCrossings) { stop = 'crossings'; break; }
  }
  const rep = stack.repeat();
  if (!rep) return { rule, combo, outcome: 'undecided', start: null, period: null, stop, levels, catalogue: null, fates: null };
  const { start, length: period } = rep;
  const catalogue = levels.slice(0, start + period + 1).reduce((a, l) => a + l.circuits, 0);
  const fates = Fates.of(new Borders(r, combo, { depoked: true, ...CIRCLES, stack }))!;
  const count = { always: 0, never: 0, depends: 0 };
  for (let l = start; l < start + period; l++) for (const T of HEX_TYPES) {
    const m = stack.state(l)[T].mate;
    for (let p = 0; p < m.length; p++) if (m[p] > p) count[fates.fate(l, T, p).kind]++;
  }
  return { rule, combo, outcome: 'stable', start, period, stop, levels, catalogue, fates: count };
}

/**
 * Reduce each level's full metatiles directly and compare with the level
 * built from below, from level 0 up to `top` or the last level whose full
 * metatiles have at most `maxCrossings` crossings. `to` is the last level
 * compared (−1 for none), `failed` the first that differs.
 */
export function commutes(rule: string, combo: string, top: number, maxCrossings: number): { to: number; failed: number | null } {
  const r = [...rule].map(Number);
  const stack = new DepokedLevels(r, combo, CIRCLES);
  let full = baseState(r, [...combo].map(Number));
  let to = -1;
  for (let level = 0; level <= top; level++) {
    if (level) full = step(full).state;
    if (crossingsOf(full) > maxCrossings) break;
    if (!sameState(reduceAll(full, CIRCLES).state, stack.state(level))) return { to, failed: level };
    to = level;
  }
  return { to, failed: null };
}

/**
 * Whether each level from 1 to `top` comes out the same when the moves are
 * made in the other order along each class (`order: 'down'`): a check on
 * the claim that the reduction does not depend on the order of moves.
 * Returns the first level that differs, or null.
 */
export function otherOrderDiffers(rule: string, combo: string, top: number): number | null {
  const stack = new DepokedLevels([...rule].map(Number), combo, CIRCLES);
  for (let level = 1; level <= top; level++) {
    const down = reduceAll(step(stack.state(level - 1)).state, { ...CIRCLES, order: 'down' }).state;
    if (!sameState(down, stack.state(level))) return level;
  }
  return null;
}
