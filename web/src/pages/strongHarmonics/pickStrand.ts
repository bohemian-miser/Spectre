/**
 * A strand picked from the Explorer's infinite hexagon plane: a tile, named
 * by its slot path from the world's ancestor at level `path.length`, and the
 * edge the strand enters it by, followed up the tile's supertiles in that
 * world. At each level the strand either closes in that supertile, a
 * circuit, or runs on as an arc across it; one that hasn't closed by the top
 * level computed is an open strand, and its arc at the highest level that
 * keeps it within `cap` tiles is the stretch tested.
 */
import { buildSystem, type HexType, type MetaNode, type UnrootedEngine } from '../../core';
import { offsets } from '../harmonicProof/simulation';
import type { Pick, Setup } from './compute';

export interface Ancestors {
  /** types[m]: the level-m supertile holding the tile */
  readonly types: HexType[];
  /** slots[m]: the slot of the level-(m - 1) one in it (slots[0] unused) */
  readonly slots: number[];
}

/**
 * The supertiles holding the tile at `path` in the engine's world, up to
 * level `top`: down the path from the world's ancestor at level
 * `path.length`, and up the world's chain above it.
 */
export function worldAncestors(engine: UnrootedEngine, path: readonly number[], top: number): Ancestors {
  const root = path.length;
  engine.ensureLevel(Math.max(root, top));
  const chain = engine.chain();
  const types: HexType[] = [];
  const slots: number[] = [-1];
  types[root] = engine.ancestorType(root) as HexType;
  path.forEach((s, i) => {
    const n = root - i;
    const ch = (buildSystem('hex', n)[types[n]] as MetaNode).children.find((c) => c.pos === s);
    if (!ch) throw new Error(`a level-${n} ${types[n]} has no child in slot ${s}`);
    types[n - 1] = ch.node.type as HexType;
    slots[n] = s;
  });
  for (let n = root + 1; n <= top; n++) {
    types[n] = chain[n - 1].parentType as HexType;
    slots[n] = chain[n - 1].slot;
  }
  return { types, slots };
}

export interface PickedStrand {
  /** the circuit it closes, or the stretch of the open strand that is tested */
  readonly pick: Pick;
  readonly closed: boolean;
  /** for an open strand: the top level followed, where it still hadn't closed */
  readonly reach: number;
}

/** Follow the strand entering the tile with ancestors `a` by `edge` until it closes, or to the top level of `s`. */
export function pickStrand(s: Setup, a: Ancestors, edge: number, cap = 3000): PickedStrand {
  const { states, u } = s;
  const top = states.length - 1;
  const tile = states[0][a.types[0]];
  if (!tile.perEdge[edge]) throw new Error(`no strand crosses edge ${edge} of a ${a.types[0]}`);
  let enter = offsets(tile)[edge];
  let exit = tile.mate[enter];
  // the stretch kept for an open strand: the highest level whose arc has at most `cap` tiles
  let kept: { level: number; type: HexType; enter: number } | null = null;
  for (let m = 1; m <= top; m++) {
    const T = a.types[m];
    const r = u.lift(m, T, a.slots[m], enter, exit);
    if (r.closed) return { pick: { level: m, type: T, length: u.length(m, T, r.passes), passes: r.passes }, closed: true, reach: m };
    enter = r.enter; exit = r.exit;
    if (states[m][T].chords[enter] <= cap || !kept) kept = { level: m, type: T, enter };
  }
  const k = kept!;
  const passes = u.childPasses(k.level, k.type, k.enter);
  return { pick: { level: k.level, type: k.type, length: u.length(k.level, k.type, passes), passes, open: true }, closed: false, reach: top };
}
