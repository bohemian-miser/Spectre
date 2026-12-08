/**
 * Crossings of the full metatiles from the crossing counts alone: a type's
 * side one level up has the crossings of the child sides it is made of
 * (`edgeParts`). No pairing is built, so this costs nothing at any level.
 */
import { HEX_TYPES, childType, edgeParts, type HexType } from '../../core';
import type { State } from '../period/period';

export type PerEdge = Readonly<Record<HexType, readonly number[]>>;

/** Each type's crossings per side one level up. */
export function nextPerEdge(prev: State | PerEdge): Record<HexType, number[]> {
  const per = (T: HexType): readonly number[] => {
    const x = (prev as Record<HexType, unknown>)[T];
    return Array.isArray(x) ? (x as number[]) : (x as { perEdge: readonly number[] }).perEdge;
  };
  const out = {} as Record<HexType, number[]>;
  for (const T of HEX_TYPES) out[T] = [0, 1, 2, 3, 4, 5].map((j) => edgeParts(T, j).reduce((a, part) => a + per(childType(T, part.s)!)[part.e], 0));
  return out;
}

const cache = new Map<string, number[]>();

/** All crossings of the full metatiles of a level, every type together, from level 0's. */
export function rawCrossings(level0: State, key: string, level: number): number {
  let list = cache.get(key);
  if (!list) cache.set(key, (list = []));
  let per: PerEdge = Object.fromEntries(HEX_TYPES.map((T) => [T, level0[T].perEdge])) as PerEdge;
  const total = (p: PerEdge): number => HEX_TYPES.reduce((n, T) => n + p[T].reduce((a, b) => a + b, 0), 0);
  if (list.length === 0) list.push(total(per));
  for (let l = 1; l <= level; l++) {
    per = nextPerEdge(per);
    if (list.length <= l) list.push(total(per));
  }
  return list[level];
}
