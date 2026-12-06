/**
 * Strands across walls: level-n supertiles glued edge to edge, as in a
 * tiling with an infinite seam, and the strands that run through more than
 * one of them.
 *
 * A patch is a few level-n supertiles (`pieces`) and the pairs of their
 * edges glued together (`welds`). Glued edges meet crossing for crossing in
 * reverse order, as a parent's children do (`period.ts`, `compose`). A
 * strand is walked arc by arc through the pieces' tables; it is a **closed
 * walk** when it comes back to where it started, and **open** when it leaves
 * the patch by an edge glued to nothing. A closed walk that uses two pieces
 * or more **straddles** a wall: no single piece holds it.
 *
 * A walk's word is the tile word of `foundations.ts` (`wordCodes`): per tile
 * its type, entry place and exit place, so a straddling circuit can be
 * looked up among the circuits born inside single supertiles by `wordKeyOf`.
 */
import { leafOrder } from '../../core';
import { wordKeyOf } from '../foundations/foundations';
import type { CircuitShapes } from '../shapes/circuitShapes';

const TYPES = leafOrder('hex') as readonly string[];
const TYPE_INDEX = new Map(TYPES.map((t, i) => [t, i]));

export interface Weld {
  readonly a: number;
  readonly ea: number;
  readonly b: number;
  readonly eb: number;
}

export interface Patch {
  readonly level: number;
  readonly pieces: readonly string[];
  readonly welds: readonly Weld[];
}

/** A crossing of a piece: the piece and the place (a place of its level's table). */
export interface Cross {
  readonly piece: number;
  readonly place: number;
}

export interface PatchWalks {
  /** Closed walks: the crossings entered, in order. */
  readonly closed: readonly (readonly Cross[])[];
  /** Open strands through the patch: the crossings entered, from an outer crossing to another. */
  readonly open: readonly (readonly Cross[])[];
}

const key = (c: Cross): number => c.piece * 2 ** 26 + c.place;

/** The crossings of each weld, paired. Throws when two glued edges carry different numbers of crossings. */
export function weldMap(cs: CircuitShapes, p: Patch): Map<number, Cross> {
  const across = new Map<number, Cross>();
  for (const w of p.welds) {
    const A = cs.border(p.level, p.pieces[w.a])[w.ea];
    const B = cs.border(p.level, p.pieces[w.b])[w.eb];
    if (A.length !== B.length) throw new Error(`weld ${p.pieces[w.a]}.${w.ea} | ${p.pieces[w.b]}.${w.eb}: ${A.length} crossings against ${B.length}`);
    for (let i = 0; i < A.length; i++) {
      const x = { piece: w.a, place: A[i] }, y = { piece: w.b, place: B[A.length - 1 - i] };
      if (across.has(key(x)) || across.has(key(y))) throw new Error('a crossing welded twice');
      across.set(key(x), y);
      across.set(key(y), x);
    }
  }
  return across;
}

/** Every strand of the patch that enters a weld: closed walks and open strands. */
export function walkPatch(cs: CircuitShapes, p: Patch): PatchWalks {
  const across = weldMap(cs, p);
  const mate = (c: Cross): Cross => ({ piece: c.piece, place: cs.levels[p.level][p.pieces[c.piece]].mate(c.place) });
  const seen = new Set<number>();
  const closed: Cross[][] = [];
  const open: Cross[][] = [];
  // open strands first, from their outer ends
  for (let i = 0; i < p.pieces.length; i++) {
    const T = cs.levels[p.level][p.pieces[i]];
    for (const k of T.crossings()) {
      const start = { piece: i, place: k };
      if (across.has(key(start)) || seen.has(key(start))) continue;
      const walk: Cross[] = [];
      let c: Cross = start;
      let crossed = false;
      for (;;) {
        seen.add(key(c));
        walk.push(c);
        const out = mate(c);
        seen.add(key(out));
        const nx = across.get(key(out));
        if (!nx) break;
        crossed = true;
        c = nx;
      }
      if (crossed) open.push(walk);
    }
  }
  for (const [k0, first] of across) {
    if (seen.has(k0)) continue;
    void first;
    const piece = Math.floor(k0 / 2 ** 26);
    const start = { piece, place: k0 - piece * 2 ** 26 };
    const walk: Cross[] = [];
    let c: Cross = start;
    do {
      seen.add(key(c));
      walk.push(c);
      const out = mate(c);
      seen.add(key(out));
      c = across.get(key(out))!;
    } while (key(c) !== k0);
    closed.push(walk);
  }
  return { closed, open };
}

/** Pieces a walk runs through. */
export const piecesOf = (w: readonly Cross[]): number[] => [...new Set(w.map((c) => c.piece))].sort((x, y) => x - y);

/** Tiles of an arc of a level-n `type` entered at `place`. */
export function arcLength(cs: CircuitShapes, n: number, type: string, place: number): number {
  return cs.levels[n][type].len(place);
}

/** Tiles of a walk. */
export const walkLength = (cs: CircuitShapes, p: Patch, w: readonly Cross[]): number =>
  w.reduce((a, c) => a + arcLength(cs, p.level, p.pieces[c.piece], c.place), 0);

/** The tile codes of an arc of a level-n `type` entered at `place`, appended to `out` from `at`; returns the next index. */
function arcCodes(cs: CircuitShapes, n: number, type: string, place: number, out: Int32Array, at: number): number {
  if (n === 0) {
    out[at] = TYPE_INDEX.get(type)! * 64 + place * 8 + cs.levels[0][type].mate(place);
    return at + 1;
  }
  let i = at;
  for (const e of cs.enters(n, type, place)) i = arcCodes(cs, n - 1, e.type, e.k, out, i);
  return i;
}

/** A walk's tile word, as `foundations.ts` `wordCodes` reads a born circuit. */
export function walkCodes(cs: CircuitShapes, p: Patch, w: readonly Cross[]): Int32Array {
  const out = new Int32Array(walkLength(cs, p, w));
  let at = 0;
  for (const c of w) at = arcCodes(cs, p.level, p.pieces[c.piece], c.place, out, at);
  if (at !== out.length) throw new Error(`a walk of ${out.length} tiles read ${at}`);
  return out;
}

export const walkKey = (cs: CircuitShapes, p: Patch, w: readonly Cross[]): string => wordKeyOf(walkCodes(cs, p, w));
