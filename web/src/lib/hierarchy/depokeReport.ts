/**
 * The numbers of docs/research/depoke/DEPOKE.md for one combination: each
 * level's full metatiles depoked directly, compared with the depoked
 * metatiles built from the level below and with the levels before.
 */
import { HEX_TYPES } from '../../core';
import { baseState, sameBorder, sameState, step, type State } from '../../pages/period/period';
import { bundles, certainPokes, depokeAll, removableOrbits } from './depoke';

export interface DepokeLevel {
  readonly level: number;
  /** Crossings of the nine full metatiles, and of the nine depoked ones. */
  readonly full: number;
  readonly depoked: number;
  readonly steps: number;
  readonly orbits: number;
  /** Pairs of the full metatiles at which every type across the edge has a turn, and those whose orbit is not removable. */
  readonly certain: number;
  readonly blocked: number;
  /** Such pairs left in the depoked metatiles (none of them removable). */
  readonly certainLeft: number;
  /** Circuits closed inside a type by joins alone, summed over types and steps. */
  readonly closed: number;
  /** Choosing orbits from the other end of each class gives the same metatiles. */
  readonly sameOtherOrder: boolean;
  /** The depoked `step` of the level below's depoked metatiles gives the same metatiles. */
  readonly sameFromBelow: boolean;
  /** The depoked metatiles equal those one and two levels down. */
  readonly same1: boolean;
  readonly same2: boolean;
  /** Bundles of the nine depoked metatiles, and whether the bundle pictures equal those one and two levels down. */
  readonly bundles: number;
  readonly bundleSame1: boolean;
  readonly bundleSame2: boolean;
  /** Lines added to bundles since two levels down when the pictures agree, and how many of the grown bundles join edges that are not neighbours. */
  readonly widthGain2: number;
  readonly gainOffCorner2: number;
}

export interface DepokeRow { readonly rule: string; readonly combo: string; readonly levels: readonly DepokeLevel[] }

export const crossings = (s: State): number => HEX_TYPES.reduce((a, T) => a + s[T].mate.length, 0);

/** Levels 0 to `top` of one combination. */
export function depokeRow(rule: string, combo: string, top: number): DepokeRow {
  let full = baseState([...rule].map(Number), [...combo].map(Number));
  const reduced: State[] = [];
  const levels: DepokeLevel[] = [];
  for (let level = 0; level <= top; level++) {
    if (level) full = step(full).state;
    const d = depokeAll(full);
    if (removableOrbits(d.state) !== 0) throw new Error('a removable orbit is left');
    const fromBelow = level ? depokeAll(step(reduced[level - 1]).state).state : d.state;
    const cp = certainPokes(full);
    const pics = (s: State) => HEX_TYPES.map((T) => bundles(s[T]));
    const pic = pics(d.state);
    const picSame = (k: number): boolean => level >= k && pics(reduced[level - k]).every((b, t) => sameBorder(b.border, pic[t].border));
    let widthGain2 = 0, gainOffCorner2 = 0;
    if (picSame(2)) {
      pics(reduced[level - 2]).forEach((before, t) => {
        const b = pic[t], o = [0];
        for (const m of b.border.perEdge) o.push(o[o.length - 1] + m);
        const edgeOf = (p: number): number => o.findIndex((x, j) => p >= x && p < o[j + 1]);
        b.width.forEach((w, k) => {
          if (b.border.mate[k] < k || w === before.width[k]) return;
          widthGain2 += w - before.width[k];
          const apart = (edgeOf(b.border.mate[k]) - edgeOf(k) + 6) % 6;
          if (apart !== 1 && apart !== 5) gainOffCorner2++;
        });
      });
    }
    levels.push({
      level,
      full: crossings(full),
      depoked: crossings(d.state),
      steps: d.steps.length,
      orbits: d.steps.reduce((a, s) => a + s.orbits, 0),
      certain: cp.certain,
      blocked: cp.blocked,
      certainLeft: certainPokes(d.state).certain,
      closed: d.steps.reduce((a, s) => a + HEX_TYPES.reduce((x, T) => x + s.types[T].closed.length, 0), 0),
      sameOtherOrder: sameState(d.state, depokeAll(full, { order: 'down' }).state),
      sameFromBelow: sameState(d.state, fromBelow),
      same1: level >= 1 && sameState(d.state, reduced[level - 1]),
      same2: level >= 2 && sameState(d.state, reduced[level - 2]),
      bundles: pic.reduce((a, b) => a + b.border.mate.length / 2, 0),
      bundleSame1: picSame(1),
      bundleSame2: picSame(2),
      widthGain2,
      gainOffCorner2,
    });
    reduced.push(d.state);
  }
  return { rule, combo, levels };
}
