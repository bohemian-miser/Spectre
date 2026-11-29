/**
 * Where a layer's cuts fall against the supertiles. A cut lies between two
 * tiles, on the crossing the strand makes from one to the next; the crossing's
 * level is that of the largest supertile whose boundary it is on (0: inside a
 * level-1 supertile).
 */
import type { Layer } from './repeats';

/** Cuts of a layer counted by crossing level: index = level. */
export function cutLevels(exitLevels: readonly number[], layer: Layer): number[] {
  const n = exitLevels.length;
  const out: number[] = [];
  if (layer.pieces.length < 2) return out;
  for (const p of layer.pieces) {
    const level = exitLevels[(p.start + n - 1) % n];
    while (out.length <= level) out.push(0);
    out[level]++;
  }
  return out;
}

/** Every crossing of the circuit counted by level: what cuts placed at random would give. */
export function crossingLevels(exitLevels: readonly number[]): number[] {
  const out: number[] = [];
  for (const level of exitLevels) {
    while (out.length <= level) out.push(0);
    out[level]++;
  }
  return out;
}
