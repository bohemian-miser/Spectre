/**
 * The attractor of a combination: the cycle its reduced metatiles fall into
 * (`DepokedLevels` with `corners: 'circles'`, the levels of `stability`).
 *
 * `step` and the reduction read only each type's `perEdge` and `mate`
 * (`sameState`), and neither reads the rule or the combination, so two
 * combinations whose levels reach the same state go on identically from
 * there, whatever their rules. A state is keyed by exactly what `sameState`
 * compares; the cycle is keyed by its states in a fixed rotation (the one
 * whose key list is least), and `phase` says which of them a combination
 * has at its even levels: level L ≥ L0 has state `(L + phase) mod p` of
 * the rotation.
 */
import { HEX_TYPES } from '../../core';
import type { State } from '../../pages/period/period';
import { DepokedLevels } from './depoke';

/** Every type's crossings per edge and pairing, as compared by `sameState`. */
export const stateKey = (s: State): string => HEX_TYPES.map((T) => `${s[T].perEdge.join(',')}/${Array.from(s[T].mate).join(',')}`).join(';');

/** cyrb53, as 14 hex digits: a short name for a key. */
export function hashKey(str: string): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0').slice(2) + (h1 >>> 0).toString(16).padStart(8, '0');
}

export interface Attractor {
  readonly L0: number;
  readonly p: number;
  /** Hashes of the cycle's states in the fixed rotation. */
  readonly cycle: readonly string[];
  /** Level L ≥ L0 has `cycle[(L + phase) % p]`. */
  readonly phase: number;
  /** The cycle's keys, same order. */
  readonly keys: readonly string[];
  /** Its hash: of the hashes in the fixed rotation. */
  readonly id: string;
}

/** The fixed rotation of a cycle of keys: the least list. */
function rotation(keys: readonly string[]): number {
  let best = 0;
  for (let r = 1; r < keys.length; r++) {
    for (let i = 0; i < keys.length; i++) {
      const a = keys[(r + i) % keys.length], b = keys[(best + i) % keys.length];
      if (a !== b) { if (a < b) best = r; break; }
    }
  }
  return best;
}

/** The combination's attractor, read off levels already built until they repeat; null if they have not. */
export function attractorOf(stack: DepokedLevels): Attractor | null {
  const rep = stack.repeat();
  if (!rep) return null;
  const { start: L0, length: p } = rep;
  const raw = Array.from({ length: p }, (_, i) => stateKey(stack.state(L0 + i)));
  const r = rotation(raw);
  const keys = raw.map((_, i) => raw[(r + i) % p]);
  const cycle = keys.map(hashKey);
  // level L0 + r has keys[0], so level L has keys[(L − L0 − r) mod p]
  const phase = (((-L0 - r) % p) + p) % p;
  return { L0, p, cycle, phase, keys, id: hashKey(cycle.join('|')) };
}
