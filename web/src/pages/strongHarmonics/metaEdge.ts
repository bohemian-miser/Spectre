/**
 * Which tile edges make up edge j of a level-k supertile, in the order its
 * border numbers its crossings (`period.ts`): edge j is a fixed list of child
 * edges (`edgeParts`), and a child edge meets the parent's border reversed,
 * so every level reverses the order inside each part.
 */
import { childType, edgeParts, slotsOfType, type HexType, type TileTypeId } from '../../core';

export interface EdgePiece {
  /** slot path from the supertile down to the tile */
  readonly path: readonly number[];
  readonly type: HexType;
  readonly edge: number;
}

export function metaEdge(T: HexType, j: number, k: number): EdgePiece[] {
  if (k === 0) return [{ path: [], type: T, edge: j }];
  const out: EdgePiece[] = [];
  for (const part of edgeParts(T, j)) {
    const c = childType(T, part.s)!;
    const sub = metaEdge(c, part.e, k - 1).reverse();
    for (const x of sub) out.push({ path: [part.s, ...x.path], type: x.type, edge: x.edge });
  }
  return out;
}

/** The tile edges of edge j of a level-k T that carry a crossing under the rule, in border order: crossing i is the i-th. */
export function crossingsOn(T: HexType, j: number, k: number, subset: readonly number[]): EdgePiece[] {
  return metaEdge(T, j, k).filter((x) => slotsOfType('hex', x.type as TileTypeId, subset).some((s) => s.edge === x.edge));
}
