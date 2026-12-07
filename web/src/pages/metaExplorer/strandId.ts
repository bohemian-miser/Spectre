/**
 * Which strand a metatile line belongs to, found by climbing: the line is
 * part of one line of its parent, that of one line of the grandparent, and
 * so on until an ancestor holds the whole strand as a circuit. A strand that
 * never closes (or not within `climb` levels) is reported open.
 *
 * Each level climbed needs that level's borders. Where the borders grow with
 * the level (rule 023468 has about 5,800 crossings a supertile at level 6)
 * keep `climb` small.
 */
import type { HexType } from '../../core';
import type { Composition } from '../period/period';
import { linkOf, nodeKey, parentOf, type Chain, type Node } from './address';
import type { Borders } from './borders';

export type StrandId =
  /** A circuit: the level and type of the supertile it closes in, and which of that supertile's circuits it is. */
  | { readonly closed: true; readonly level: number; readonly type: HexType; readonly circuit: number; readonly in: string }
  /** Still crossing the border `climb` levels up: the supertile reached and the border position there. */
  | { readonly closed: false; readonly level: number; readonly in: string; readonly pos: number };

interface Index { readonly route: Map<number, number>; readonly circuit: Map<number, number> }
const indexes = new WeakMap<Composition, Index>();

function indexOf(c: Composition): Index {
  let ix = indexes.get(c);
  if (!ix) {
    ix = { route: new Map(), circuit: new Map() };
    c.routes.forEach((r, i) => { for (const e of r.enters) ix!.route.set(e.slot * 16777216 + e.pos, i); });
    c.circuits.forEach((w, i) => { for (const e of w) ix!.circuit.set(e.slot * 16777216 + e.pos, i); });
    indexes.set(c, ix);
  }
  return ix;
}

/** The strand through border position `pos` of a level-`level` node. */
export function strandId(chain: Chain, borders: Borders, level: number, node: Node, pos: number, climb = 2): StrandId {
  let n = node, p = pos, l = level;
  for (let i = 0; i < climb; i++, l++) {
    const parent = parentOf(chain, l, n);
    const slot = linkOf(chain, l, n).slot;
    const comp = borders.composition(l, parent.type);
    const ix = indexOf(comp);
    const mate = borders.state(l)[n.type].mate[p];
    const a = slot * 16777216 + p, b = slot * 16777216 + mate;
    const circuit = ix.circuit.get(a) ?? ix.circuit.get(b);
    if (circuit !== undefined) return { closed: true, level: l + 1, type: parent.type, circuit, in: nodeKey(parent) };
    const route = ix.route.get(a) ?? ix.route.get(b);
    if (route === undefined) throw new Error('a border position is on no strand of its parent');
    p = comp.routes[route].from;
    n = parent;
  }
  return { closed: false, level: l, in: nodeKey(n), pos: Math.min(p, borders.state(l)[n.type].mate[p]) };
}
