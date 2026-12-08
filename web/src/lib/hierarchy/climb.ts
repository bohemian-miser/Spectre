/**
 * One level of the hierarchy at a time, read from the borders alone.
 *
 * A **line** of a level-k supertile of type T is one strand through it: a
 * pair of border positions joined by `mate`, named by the lower of the two
 * (`low`). A level-k supertile sits in slot s of a level-(k + 1) supertile
 * of type P (a **link**). Given the link, each of its lines is part of
 * exactly one line of the parent, or of a circuit that closes inside the
 * parent (`up`). Going the other way, a parent's line is a run of child
 * lines (`down`).
 *
 * Both read the parent's composition (`period.ts`, `compose`): its routes
 * list the child crossings each strand enters, and its circuits the child
 * crossings of each closed walk. On depoked borders a parent's line is made
 * of routes joined through turns its neighbours hold, and a route can be a
 * turn the parent gives up; it then lands in a line or circuit of a
 * neighbour across the edge, one landing per neighbour that can lie there
 * (`settle.ts`).
 */
import { HEX_TYPES, childType, type HexType } from '../../core';
import type { Composition } from '../../pages/period/period';
import type { Borders } from './borders';
import type { Landing } from './settle';

export type { Hop } from './settle';

/** A supertile is child `slot` of a supertile of type `parent`. */
export interface Link { readonly slot: number; readonly parent: HexType }

/** A type's children: slot and type, slots in order, the empty slot of a Gamma left out. */
export function slotsOf(type: HexType): { readonly slot: number; readonly type: HexType }[] {
  const out: { slot: number; type: HexType }[] = [];
  for (let slot = 0; slot < 8; slot++) {
    const t = childType(type, slot);
    if (t) out.push({ slot, type: t });
  }
  return out;
}

/** Every link a supertile of this type can have above it: parents in `HEX_TYPES` order, slots in order. */
export function parentsOf(type: HexType): Link[] {
  const out: Link[] = [];
  for (const parent of HEX_TYPES) for (const k of slotsOf(parent)) if (k.type === type) out.push({ slot: k.slot, parent });
  return out;
}

/** The name of the line through border position `pos`: the lower of its two ends. */
export function lowOf(borders: Borders, level: number, type: HexType, pos: number): number {
  return Math.min(pos, borders.state(level)[type].mate[pos]);
}

/** Every line of a level-`level` supertile of this type, by `low`, in order. */
export function linesOf(borders: Borders, level: number, type: HexType): number[] {
  const mate = borders.state(level)[type].mate;
  const out: number[] = [];
  for (let p = 0; p < mate.length; p++) if (mate[p] > p) out.push(p);
  return out;
}

/**
 * Where a child line lies a level up: a line (by its `low`) or circuit of a
 * supertile of `type`. That is the parent, or with `hops` a neighbour the
 * parent hands the line to.
 */
export type Up = Landing;

const KEY = 16777216;
interface Index { readonly route: Map<number, number>; readonly circuit: Map<number, number>; readonly from: Map<number, number> }
const indexes = new WeakMap<Composition, Index>();

function indexOf(c: Composition): Index {
  let ix = indexes.get(c);
  if (!ix) {
    ix = { route: new Map(), circuit: new Map(), from: new Map() };
    c.routes.forEach((r, i) => {
      ix!.from.set(r.from, i);
      ix!.from.set(r.to, i);
      for (const e of r.enters) ix!.route.set(e.slot * KEY + e.pos, i);
    });
    c.circuits.forEach((w, i) => { for (const e of w) ix!.circuit.set(e.slot * KEY + e.pos, i); });
    indexes.set(c, ix);
  }
  return ix;
}

/** Every place a level-`level` line of `type` can be a level up when the supertile sits in `link`: one, unless the parent hands it across an edge. */
export function ups(borders: Borders, level: number, type: HexType, pos: number, link: Link): Up[] {
  if (childType(link.parent, link.slot) !== type) throw new Error(`a ${type} is not child ${link.slot} of a ${link.parent}`);
  const comp = borders.composition(level, link.parent);
  const ix = indexOf(comp);
  const a = link.slot * KEY + pos, b = link.slot * KEY + borders.state(level)[type].mate[pos];
  const circuit = ix.circuit.get(a) ?? ix.circuit.get(b);
  if (circuit !== undefined) return [{ closes: true, type: link.parent, circuit, hops: [] }];
  const route = ix.route.get(a) ?? ix.route.get(b);
  if (route === undefined) throw new Error('a child line is on no strand of its parent');
  return borders.settle(level).land(link.parent, comp.routes[route].from);
}

