/**
 * Lifting a circuit: of the strands that run through the children of its
 * tiles, the one that follows it.
 *
 * A tile on a circuit has an address (`core/transducer.ts`): its type, its
 * slot in its parent, the parent's slot in its parent, up to the root. Put
 * one more level under the address and the tile is a level-1 supertile, with
 * a child in each of its slots; every address in the root gains a level the
 * same way, so the root is one level larger. A child's address is the tile's
 * with one link added at the leaf end (`childOf`).
 *
 * `strandsOver` follows the strand through every crossing of every child of
 * every tile of the circuit. Each strand is counted once, with the number of
 * the circuit's tiles it has a child on (`tiles`), the number of its own
 * tiles that are such children (`inside`) and the number of (child, edge)
 * pairs it passes (`starts`). Most of them have little to do with the
 * circuit: copies of small circuits inside one supertile, and long strands
 * that pass through a few of the children on their way elsewhere. `lift` is
 * the one that follows the circuit: closed, at least half of it under tiles
 * of the circuit, and under at least half of them. Many circuits have none
 * one level up and one two levels up (`levels`: the children's children).
 *
 * A strand can leave the root before it closes. `surrounded` puts the root
 * inside larger supertiles first, far enough that it touches none of their
 * boundaries; the tiles round the root are then the ones that choice of
 * supertiles gives.
 *
 * Words here are read from the edges alone: a tile entered by edge e and
 * left by edge x turns (x - e - 3) sixths, `L` +2, `S` 0, `R` -2. They are
 * the ring the Repeats page draws, or its mirror image (`ringForm` is the
 * same for both).
 */
import { childType, chordPairing, edgeParts, idOf, neighbourOf, sameAddress, slotsOfType, HEX_TYPES, type Address, type HexType, type Link, type StrandState, type TileTypeId } from '../../core';
import { matchingByType, patternOf } from '../walker/walk';

/** A combination as the edge a strand leaves each type by, per edge it came in by (-1: no strand crosses that edge). */
export interface Walker {
  readonly subset: readonly number[];
  readonly combo: string;
  readonly exits: Readonly<Record<HexType, readonly number[]>>;
}

export function walkerOf(subset: readonly number[], combo: string): Walker {
  const matching = matchingByType(patternOf(subset, combo));
  const exits = {} as Record<HexType, number[]>;
  for (const type of HEX_TYPES) {
    const seams = slotsOfType('hex', type as TileTypeId, subset);
    const pairing = chordPairing('hex', type as TileTypeId, subset, matching.get(type) ?? 0);
    const row = new Array<number>(6).fill(-1);
    seams.forEach((s, i) => { if (pairing[i] >= 0) row[s.edge] = seams[pairing[i]].edge; });
    exits[type] = row;
  }
  return { subset, combo, exits };
}

const TURNS = 'SrR?Ll';
/** The turn of a strand that comes in by one edge and leaves by another, as a letter: `L` +2 sixths, `S` 0, `R` -2. */
export const turn = (entry: number, exit: number): string => TURNS[(((exit - entry - 3) % 6) + 6) % 6];

export interface Strand {
  /** 'circuit': back where it started; 'open': it left the root; 'cap': longer than the cap. */
  readonly end: 'circuit' | 'open' | 'cap';
  /** The tiles in order, each with the edge the strand came in by. For a strand that is not a circuit, the part walked. */
  readonly states: readonly StrandState[];
  /** One letter per tile of `states`. */
  readonly word: string;
}

/** The strand that comes into a tile by an edge, followed until it closes, leaves the root or passes `cap` tiles; null when no strand crosses that edge. */
export function strandFrom(walker: Walker, start: StrandState, cap: number): Strand | null {
  if (walker.exits[start.address.leaf][start.entry] < 0) return null;
  const states: StrandState[] = [];
  let word = '';
  let cur = start;
  for (;;) {
    const exit = walker.exits[cur.address.leaf][cur.entry];
    states.push(cur);
    word += turn(cur.entry, exit);
    const nb = neighbourOf(cur.address, exit);
    if (!nb.ok) return { end: 'open', states, word };
    if (nb.edge === start.entry && sameAddress(nb.address, start.address)) return { end: 'circuit', states, word };
    if (states.length >= cap) return { end: 'cap', states, word };
    cur = { address: nb.address, entry: nb.edge };
  }
}

