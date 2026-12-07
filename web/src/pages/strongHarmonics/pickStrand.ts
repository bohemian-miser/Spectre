/**
 * A strand picked from the tiling: a tile of a level-`root` Delta (its slot
 * path from the top) and the edge the strand enters it by, followed up the
 * tile's supertiles. Above the root the root is taken as the Delta child of
 * a Delta, as on the Identify page. At each level the strand either closes
 * in that supertile, a circuit, or runs on as an arc across it; one that
 * hasn't closed by the top level computed is an open strand, and its arc at
 * the highest level that keeps it within `cap` tiles is the stretch tested.
 */
import { buildSystem, type HexType, type MetaNode } from '../../core';
import { edgeOfPos, offsets } from '../harmonicProof/simulation';
import { strandTiles, type Step } from '../routing/routing';
import type { Pick, Setup } from './compute';

/** The slot of a Delta's Delta child at level n. */
const deltaSlot = (n: number): number => (buildSystem('hex', n).Delta as MetaNode).children.find((c) => c.node.type === 'Delta')!.pos;

export interface Ancestors {
  /** types[m]: the level-m supertile holding the tile */
  readonly types: HexType[];
  /** slots[m]: the slot of the level-(m - 1) one in it (slots[0] unused) */
  readonly slots: number[];
}

/** The supertiles holding the tile at `path` under a level-`root` Delta, up to level `top`. */
export function ancestors(path: readonly number[], root: number, top: number): Ancestors {
  if (path.length !== root) throw new Error(`a tile of a level-${root} supertile has ${root} slots`);
  const types: HexType[] = [];
  const slots: number[] = [-1];
  types[root] = 'Delta';
  path.forEach((s, i) => {
    const n = root - i;
    const ch = (buildSystem('hex', n)[types[n]] as MetaNode).children.find((c) => c.pos === s);
    if (!ch) throw new Error(`a level-${n} ${types[n]} has no child in slot ${s}`);
    types[n - 1] = ch.node.type as HexType;
    slots[n] = s;
  });
  for (let n = root + 1; n <= top; n++) { types[n] = 'Delta'; slots[n] = deltaSlot(n); }
  return { types, slots };
}

export interface PickedStrand {
  /** the circuit it closes, or the stretch of the open strand that is tested */
  readonly pick: Pick;
  readonly closed: boolean;
  /** for an open strand: the top level followed, where it still hadn't closed */
  readonly reach: number;
  /** the strand's tiles inside the level-`root` Delta, by slot path from it */
  readonly patch: readonly Step[];
}

/** Follow the strand entering the tile at `path` by `edge` until it closes, or to the top level of `s`. */
export function pickStrand(s: Setup, path: readonly number[], root: number, edge: number, cap = 3000): PickedStrand {
  const { states, u } = s;
  const top = states.length - 1;
  const a = ancestors(path, root, top);
  const tile = states[0][a.types[0]];
  if (!tile.perEdge[edge]) throw new Error(`no strand crosses edge ${edge} of a ${a.types[0]}`);
  let enter = offsets(tile)[edge];
  let exit = tile.mate[enter];
  // the stretch kept for an open strand: the highest level whose arc has at most `cap` tiles
  let kept: { level: number; type: HexType; enter: number } | null = null;
  let atRoot = -1;
  for (let m = 1; m <= top; m++) {
    const T = a.types[m];
    const r = u.lift(m, T, a.slots[m], enter, exit);
    if (r.closed) {
      // a circuit closing above the root leaves the root along an arc of it
      const patch = m <= root
        ? u.rawAt(m, T, r.passes, 0).map((v): Step => {
          const o = offsets(states[0][v.type]);
          return { type: v.type, path: [...path.slice(0, root - m), ...v.path], entry: edgeOfPos(o, v.enter).j, exit: edgeOfPos(o, v.exit).j };
        })
        : strandTiles(u, root, 'Delta', atRoot);
      return { pick: { level: m, type: T, length: u.length(m, T, r.passes), passes: r.passes }, closed: true, reach: m, patch };
    }
    enter = r.enter; exit = r.exit;
    if (m === root) atRoot = enter;
    if (states[m][T].chords[enter] <= cap || !kept) kept = { level: m, type: T, enter };
  }
  const k = kept!;
  const passes = u.childPasses(k.level, k.type, k.enter);
  return { pick: { level: k.level, type: k.type, length: u.length(k.level, k.type, passes), passes, open: true }, closed: false, reach: top, patch: strandTiles(u, root, 'Delta', atRoot) };
}