/** The line or circuit of the level-(level + 1) parent that a level-`level` line of `type` is part of, when the supertile sits in `link`; on depoked borders, where that is one place. */
export function up(borders: Borders, level: number, type: HexType, pos: number, link: Link): Up {
  const u = ups(borders, level, type, pos, link);
  if (u.length !== 1) throw new Error(`a line handed across an edge lands in ${u.length} places`);
  return u[0];
}

/** A child line on a parent's strand or circuit: its slot and type, and the child border positions it is entered and left by. */
export interface Piece { readonly slot: number; readonly type: HexType; readonly p: number; readonly q: number }

function piecesOf(borders: Borders, level: number, parent: HexType, enters: Composition['routes'][number]['enters']): Piece[] {
  const state = borders.state(level);
  return enters.map((e) => {
    const type = childType(parent, e.slot) as HexType;
    return { slot: e.slot, type, p: e.pos, q: state[type].mate[e.pos] };
  });
}

/** The child lines of a run of composed routes, each walked from its `from` end. */
function routePieces(borders: Borders, level: number, parent: HexType, routes: readonly { from: number; to: number }[]): Piece[] {
  const comp = borders.composition(level, parent);
  const ix = indexOf(comp);
  return routes.flatMap(({ from }) => {
    const r = comp.routes[ix.from.get(from)!];
    const pieces = piecesOf(borders, level, parent, r.enters);
    return from === r.from ? pieces : pieces.reverse().map((x) => ({ slot: x.slot, type: x.type, p: x.q, q: x.p }));
  });
}

/**
 * The child lines making up a level-(level + 1) parent's line, walked from
 * its border position `pos`. On depoked borders, the parent's own children's
 * lines only: the turns of neighbours it takes in are left out.
 */
export function down(borders: Borders, level: number, parent: HexType, pos: number): Piece[] {
  if (pos < 0 || pos >= borders.state(level + 1)[parent].mate.length) throw new Error(`no line of a level-${level + 1} ${parent} starts at ${pos}`);
  return routePieces(borders, level, parent, borders.settle(level).routes(parent, pos));
}

/** The child lines of circuit `circuit` closed inside a level-(level + 1) parent, once round. */
export function circuitPieces(borders: Borders, level: number, parent: HexType, circuit: number): Piece[] {
  const comp = borders.composition(level, parent);
  if (circuit < comp.circuits.length) return piecesOf(borders, level, parent, comp.circuits[circuit]);
  return routePieces(borders, level, parent, borders.settle(level).circuitRoutes(parent, circuit));
}

/** A line of a metatile met as a piece, and how many times. */
export interface PieceCount { readonly type: HexType; readonly low: number; readonly count: bigint }

/**
 * The lines a level-`level` line is made of at each level below it, down
 * to the tiles: `down` taken level by level from the top. By level, then by
 * `type|low`: each line met and how many pieces are that line.
 */
export function piecesBelow(borders: Borders, level: number, type: HexType, pos: number): Map<number, Map<string, PieceCount>> {
  const out = new Map<number, Map<string, PieceCount>>();
  let at = new Map<string, PieceCount>([[`${type}|${pos}`, { type, low: Math.min(pos, borders.state(level)[type].mate[pos]), count: 1n }]]);
  for (let l = level - 1; l >= 0; l--) {
    const next = new Map<string, PieceCount>();
    for (const x of at.values()) {
      for (const p of down(borders, l, x.type, x.low)) {
        const low = Math.min(p.p, p.q), key = `${p.type}|${low}`;
        next.set(key, { type: p.type, low, count: (next.get(key)?.count ?? 0n) + x.count });
      }
    }
    out.set(l, next);
    at = next;
  }
  return out;
}
