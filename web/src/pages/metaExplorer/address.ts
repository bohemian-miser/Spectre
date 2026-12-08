/**
 * Where the view sits in the hierarchy, with no geometry and no top.
 *
 * A **chain** is one tile and its ancestors: the tile's type, then for every
 * level i the slot the level-i ancestor fills and the type of its parent.
 * It is extended upward on demand, so it has no root. A **node** is a
 * supertile at some level near the chain: its links upward until its
 * ancestors join the chain's. Crossing an edge of a node is the neighbour
 * algorithm of `core/transducer.ts`, run on those links.
 */
import { childType, edgeParts, locateChildEdge, HEX_TYPES, type HexType } from '../../core';

/** This supertile is child `slot` of a supertile of type `parent`. */
export interface Link { readonly slot: number; readonly parent: HexType }

export interface Chain {
  /** The type of the chain's level-`level` supertile (level 0 is the tile). */
  typeAt(level: number): HexType;
  /** The link from the chain's level-`level` supertile to its parent. */
  linkAt(level: number): Link;
  /** Levels whose links have been asked for so far. */
  readonly known: () => number;
}

/** A chain whose link at each level comes from `next(level, type)`, asked once per level, lowest first. */
export function chainFrom(leaf: HexType, next: (level: number, type: HexType) => Link): Chain {
  const links: Link[] = [];
  const grow = (level: number): void => {
    while (links.length <= level) {
      const i = links.length;
      const type = i === 0 ? leaf : links[i - 1].parent;
      const link = next(i, type);
      if (childType(link.parent, link.slot) !== type) throw new Error(`level ${i}: a ${type} is not child ${link.slot} of a ${link.parent}`);
      links.push(link);
    }
  };
  return {
    typeAt: (level) => {
      if (level === 0) return leaf;
      grow(level - 1);
      return links[level - 1].parent;
    },
    linkAt: (level) => {
      grow(level);
      return links[level];
    },
    known: () => links.length,
  };
}

/** A chain that follows `prefix` and then repeats `period` for ever. */
export function periodicChain(leaf: HexType, prefix: readonly Link[], period: readonly Link[]): Chain {
  if (period.length === 0) throw new Error('the period is empty');
  return chainFrom(leaf, (i) => (i < prefix.length ? prefix[i] : period[(i - prefix.length) % period.length]));
}

/** Every (slot, parent) a supertile of this type can have above it. */
export function parentsOf(type: HexType): Link[] {
  const out: Link[] = [];
  for (const parent of HEX_TYPES) for (let slot = 0; slot < 8; slot++) if (childType(parent, slot) === type) out.push({ slot, parent });
  return out;
}

/** A chain that picks each parent from `parentsOf` by a seeded generator: the same seed gives the same chain. */
export function seededChain(leaf: HexType, seed: number): Chain {
  let s = seed >>> 0;
  const rnd = (): number => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return chainFrom(leaf, (_i, type) => {
    const options = parentsOf(type);
    return options[Math.floor(rnd() * options.length)];
  });
}

/** A chain to send to a worker: the tile's type and its first links, then the links of a seeded chain from the type reached. */
export interface ChainSpec { readonly leaf: HexType; readonly links: readonly Link[]; readonly seed: number }

export function chainOf(spec: ChainSpec): Chain {
  const { leaf, links, seed } = spec;
  let above: Chain | null = null;
  return chainFrom(leaf, (i, type) => {
    if (i < links.length) return links[i];
    above ??= seededChain(type, seed);
    return above.linkAt(i - links.length);
  });
}

/**
 * A supertile at a level: its type and its links upward. After `up.length`
 * links its ancestor is the chain's supertile at that level, and `up` is as
 * short as that allows, so the slots of `up` name the node.
 */
export interface Node { readonly type: HexType; readonly up: readonly Link[] }

export const nodeKey = (n: Node): string => n.up.map((l) => l.slot).join('.');

/** The chain's own supertile at a level. */
export const chainNode = (chain: Chain, level: number): Node => ({ type: chain.typeAt(level), up: [] });

function trimmed(chain: Chain, level: number, type: HexType, up: Link[]): Node {
  while (up.length > 0 && up[up.length - 1].slot === chain.linkAt(level + up.length - 1).slot) up.pop();
  return { type, up };
}

/** The node's link to its parent. */
export const linkOf = (chain: Chain, level: number, n: Node): Link => (n.up.length > 0 ? n.up[0] : chain.linkAt(level));

/** The node's parent, a node one level up. */
export function parentOf(chain: Chain, level: number, n: Node): Node {
  return n.up.length > 0 ? { type: n.up[0].parent, up: n.up.slice(1) } : chainNode(chain, level + 1);
}

/** The child in a slot, a node one level down; null for the empty slot of a Gamma. */
export function childOf(chain: Chain, level: number, n: Node, slot: number): Node | null {
  const type = childType(n.type, slot);
  if (!type) return null;
  return trimmed(chain, level - 1, type, [{ slot, parent: n.type }, ...n.up]);
}

/**
 * The supertile across edge `edge` of a level-`level` node, and the edge of
 * that supertile met. The climb stops at the first ancestor that holds both;
 * above the node's own links it reads the chain, which grows as needed.
 *
 * Null when no ancestor within `MAX_CLIMB` levels holds both: the chain
 * then runs along that edge for ever and the tiling it describes has
 * nothing across it.
 */
export const MAX_CLIMB = 64;
export function across(chain: Chain, level: number, n: Node, edge: number): { node: Node; edge: number } | null {
  const climb: { i: number; n: number }[] = [];
  let e = edge;
  for (let k = 0; ; k++) {
    if (k > MAX_CLIMB) return null;
    const { slot, parent } = k < n.up.length ? n.up[k] : chain.linkAt(level + k);
    const loc = locateChildEdge(parent, slot, e);
    if (loc.kind === 'outside') {
      climb.push({ i: loc.i, n: loc.n });
      e = loc.j;
      continue;
    }
    const up: Link[] = [{ slot: loc.s, parent }, ...n.up.slice(k + 1)];
    let type = childType(parent, loc.s) as HexType;
    let entry = loc.e;
    for (let m = k - 1; m >= 0; m--) {
      const part = edgeParts(type, entry)[climb[m].n - 1 - climb[m].i];
      up.unshift({ slot: part.s, parent: type });
      type = childType(type, part.s) as HexType;
      entry = part.e;
    }
    return { node: trimmed(chain, level, type, up), edge: entry };
  }
}