/** The tile in `slot` of the tile at `a`, once a level is put under `a`; null for a slot that tile's type leaves empty. */
export function childOf(a: Address, slot: number): Address | null {
  const leaf = childType(a.leaf, slot);
  return leaf ? { leaf, path: [{ slot, parent: a.leaf }, ...a.path] } : null;
}

export interface LiftedStrand {
  /** A child of a tile of the circuit, and an edge of it, that the strand comes in by. */
  readonly start: StrandState;
  readonly end: Strand['end'];
  /** Tiles from `start` to where the strand ended. */
  readonly length: number;
  /** The word of a circuit; empty for a strand that did not close. */
  readonly word: string;
  /** How many of the circuit's tiles the strand has a child on. */
  readonly tiles: number;
  /** How many of the strand's own tiles are children of tiles of the circuit, a tile counted each time the strand passes it. */
  readonly inside: number;
  /** How many (child of a tile of the circuit, edge) pairs lie on the strand: the choices that lead to it. */
  readonly starts: number;
}

export interface Options {
  /** Strands are followed this far. */
  readonly cap: number;
  /** No new strand is started once this many tiles have been walked. */
  readonly budget?: number;
  /** Levels put under the circuit's tiles: 1 for their children, 2 for the children's children. */
  readonly levels?: number;
  /**
   * Follow a strand no further than `pairs` tiles. A strand that follows the
   * circuit has half its tiles under the circuit's, and each of those takes
   * two of the pairs, so it is no longer than that.
   */
  readonly followers?: boolean;
  /** Stop at the first strand that follows the circuit (`follows`); the result is then not complete. */
  readonly first?: boolean;
}

export interface Lifted {
  readonly strands: readonly LiftedStrand[];
  /** The circuit's tiles: fewer than its length when it passes through a tile twice. */
  readonly tiles: number;
  /** The (tile under a tile of the circuit, edge a strand crosses) pairs: the choices of where to start. */
  readonly pairs: number;
  /** False when the walk stopped before every child was tried: the budget ran out, or `first` was met. */
  readonly complete: boolean;
}

/**
 * Every strand through a child of a tile of `circuit` (with `levels`, a
 * tile that many levels under it), each once, in the order they are met
 * going round the circuit. A strand that leaves the root or passes the cap
 * is followed both ways from the child it was met in.
 */
export function strandsOver(walker: Walker, circuit: readonly StrandState[], options: Options): Lifted {
  const tileOf = new Map<string, { index: number; address: Address }>();
  for (const st of circuit) {
    const id = idOf(st.address);
    if (!tileOf.has(id)) tileOf.set(id, { index: tileOf.size, address: st.address });
  }
  const levels = options.levels ?? 1;
  /** The id of the tile `levels` above the tile with this id. */
  const above = (id: string): string => {
    let end = id.length;
    for (let k = 0; k < levels; k++) end = id.lastIndexOf('.', end - 1);
    return id.slice(0, end);
  };
  const below = (a: Address, k: number): Address[] => (k === 0 ? [a] : [0, 1, 2, 3, 4, 5, 6, 7].flatMap((slot) => { const c = childOf(a, slot); return c ? below(c, k - 1) : []; }));
  const leaves = [...tileOf.values()].flatMap(({ address }) => below(address, levels));
  const pairs = leaves.reduce((n, child) => n + walker.exits[child.leaf].filter((x) => x >= 0).length, 0);
  const cap = options.followers ? Math.min(options.cap, pairs) : options.cap;
  const seen = new Set<string>();
  const strands: LiftedStrand[] = [];
  let walked = 0;
  for (const child of leaves) {
    const id = idOf(child);
    for (let entry = 0; entry < 6; entry++) {
      if (walker.exits[child.leaf][entry] < 0 || seen.has(`${id} ${entry}`)) continue;
      if (options.budget !== undefined && walked > options.budget) return { strands, tiles: tileOf.size, pairs, complete: false };
      const on = new Set<number>();
      let starts = 0, inside = 0;
      const mark = (s: Strand): void => {
        walked += s.states.length;
        for (const st of s.states) {
          const sid = idOf(st.address);
          const tile = tileOf.get(above(sid));
          if (!tile) continue;
          on.add(tile.index);
          inside++;
          for (const e of [st.entry, walker.exits[st.address.leaf][st.entry]]) {
            if (!seen.has(`${sid} ${e}`)) { seen.add(`${sid} ${e}`); starts++; }
          }
        }
      };
      const start = { address: child, entry };
      const strand = strandFrom(walker, start, cap)!;
      mark(strand);
      if (strand.end !== 'circuit') mark(strandFrom(walker, { address: child, entry: walker.exits[child.leaf][entry] }, cap)!);
      const found: LiftedStrand = { start, end: strand.end, length: strand.states.length, word: strand.end === 'circuit' ? strand.word : '', tiles: on.size, inside, starts };
      strands.push(found);
      if (options.first && follows(found, tileOf.size, circuit.length)) return { strands, tiles: tileOf.size, pairs, complete: false };
    }
  }
  return { strands, tiles: tileOf.size, pairs, complete: true };
}

