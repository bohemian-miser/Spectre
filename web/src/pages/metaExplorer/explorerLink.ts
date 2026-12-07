/**
 * Opening the Meta Explorer's view in the Explorer: the same rule and
 * combination, the tiling the chain names, a tile to open on, a zoom level
 * and, when a strand is being followed, the chord to trace it from.
 *
 * The Explorer's infinite view takes a world as a tile and its first
 * ancestors (`WorldChain`, `wc=` in its URL); that tile is its origin. A
 * chain here has no top, so the link carries as many links as the Explorer
 * reads; above them the Explorer draws its own.
 */
import { HEX_PTS, SUBSTITUTION_GROWTH, UNROOTED_MAX_LEVEL, type WorldChain } from '../../core';
import { explorerWorldHref } from '../shapes/explorerLink';
import { linkOf, parentOf, type Chain, type Node } from './address';
import type { Borders } from './borders';
import type { Line } from './follow';

/** A tile and its ancestors, as the Explorer's world. */
export function worldChainOf(chain: Chain, tile: Node, levels = UNROOTED_MAX_LEVEL): WorldChain {
  const steps: { parentType: WorldChain['anchor']; slot: number }[] = [];
  let n = tile;
  for (let l = 0; l < levels; l++) {
    const link = linkOf(chain, l, n);
    steps.push({ parentType: link.parent, slot: link.slot });
    n = parentOf(chain, l, n);
  }
  return { anchor: tile.type, steps };
}

const HEX_AREA = (3 * Math.sqrt(3)) / 2;

/**
 * The Explorer zoom level that shows about what a view here shows. The
 * Explorer's level n fits a patch of SUBSTITUTION_GROWTH^n tiles in the
 * window; a view at level ℓ here, `unit` pixels to a side at a whole level,
 * holds width · height / (hexagon area · unit²) hexagons of SUBSTITUTION_GROWTH^ℓ
 * tiles each. Rounded to a whole level, which is all the Explorer's link has.
 */
export function explorerZoomLevel(level: number, width: number, height: number, unit: number): number {
  const hexagons = (width * height) / (HEX_AREA * unit * unit);
  return Math.min(UNROOTED_MAX_LEVEL, Math.max(0, Math.round(level + Math.log(hexagons) / Math.log(SUBSTITUTION_GROWTH))));
}

const edgeMid = (j: number): { x: number; y: number } => {
  const a = HEX_PTS[j], b = HEX_PTS[(j + 1) % 6];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
};

/**
 * The Explorer's trace seed for a line of a tile, in the tile's own frame
 * (the world's, when the tile is the world's first): a point of the chord
 * near the edge the line leaves by, then the edge it entered by. The
 * Explorer's walk leaves by the first point.
 */
export function traceSeedOf(borders: Borders, line: Line): [number, number, number, number] {
  if (line.level !== 0) throw new Error('a trace seed is a line of a tile');
  const leave = edgeMid(borders.end(0, line.node.type, line.b).j), enter = edgeMid(borders.end(0, line.node.type, line.a).j);
  return [leave.x + 0.25 * (enter.x - leave.x), leave.y + 0.25 * (enter.y - leave.y), enter.x, enter.y];
}

export interface MetaExplorerLink {
  readonly rule: readonly number[];
  readonly combo: string;
  readonly chain: WorldChain;
  /** The Explorer's zoom level (`explorerZoomLevel`). */
  readonly level: number;
  readonly trace?: readonly [number, number, number, number];
}

export function metaExplorerHref(base: string, link: MetaExplorerLink): string {
  return explorerWorldHref(base, { family: 'hex', subset: link.rule, combo: link.combo, chain: link.chain, level: link.level, traceSeed: link.trace });
}
