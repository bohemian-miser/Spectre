/**
 * Which level-k metatiles come back two levels up: the types whose level-k
 * and level-(k + 2) supertiles the Meta Explorer's comparison calls the same
 * (`metaExplorer/view/same.ts`: the same lines joining the same crossings,
 * through the same child lines, every point in the same place). A level-k
 * metatile is the morph of a level-k supertile from its level-(k - 1)
 * children, so level 0, a bare tile, has nothing to compare and never counts.
 */
import { HEX_TYPES, type HexType } from '../../core';
import type { State } from '../period/period';
import { Borders } from '../metaExplorer/borders';
import { localCluster } from '../metaExplorer/view/local';
import { fingerprint, same, type Fingerprint } from '../metaExplorer/view/same';

/** Segments per child line in the clusters compared: any fixed number does, as long as both sides use it. */
const SAMPLES = 2;
/** Clusters with more border crossings than this are not built; their pairing is compared, and they count as different. */
const MAX_CROSSINGS = 6000;

const cache = new Map<string, { borders: Borders; prints: Map<string, Fingerprint> }>();

function printOf(rule: readonly number[], combo: string, k: number, T: HexType): Fingerprint {
  const key = `${rule.join('')}.${combo}`;
  let c = cache.get(key);
  if (!c) cache.set(key, (c = { borders: new Borders(rule, combo), prints: new Map() }));
  const pk = `${k}.${T}`;
  let p = c.prints.get(pk);
  if (!p) c.prints.set(pk, (p = fingerprint(localCluster(c.borders, k - 1, T, SAMPLES))));
  return p;
}

const sameBorder = (a: State[HexType], b: State[HexType]): boolean =>
  a.mate.length === b.mate.length && a.perEdge.every((x, j) => x === b.perEdge[j]) && a.mate.every((x, p) => x === b.mate[p]);

/** The types whose level-k metatile is the same as their level-(k + 2) one. */
export function repeatingTypes(states: readonly State[], rule: readonly number[], combo: string, k: number): Set<HexType> {
  const out = new Set<HexType>();
  if (k < 1 || k + 2 >= states.length) return out;
  for (const T of HEX_TYPES) {
    const lo = states[k][T], hi = states[k + 2][T];
    // different pairings or crossing counts can't be the same; only build the clusters when they agree
    if (!sameBorder(lo, hi) || hi.mate.length > MAX_CROSSINGS) continue;
    if (same(printOf(rule, combo, k, T), printOf(rule, combo, k + 2, T))) out.add(T);
  }
  return out;
}