/** Whether a strand lies mostly under the circuit: a circuit with at least half its tiles under tiles of the circuit. */
const under = (s: LiftedStrand): boolean => s.end === 'circuit' && 2 * s.inside >= s.length;

/** Whether a strand follows a circuit of `length` with `tiles` tiles: closed, longer, mostly under the circuit, and under at least half its tiles. */
export const follows = (s: LiftedStrand, tiles: number, length: number): boolean => under(s) && 2 * s.tiles >= tiles && s.length > length;

/** Of `strands`, the circuit lying mostly under the circuit's tiles that is under the most of them, the longest of those; null when there is none. */
export function chosen(strands: readonly LiftedStrand[]): LiftedStrand | null {
  let best: LiftedStrand | null = null;
  for (const s of strands) {
    if (under(s) && (!best || s.tiles > best.tiles || (s.tiles === best.tiles && s.length > best.length))) best = s;
  }
  return best;
}

/**
 * The circuit `levels` up: of the strands over the circuit, the one that
 * follows it. That is the closed strand with at least half its tiles under
 * tiles of the circuit that is under the most of them, when it is under at
 * least half and is longer than the circuit. Null when no strand follows.
 */
export function lift(walker: Walker, circuit: readonly StrandState[], cap: number, levels = 1): LiftedStrand | null {
  const r = strandsOver(walker, circuit, { cap, levels, followers: true });
  const best = chosen(r.strands);
  return best && follows(best, r.tiles, circuit.length) ? best : null;
}

/** The edges of the supertile above `links` that an edge of the tile below them lies on. */
function outside(links: readonly Link[]): Set<number> {
  let edges = new Set([0, 1, 2, 3, 4, 5]);
  for (const { slot, parent } of links) {
    const up = new Set<number>();
    for (let j = 0; j < 6; j++) if (edgeParts(parent, j).some((c) => c.s === slot && edges.has(c.e))) up.add(j);
    edges = up;
  }
  return edges;
}

/** The fewest links above a `root` that leave none of its edges on the top supertile's boundary: the first found, types in `HEX_TYPES` order, slots from 0. */
export function linksRound(root: HexType): Link[] {
  let level: Link[][] = [[]];
  for (let depth = 1; depth <= 4; depth++) {
    const next: Link[][] = [];
    for (const links of level) {
      const top = links.length ? links[links.length - 1].parent : root;
      for (const parent of HEX_TYPES) for (let slot = 0; slot < 8; slot++) {
        if (childType(parent, slot) !== top) continue;
        const longer = [...links, { slot, parent }];
        if (outside(longer).size === 0) return longer;
        next.push(longer);
      }
    }
    level = next;
  }
  throw new Error(`no supertile holds a ${root} off its boundary`);
}

/** The circuit with its root set inside larger supertiles, `rounds` times off their boundary (`linksRound`). */
export function surrounded(circuit: readonly StrandState[], rounds = 2): StrandState[] {
  const path = circuit[0].address.path;
  let top: HexType = path.length ? path[path.length - 1].parent : circuit[0].address.leaf;
  const above: Link[] = [];
  for (let r = 0; r < rounds; r++) {
    above.push(...linksRound(top));
    top = above[above.length - 1].parent;
  }
  return circuit.map((st) => ({ entry: st.entry, address: { leaf: st.address.leaf, path: [...st.address.path, ...above] } }));
}
