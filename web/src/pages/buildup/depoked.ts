/**
 * A combination's depoked metatiles (`lib/hierarchy/depoke.ts`) counted
 * level by level, for the ladder beside the full counts.
 *
 * At level n ≥ 1 each type's supertile is composed of the depoked level
 * n − 1 children (`step`); circuits that close inside it close there. The
 * composed metatile is then depoked (`depokedBuild`), and joining two lines
 * through a turn a neighbour holds can close a circuit inside it as well:
 * those are the circuits closed by depoking. At level 0 the tiles are
 * depoked from the full metatiles (`depokeSteps`).
 */
import { HEX_TYPES, type HexType } from '../../core';
import { depokeSteps, depokedBuild, depokedState } from '../../lib/hierarchy/depoke';
import { step } from '../period/period';

export interface DepokedLevel {
  /** Lines of each type's depoked metatile. */
  readonly lines: Readonly<Record<HexType, number>>;
  /** Circuits closing inside a supertile of each type composed of depoked children. */
  readonly closes: Readonly<Record<HexType, number>>;
  /** Circuits closed inside a supertile of each type by depoking it. */
  readonly joins: Readonly<Record<HexType, number>>;
  /** Steps of the depoking. */
  readonly steps: number;
}

const byType = (f: (T: HexType) => number): Record<HexType, number> => Object.fromEntries(HEX_TYPES.map((T) => [T, f(T)])) as Record<HexType, number>;

export function depokedLevel(rule: readonly number[], combo: string, level: number): DepokedLevel {
  const state = depokedState(rule, combo, level);
  const lines = byType((T) => state[T].mate.length / 2);
  if (level === 0) {
    const its = byType((T) => depokeSteps(rule, combo, 0, T).reduce((a, s) => a + s.closed.length, 0));
    return { lines, closes: byType(() => 0), joins: its, steps: depokeSteps(rule, combo, 0, HEX_TYPES[0]).length };
  }
  const composed = step(depokedState(rule, combo, level - 1));
  const steps = depokedBuild(rule, combo, level);
  return {
    lines,
    closes: byType((T) => composed.circuits[T]),
    joins: byType((T) => steps.reduce((a, s) => a + s.types[T].closed.length, 0)),
    steps: steps.length,
  };
}

/** Summed over the nine types. */
export const total = (r: Readonly<Record<HexType, number>>): number => HEX_TYPES.reduce((a, T) => a + r[T], 0);
