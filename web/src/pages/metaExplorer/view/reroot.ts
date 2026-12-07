/**
 * Moving the root. A `MetaTiling` is built outward from its chain's
 * supertiles, one frame per level with the chain's supertile at the origin.
 * To keep the camera near the origin wherever it goes, the chain is swapped
 * for the one through a supertile under the camera.
 *
 * The new frame of a level is the old one moved by a lattice motion (the
 * new root's placement in the old layout), which is whole numbers. The
 * similarity between two levels' frames is carried through those motions,
 *
 *     sim' = M(L)⁻¹ · sim · M(L + 1)
 *
 * and never worked out again, so every point drawn is where it was. Levels
 * below the one re-rooted at get new frames: the chain below is a first
 * child each time, and their similarities are worked out when first needed.
 */
import { childType, type HexType } from '../../../core';
import { linkOf, nodeKey, parentOf, type Chain, type Link, type Node } from '../address';
import type { Placed } from '../layout';
import { IDENTITY, fx, fy, mod6, sameMotion, type Motion } from '../lattice';
import type { Pt } from '../scene';
import type { Sim } from '../shape';
import type { MetaTiling } from '../tiling';

const S = Math.sqrt(3) / 2;
const COS = [1, 0.5, -0.5, -1, -0.5, 0.5];
const SIN = [0, S, S, 0, -S, -S];

/** A lattice motion as a similarity. */
export function motionSim(m: Motion): Sim {
  const r = mod6(m.r);
  return { re: COS[r], im: SIN[r], cx: fx(m), cy: fy(m) };
}

/** a after b. */
export function simAfter(a: Sim, b: Sim): Sim {
  return {
    re: a.re * b.re - a.im * b.im,
    im: a.im * b.re + a.re * b.im,
    cx: a.re * b.cx - a.im * b.cy + a.cx,
    cy: a.im * b.cx + a.re * b.cy + a.cy,
  };
}

/** The inverse of a lattice motion, as a similarity. */
export function motionBack(m: Motion): Sim {
  const s = motionSim(m);
  return { re: s.re, im: -s.im, cx: -(s.re * s.cx + s.im * s.cy), cy: -(-s.im * s.cx + s.re * s.cy) };
}

export const simPoint = (s: Sim, p: Pt): Pt => ({ x: s.re * p.x - s.im * p.y + s.cx, y: s.im * p.x + s.re * p.y + s.cy });

/**
 * A chain through a given supertile: explicit links from level `from` up to
 * where it joins `base`, a first child each time below `from`.
 */
class RootedChain implements Chain {
  private readonly lowerTypes: HexType[] = [];
  private readonly lowerLinks: Link[] = [];

  constructor(
    /** Read above `from + links.length`. */
    readonly base: Chain,
    readonly from: number,
    /** types[i]: the chain's supertile at level from + i; links[i]: its link to its parent. */
    readonly types: readonly HexType[],
    readonly links: readonly Link[],
  ) {
    let type = types[0];
    for (let level = from - 1; level >= 0; level--) {
      let slot = 0;
      while (!childType(type, slot)) slot++;
      this.lowerLinks[level] = { slot, parent: type };
      type = childType(type, slot) as HexType;
      this.lowerTypes[level] = type;
    }
  }

  typeAt(level: number): HexType {
    if (level < this.from) return this.lowerTypes[level];
    const i = level - this.from;
    return i < this.types.length ? this.types[i] : this.base.typeAt(level);
  }

  linkAt(level: number): Link {
    if (level < this.from) return this.lowerLinks[level];
    const i = level - this.from;
    return i < this.links.length ? this.links[i] : this.base.linkAt(level);
  }

  readonly known = (): number => Math.max(this.from + this.links.length, this.base.known());
}

export interface Reroot {
  readonly chain: Chain;
  /** The level re-rooted at: its frame and those above are the old ones moved; those below are new. */
  readonly level: number;
  /** motions[i]: the new root's supertile of level `level + i`, placed in the old frame of that level. Identity above the last. */
  readonly motions: readonly Motion[];
  /** By lower level: the similarity from the frame above, for the levels kept. */
  readonly sims: Map<number, Sim>;
}

/** The motion for a level: the new frame's place in the old one. */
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
  const types: HexType[] = [placed.node.type];
  const links: Link[] = [];
  let node: Node = placed.node;
  let l = level;
  let centre: Pt = { x: fx(placed.at), y: fy(placed.at) };
  while (node.up.length > 0) {
    links.push(linkOf(chain, l, node));
    const parent = parentOf(chain, l, node);
    // the parent's hexagon is near its child, seen from the level above
    centre = simPoint(tiling.morph(l).back, centre);
    const layout = tiling.layout(l + 1);
    layout.ensure(centre.x, centre.y, 3);
    const hit = layout.byKey.get(nodeKey(parent));
    if (!hit) throw new Error('an ancestor of the new root is not where its child says');
    motions.push(hit.at);
    types.push(parent.type);
    centre = { x: fx(hit.at), y: fy(hit.at) };
    node = parent;
    l++;
  }
  if (!sameMotion(motions[motions.length - 1], IDENTITY)) throw new Error('the roots do not meet where the old chain is');
  // the old chain's own links from where the two meet, as far up as it was itself rooted
  const base = chain instanceof RootedChain ? chain.base : chain;
  const top = chain instanceof RootedChain ? chain.from + chain.links.length : l;
  for (let k = l; k < top; k++) { links.push(chain.linkAt(k)); types.push(chain.typeAt(k + 1)); }
  const sims = new Map<number, Sim>();
  const r: Reroot = { chain: new RootedChain(base, level, types, links), level, motions, sims };
  for (const [k, sim] of tiling.sims) {
    if (k < level) continue;
    sims.set(k, simAfter(motionBack(motionAt(r, k)), simAfter(sim, motionSim(motionAt(r, k + 1)))));
  }
  return r;
}
