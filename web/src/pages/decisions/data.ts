import type { Affine, HexType } from '../../core';
import type { Decision } from './machine';

/** One circuit as `generate.ts` writes it. */
export interface CircuitData {
  readonly tiles: number;
  /** The level of the supertile the circuit closes in; stacks were extended up to it. */
  readonly level: number;
  readonly root: HexType;
  /** Per tile: type, edge in, edge out, then its placement (six numbers). */
  readonly word: readonly (readonly [HexType, number, number, ...number[]])[];
  readonly decisions: readonly Decision[];
  /** Forced tiles after the last decision. */
  readonly tail: number;
}

export interface ComboData {
  readonly subset: readonly number[];
  readonly combo: string;
  readonly circuits: readonly CircuitData[];
}

export const placementOf = (t: CircuitData['word'][number]): Affine => t.slice(3) as unknown as Affine;
