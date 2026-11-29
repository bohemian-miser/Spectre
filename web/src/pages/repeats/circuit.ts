/**
 * Circuits of the hexagon tiling as lists of placed tiles, and their turn
 * words.
 *
 * A circuit is found by walking strands (`walkStrand`) from tiles of a
 * level-n supertile until one closes. Each tile keeps its slot path, so the
 * level of the supertile boundary under every crossing is known
 * (`neighbourOf`).
 *
 * The turn word has one letter per tile: the change of heading from the step
 * into the tile to the step out of it, in sixths of a turn, measured between
 * tile centres as placed. `L` +2, `l` +1, `S` 0, `r` -1, `R` -2, anticlockwise
 * positive as drawn on the page, where y runs down.
 */
import {
  HEX_TYPES, addressFromId, childType, idOf, neighbourOf, slotsOfType, walkStrand,
  type Affine, type HexType, type TileTypeId,
} from '../../core';
import { HEX_OUTLINE, placeNear, placeWorld, supertileEdges, tileCentre, tilesAround, type BoundaryEdge, type PlacedTile } from '../../lib/hexBoard';
import { matchingByType, patternOf } from '../walker/walk';

export interface CircuitTile extends PlacedTile {
  readonly entry: number;
  readonly exit: number;
  /** Level of the largest supertile whose boundary the strand crosses leaving this tile (0: inside a level-1 supertile). */
  readonly exitLevel: number;
}

export interface Circuit {
  readonly subset: readonly number[];
  readonly combo: string;
  readonly root: HexType;
  readonly level: number;
  readonly tiles: readonly CircuitTile[];
  readonly word: string;
  /** The tiles within two steps of the circuit that are not on it. */
  readonly near: readonly PlacedTile[];
  /** Every edge of the circuit's tiles and of those round it that lies on a supertile boundary. */
  readonly edges: readonly BoundaryEdge[];
}

const LETTERS = ['R', 'r', 'S', 'l', 'L'];

/** The turn word of tiles placed in order round a closed strand. */
export function turnWord(xforms: readonly Affine[]): string {
  const n = xforms.length;
  const c = xforms.map(tileCentre);
  let out = '';
  for (let i = 0; i < n; i++) {
    const a = c[(i + n - 1) % n], b = c[i], d = c[(i + 1) % n];
    const ux = b.x - a.x, uy = b.y - a.y, vx = d.x - b.x, vy = d.y - b.y;
    // y runs down the page, so the cross product is negated
    const t = Math.round(Math.atan2(-(ux * vy - uy * vx), ux * vx + uy * vy) / (Math.PI / 3));
    if (Math.abs(t) > 2) throw new Error(`the strand turns back on itself at tile ${i}`);
    out += LETTERS[t + 2];
  }
  return out;
}

export interface Search {
  readonly subset: readonly number[];
  readonly combo: string;
  readonly level: number;
  /** Stop at the first circuit of this many tiles. */
  readonly length?: number;
  /** Strands tried per root type. */
  readonly tries?: number;
  /** Circuits longer than this are not followed. */
  readonly cap?: number;
}

export interface Hit { readonly root: HexType; readonly level: number; readonly id: string; readonly entry: number; readonly length: number }

/**
 * Closed strands in level-`level` supertiles, one per length: strands from
 * tiles picked at random (the same ones every run) in a supertile of each
 * type in turn. With `length`, the first of that length alone.
 */
export function findCircuits(s: Search, onHit?: (hit: Hit) => void): Hit[] {
  const { subset } = s;
  const matching: Record<string, number> = Object.fromEntries(matchingByType(patternOf(subset, s.combo)));
  const cap = s.cap ?? 12000;
  const tries = s.tries ?? (s.length === undefined ? 40 : 400);
  let seed = 12345;
  const rand = (n: number): number => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return Math.floor((seed / 4294967296) * n); };
  const byLength = new Map<number, Hit>();
  const walked = new Set<string>();
  for (let k = 0; k < tries; k++) {
    for (const root of HEX_TYPES) {
      const slots: number[] = [];
      let t: HexType = root;
      while (slots.length < s.level) {
        const slot = rand(8);
        const c = childType(t, slot);
        if (!c) continue;
        slots.push(slot);
        t = c;
      }
      const seams = slotsOfType('hex', t as TileTypeId, subset);
      if (!seams.length) continue;
      const entry = seams[rand(seams.length)].edge;
      const id = slots.join('.');
      if (walked.has(`${root} ${id} ${entry}`)) continue;
      const w = walkStrand(subset, matching, { address: addressFromId(root, id), entry }, (s.length ?? cap) + 1);
      if (w.end !== 'circuit') continue;
      for (const st of w.states) walked.add(`${root} ${idOf(st.address)} ${st.entry}`);
      const hit: Hit = { root, level: s.level, id, entry, length: w.states.length };
      if (s.length !== undefined) { if (hit.length === s.length) return [hit]; } else if (!byLength.has(hit.length)) { byLength.set(hit.length, hit); onHit?.(hit); }
    }
  }
  return s.length === undefined ? [...byLength.values()].sort((a, b) => a.length - b.length) : [];
}

/**
 * The circuit of `length` tiles through one tile of a level-`level` `root`:
 * the strand through each of the tile's crossings is followed until one
 * closes at that length. Null when none does.
 */
export function circuitThrough(subset: readonly number[], combo: string, root: HexType, level: number, id: string, length: number): Hit | null {
  const matching: Record<string, number> = Object.fromEntries(matchingByType(patternOf(subset, combo)));
  const address = addressFromId(root, id);
  for (const seam of slotsOfType('hex', address.leaf as TileTypeId, subset)) {
    const w = walkStrand(subset, matching, { address, entry: seam.edge }, length + 1);
    if (w.end === 'circuit' && w.states.length === length) return { root, level, id, entry: seam.edge, length };
  }
  return null;
}

/** Two steps between tile centres, and a little over. */
const REACH = 3.6;

/**
 * The circuit through a tile: every tile placed relative to the first, with
 * the level of each crossing, and what lies round it. Above level 5 only the
 * level-3 supertiles the circuit runs through are placed (`placeNear`), so a
 * tile round the circuit that lies in another one is left out.
 */
export function circuitAt(subset: readonly number[], combo: string, hit: Hit): Circuit {
  const matching: Record<string, number> = Object.fromEntries(matchingByType(patternOf(subset, combo)));
  const w = walkStrand(subset, matching, { address: addressFromId(hit.root, hit.id), entry: hit.entry }, hit.length + 1);
  if (w.end !== 'circuit') throw new Error('the strand does not close');
  const world = { root: hit.root, level: hit.level, startId: hit.id };
  const ids = w.states.map((st) => idOf(st.address));
  const placed = hit.level <= 5 ? placeWorld(world) : placeNear(world, ids);
  const tiles = w.states.map((st, i): CircuitTile => ({
    ...placed.get(ids[i])!,
    entry: st.entry,
    exit: w.exits[i],
    exitLevel: neighbourOf(st.address, w.exits[i]).level - 1,
  }));
  // a strand can pass through a tile more than once
  const once = [...new Map(tiles.map((t): [string, PlacedTile] => [t.id, t])).values()];
  const near = tilesAround(placed.values(), once, REACH, Infinity, new Set(ids));
  const edges = supertileEdges([...once, ...near].map((t) => ({ ...t, address: addressFromId(hit.root, t.id) })), HEX_OUTLINE, hit.level);
  return { subset, combo, root: hit.root, level: hit.level, tiles, word: turnWord(tiles.map((t) => t.xform)), near, edges };
}
