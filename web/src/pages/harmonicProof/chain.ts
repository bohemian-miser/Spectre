/**
 * A chain carried up by the crossing map phi, without building the levels it
 * closes at.
 *
 * A circuit A born in a level-n T is given by its raw visits at level f
 * (pieces of that T, by slot path). Its image B = phi(A) is the strand of the
 * level-(f+2) system on the same pieces (each piece now standing for its
 * level-(f+2) namesake in a level-(n+2) T) through phi of A's first
 * crossing. B's raw visits at level f are its level-(f+2) visits taken two
 * levels down, in pieces whose paths are two slots longer: the input for the
 * next step. Lengths are chords, summed from the borders.
 */
import type { HexType } from '../../core';
import type { State } from '../period/period';
import { edgeOfPos, offsets, PieceGraph } from './simulation';
import { Unfolder, type RawVisit } from './unfold';

export type PhiLookup = (T: HexType, j: number, i: number) => number | undefined;

export interface Walk {
  readonly visits: RawVisit[];
  readonly closed: boolean;
  readonly why?: string;
}

/** The strand of the level-`hiLevel` system on the pieces of `g`, from crossing (j, i) of piece `start`, until it comes back. */
export function walkPieces(states: readonly State[], hiLevel: number, g: PieceGraph, start: string, j: number, i: number, maxSteps = 5e7): Walk {
  const hi = states[hiLevel];
  const visits: RawVisit[] = [];
  let cur = start;
  let T = g.typeOf(start);
  const startPos = offsets(hi[T])[j] + i;
  let pos = startPos;
  for (let s = 0; s < maxSteps; s++) {
    const b = hi[T], o = offsets(b);
    const exit = b.mate[pos];
    visits.push({ path: cur === '' ? [] : cur.split('.').map(Number), type: T, enter: pos, exit });
    const x = edgeOfPos(o, exit);
    const n = g.neighbours(cur)[x.j];
    if (!n) return { visits, closed: false, why: `left the top supertile at ${cur}` };
    const m = b.perEdge[x.j];
    cur = n.id;
    T = n.type;
    pos = offsets(hi[T])[n.jj] + (m - 1 - x.i);
    if (cur === start && pos === startPos) return { visits, closed: true };
  }
  return { visits, closed: false, why: 'step cap' };
}

/** Raw visits two levels down: each level-(lo+2) visit's passes through its children's children. */
export function twoDown(u: Unfolder, lo: number, visits: readonly RawVisit[]): RawVisit[] {
  const out: RawVisit[] = [];
  for (const v of visits) {
    for (const [s1, e1, x1] of u.childPasses(lo + 2, v.type, v.enter)) {
      const t1 = u.comp(lo + 2, v.type).kids.find((k) => k.slot === s1)!.type;
      for (const [s2, e2, x2] of u.childPasses(lo + 1, t1, e1)) {
        const t2 = u.comp(lo + 1, t1).kids.find((k) => k.slot === s2)!.type;
        out.push({ path: [...v.path, s1, s2], type: t2, enter: e2, exit: x2 });
      }
      void x1;
    }
  }
  return out;
}

export interface Step {
  readonly length: number;
  /** B's raw visits at level f + 2 (the walk) and at level f (for the next step). */
  readonly hiVisits: number;
  readonly loVisits: RawVisit[];
  readonly closed: boolean;
  readonly why?: string;
}

/** phi(A) from A's raw level-f visits: its length and its own raw level-f visits. */
export function harmonicStep(states: readonly State[], u: Unfolder, f: number, g: PieceGraph, A: readonly RawVisit[], phi: PhiLookup): Step {
  const lo = states[f];
  const first = A[0];
  const e = edgeOfPos(offsets(lo[first.type]), first.enter);
  const v = phi(first.type, e.j, e.i);
  if (v === undefined) return { length: 0, hiVisits: 0, loVisits: [], closed: false, why: `phi undefined at ${first.type}.${e.j}.${e.i}` };
  const w = walkPieces(states, f + 2, g, first.path.join('.'), e.j, v);
  if (!w.closed) return { length: 0, hiVisits: w.visits.length, loVisits: [], closed: false, why: w.why };
  const hi = states[f + 2];
  const length = w.visits.reduce((a, x) => a + hi[x.type].chords[x.enter], 0);
  return { length, hiVisits: w.visits.length, loVisits: twoDown(u, f, w.visits), closed: true };
}
