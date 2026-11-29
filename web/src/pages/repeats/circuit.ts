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
  HEX_TYPES, addressFromId, childType, idOf, inv, mul, neighbourOf, slotsOfType, transPt, walkStrand,
  type Address, type Affine, type HexType, type TileTypeId,
} from '../../core';
import { HEX_OUTLINE, tileCentre, xformInRoot } from '../../lib/hexBoard';
import { matchingByType, patternOf } from '../walker/walk';

export interface CircuitTile {
  readonly id: string;
  readonly type: HexType;
  readonly entry: number;
  readonly exit: number;
  readonly xform: Affine;
  /** Level of the largest supertile whose boundary the strand crosses leaving this tile (0: inside a level-1 supertile). */
  readonly exitLevel: number;
}

export interface Circuit {
  readonly rule: string;
  readonly combo: string;
  readonly root: HexType;
  readonly level: number;
  readonly tiles: readonly CircuitTile[];
  readonly word: string;
}

/** A tile next to the circuit, for drawing what the circuit runs through. */
export interface NearTile { readonly id: string; readonly xform: Affine }

/** One edge on a supertile boundary: its ends and the level of the largest supertile it bounds. */
export interface LevelEdge { readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number; readonly level: number }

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
  readonly rule: string;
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
  const subset = [...s.rule].map(Number);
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

/** The circuit through a tile: every tile placed relative to the first, with the level of each crossing. */
export function circuitAt(rule: string, combo: string, hit: Hit): Circuit {
  const subset = [...rule].map(Number);
  const matching: Record<string, number> = Object.fromEntries(matchingByType(patternOf(subset, combo)));
  const w = walkStrand(subset, matching, { address: addressFromId(hit.root, hit.id), entry: hit.entry }, hit.length + 1);
  if (w.end !== 'circuit') throw new Error('the strand does not close');
  const world = { root: hit.root, level: hit.level, startId: hit.id };
  const toStart = inv(xformInRoot(world, hit.id));
  const tiles = w.states.map((st, i): CircuitTile => {
    const id = idOf(st.address);
    const nb = neighbourOf(st.address, w.exits[i]);
    return { id, type: st.address.leaf, entry: st.entry, exit: w.exits[i], xform: mul(toStart, xformInRoot(world, id)), exitLevel: nb.level - 1 };
  });
  return { rule, combo, root: hit.root, level: hit.level, tiles, word: turnWord(tiles.map((t) => t.xform)) };
}

/**
 * The tiles within `rings` steps of the circuit that are not on it, and every
 * edge of all of them that lies on a supertile boundary, once.
 */
export function surroundings(c: Circuit, rings: number): { near: NearTile[]; edges: LevelEdge[] } {
  const world = { root: c.root, level: c.level, startId: c.tiles[0].id };
  const toStart = inv(xformInRoot(world, world.startId));
  const all = new Map<string, { address: Address; xform: Affine }>();
  let front: Address[] = [];
  for (const t of c.tiles) {
    const address = addressFromId(c.root, t.id);
    all.set(t.id, { address, xform: t.xform });
    front.push(address);
  }
  const near: NearTile[] = [];
  for (let r = 0; r < rings; r++) {
    const next: Address[] = [];
    for (const a of front) {
      for (let e = 0; e < 6; e++) {
        const nb = neighbourOf(a, e);
        if (!nb.ok) continue;
        const id = idOf(nb.address);
        if (all.has(id)) continue;
        const xform = mul(toStart, xformInRoot(world, id));
        all.set(id, { address: nb.address, xform });
        near.push({ id, xform });
        next.push(nb.address);
      }
    }
    front = next;
  }
  const edges: LevelEdge[] = [];
  const seen = new Set<string>();
  for (const [id, t] of all) {
    for (let e = 0; e < 6; e++) {
      if (seen.has(`${id}/${e}`)) continue;
      const nb = neighbourOf(t.address, e);
      if (nb.ok) seen.add(`${idOf(nb.address)}/${nb.edge}`);
      const level = nb.ok ? nb.level - 1 : c.level;
      if (level < 1) continue;
      edges.push({ ...edgeEnds(t.xform, e), level });
    }
  }
  return { near, edges };
}

function edgeEnds(xform: Affine, e: number): { x1: number; y1: number; x2: number; y2: number } {
  const a = transPt(xform, HEX_OUTLINE[e]), b = transPt(xform, HEX_OUTLINE[(e + 1) % 6]);
  return { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
}
