/**
 * Moving the root. A `MetaTiling` is built outward from its chain's
 * supertiles, one frame per level with the chain's supertile at the origin.
 * To keep the camera near the origin wherever it goes, the chain is swapped
 * for the one through a supertile under the camera (`chainThrough`).
 *
 * The similarity between two levels' frames is canonical (`canonical.ts`):
 * it is the same lattice-over-lattice whatever the root. So the new frame
 * of each level is the old one moved by a lattice motion, in whole numbers:
 * the placement of the new root's supertile of that level in the old
 * layout. Those motions are what the camera, the view's turn and the names
 * of supertiles are carried over with; nothing drawn moves.
 */
import { chainThrough } from '../canonical';
import { chainFrom, linkOf, nodeKey, parentOf, type Chain, type Link, type Node } from '../address';
import type { Placed } from '../layout';
import { IDENTITY, fx, fy, mod6, sameMotion, type Motion } from '../lattice';
import type { Pt } from '../scene';
import type { Sim } from '../shape';
import type { MetaTiling } from '../tiling';

const S = Math.sqrt(3) / 2;
const COS = [1, 0.5, -0.5, -1, -0.5, 0.5];
const SIN = [0, S, S, 0, -S, -S];

/** The inverse of a lattice motion, as a similarity. */
export function motionBack(m: Motion): Sim {
  const r = mod6(m.r), re = COS[r], im = SIN[r], x = fx(m), y = fy(m);
  return { re, im: -im, cx: -(re * x + im * y), cy: -(-im * x + re * y) };
}

export const simPoint = (s: Sim, p: Pt): Pt => ({ x: s.re * p.x - s.im * p.y + s.cx, y: s.im * p.x + s.re * p.y + s.cy });

/**
 * A chain that reads `base` above `top` and its own links below. Every
 * re-rooted chain is one of these over the first chain, so a thousand moves
 * of the root do not stack a thousand chains.
 */
export interface FlatChain extends Chain { readonly base: Chain; readonly top: number }
const isFlat = (c: Chain): c is FlatChain => 'base' in c && 'top' in c;

/**
 * A node written against one chain, written against another chain of the
 * same tiling. `top` is a level from which the two chains are the same.
 */
export function renode(level: number, n: Node, from: Chain, to: Chain, top: number): Node {
  const up: Link[] = [];
  for (let i = 0; level + i < top || i < n.up.length; i++) up.push(i < n.up.length ? n.up[i] : from.linkAt(level + i));
  while (up.length > 0 && up[up.length - 1].slot === to.linkAt(level + up.length - 1).slot) up.pop();
  return { type: n.type, up };
}

export interface Reroot {
  readonly chain: FlatChain;
  /** The level re-rooted at. */
  readonly level: number;
  /** motions[i]: the new root's supertile of level `level + i`, placed in the old frame of that level. Identity above the last. */
  readonly motions: readonly Motion[];
}

/** The motion for a level: the new frame's place in the old one. Identity below the level re-rooted at, where the frames are simply new. */
export const motionAt = (r: Reroot, level: number): Motion => {
  const i = level - r.level;
  return i >= 0 && i < r.motions.length ? r.motions[i] : IDENTITY;
};

/**
 * The tiling's chain moved to run through `placed`, a supertile of level
 * `level` in the tiling's layout of that level.
 */
export function rerootAt(tiling: MetaTiling, level: number, placed: Placed): Reroot {
  const chain = tiling.chain;
  const motions: Motion[] = [placed.at];
  let node: Node = placed.node;
  let l = level;
  let centre: Pt = { x: fx(placed.at), y: fy(placed.at) };
  while (node.up.length > 0) {
    linkOf(chain, l, node);
    const parent = parentOf(chain, l, node);
    // the parent's hexagon is near its child, seen from the level above
    centre = simPoint(tiling.morph(l).back, centre);
    const layout = tiling.layout(l + 1);
    layout.ensure(centre.x, centre.y, 3);
    const hit = layout.byKey.get(nodeKey(parent));
    if (!hit) throw new Error('an ancestor of the new root is not where its child says');
    motions.push(hit.at);
    centre = { x: fx(hit.at), y: fy(hit.at) };
    node = parent;
    l++;
  }
  if (!sameMotion(motions[motions.length - 1], IDENTITY)) throw new Error('the roots do not meet where the old chain is');
  // the chain through the new root, read once up to where it is the first chain again, then kept flat
  const through = chainThrough(chain, level, placed.node);
  const base = isFlat(chain) ? chain.base : chain;
  const top = Math.max(l, isFlat(chain) ? chain.top : 0);
  const leaf = through.typeAt(0);
  const links: Link[] = [];
  for (let i = 0; i < top; i++) links.push(through.linkAt(i));
  const flat = chainFrom(leaf, (i) => (i < top ? links[i] : base.linkAt(i)));
  return { chain: Object.assign(flat, { base, top }), level, motions };
}
