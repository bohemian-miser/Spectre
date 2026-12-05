/**
 * A crossing map phi from level f to level f + 2 under which every arc of
 * every type at level f is walked again at level f + 2.
 *
 * The level-k system is the hexagon tiling with each type carrying its
 * level-k border (`period.ts`): crossings on its six edges and the mate of
 * each. phi sends crossing i of edge j of a T at level f to a crossing
 * phi(T, j)[i] of edge j of a T at level f + 2. It is a **simulation** when
 *
 *  (G) it agrees across every adjacency: where edge j of a T meets edge jj of
 *      a U, phi(T, j)[i] = M - 1 - phi(U, jj)[m - 1 - i] (m, M the crossings
 *      of that edge at f and f + 2), so phi is a map of points on edges;
 *  (A) for every type T and arc p -> q of its level-f border, the level-(f+2)
 *      strand entering a T at phi(p) leaves it at phi(q), and every time
 *      before that it leaves the T, the neighbour across that edge sends it
 *      straight back through the same edge (a poke), whatever type of
 *      neighbour can be there.
 *
 * `solve` finds every phi satisfying (G) and (A) by propagation: a value of
 * phi on one crossing forces it along the arc through it, so each component
 * of crossings has one free choice.
 */
import { HEX_TYPES, addressFromId, childType, edgeParts, idOf, neighbourOf, type HexType } from '../../core';
import type { Border, State } from '../period/period';
import { neighboursByEdge } from './adjacency';

export interface EdgeRef { readonly T: HexType; readonly j: number }

/** Border position of crossing i on edge j, and back. */
const OFFSETS = new WeakMap<Border, number[]>();
export function offsets(b: Border): number[] {
  let o = OFFSETS.get(b);
  if (!o) {
    o = [0];
    for (const m of b.perEdge) o.push(o[o.length - 1] + m);
    OFFSETS.set(b, o);
  }
  return o;
}
export function edgeOfPos(o: readonly number[], p: number): { j: number; i: number } {
  let j = 0;
  while (p >= o[j + 1]) j++;
  return { j, i: p - o[j] };
}

export type Phi = Map<string, Int32Array>; // `${T}.${j}` -> crossing at f + 2 per crossing at f

export interface WalkResult {
  readonly ok: boolean;
  /** The crossing (edge, index) it leaves by for good, if every earlier exit was a poke. */
  readonly exit?: { j: number; i: number };
  readonly pokes: number;
  /** The neighbour types disagreed on a poke, or one sent the strand on. */
  readonly why?: string;
}

/**
 * The level-(f+2) strand entering a T at (j, i): follow the T's mate; on
 * leaving, ask every possible neighbour across that edge; if all send it
 * straight back, carry on; stop at `target` or when a neighbour does not
 * send it back. With `target` unset, stop at the first exit not poked back
 * by every neighbour.
 */
export function walkUp(
  hi: State,
  nb: Map<string, { U: HexType; jj: number }[]>,
  T: HexType,
  j: number,
  i: number,
  target?: { j: number; i: number },
): WalkResult {
  const b = hi[T];
  const o = offsets(b);
  let pos = o[j] + i;
  let pokes = 0;
  for (let guard = 0; guard < 100000; guard++) {
    const out = edgeOfPos(o, b.mate[pos]);
    if (target && out.j === target.j && out.i === target.i) return { ok: true, exit: out, pokes };
    const m = b.perEdge[out.j];
    const backs = new Set<number>();
    let leaves = false;
    for (const { U, jj } of nb.get(`${T}.${out.j}`) ?? []) {
      const ub = hi[U];
      const uo = offsets(ub);
      const enter = uo[jj] + (m - 1 - out.i);
      const ret = edgeOfPos(uo, ub.mate[enter]);
      if (ret.j !== jj) leaves = true;
      else backs.add(m - 1 - ret.i);
    }
    if (leaves && backs.size === 0) return target ? { ok: false, pokes, why: 'left early' } : { ok: true, exit: out, pokes };
    if (leaves || backs.size !== 1) return { ok: false, pokes, why: 'neighbours disagree' };
    pos = o[out.j] + [...backs][0];
    pokes++;
  }
  return { ok: false, pokes, why: 'no end' };
}

/** Union-find over (T, j) edges with a reversal bit, from the adjacencies. */
export function edgeClasses(lo: State, hi: State, nb: Map<string, { U: HexType; jj: number }[]>) {
  const parent = new Map<string, string>();
  const flip = new Map<string, number>();
  const find = (k: string): [string, number] => {
    let f = 0;
    let x = k;
    while (parent.get(x) !== x) {
      f ^= flip.get(x)!;
      x = parent.get(x)!;
    }
    return [x, f];
  };
  for (const T of HEX_TYPES) for (let j = 0; j < 6; j++) {
    parent.set(`${T}.${j}`, `${T}.${j}`);
    flip.set(`${T}.${j}`, 0);
  }
  const selfFlip = new Set<string>();
  for (const T of HEX_TYPES) for (let j = 0; j < 6; j++) {
    for (const { U, jj } of nb.get(`${T}.${j}`) ?? []) {
      if (lo[T].perEdge[j] !== lo[U].perEdge[jj] || hi[T].perEdge[j] !== hi[U].perEdge[jj]) throw new Error('meeting edges differ in crossings');
      const [a, fa] = find(`${T}.${j}`);
      const [b, fb] = find(`${U}.${jj}`);
      if (a === b) {
        if ((fa ^ fb) === 0) selfFlip.add(a);
      } else {
        parent.set(a, b);
        flip.set(a, fa ^ fb ^ 1);
      }
    }
  }
  return { find, selfFlip: new Set([...selfFlip].map((x) => find(x)[0])) };
}

export interface Solution { readonly phi: Phi; readonly pokes: number }

/**
 * Every simulation phi from level `lo` to level `hi` (both borders of every
 * type), up to `cap` solutions. `requireAll`: every arc must pass (A); a
 * value that fails any arc is rejected.
 */
export function solve(lo: State, hi: State, cap = 4): { solutions: Solution[]; components: number; tried: number } {
  const nb = neighboursByEdge();
  const { find, selfFlip } = edgeClasses(lo, hi, nb);
  // value store per class representative
  const store = new Map<string, Int32Array>();
  const repOf = (T: HexType, j: number) => find(`${T}.${j}`);
  for (const T of HEX_TYPES) for (let j = 0; j < 6; j++) {
    const [r] = repOf(T, j);
    if (!store.has(r)) store.set(r, new Int32Array(lo[T].perEdge[j]).fill(-1));
  }
  const get = (s: Map<string, Int32Array>, T: HexType, j: number, i: number): number => {
    const [r, f] = repOf(T, j);
    const m = lo[T].perEdge[j], M = hi[T].perEdge[j];
    const v = s.get(r)![f ? m - 1 - i : i];
    return v < 0 ? -1 : f ? M - 1 - v : v;
  };
  // set; returns false on conflict
  const set = (s: Map<string, Int32Array>, T: HexType, j: number, i: number, v: number): boolean | 'new' => {
    const [r, f] = repOf(T, j);
    const m = lo[T].perEdge[j], M = hi[T].perEdge[j];
    const arr = s.get(r)!;
    const ii = f ? m - 1 - i : i, vv = f ? M - 1 - v : v;
    if (arr[ii] >= 0) return arr[ii] === vv;
    arr[ii] = vv;
    if (selfFlip.has(r)) {
      const jj = m - 1 - ii, w = M - 1 - vv;
      if (arr[jj] >= 0 && arr[jj] !== w) return false;
      arr[jj] = w;
    }
    return 'new';
  };
  const clone = (s: Map<string, Int32Array>) => new Map([...s].map(([k, v]) => [k, v.slice()]));
  const propagate = (s: Map<string, Int32Array>): number | false => {
    let pokes = 0;
    for (let changed = true; changed;) {
      changed = false;
      pokes = 0;
      for (const T of HEX_TYPES) {
        const b = lo[T], o = offsets(b);
        for (let p = 0; p < b.mate.length; p++) {
          const q = b.mate[p];
          const P = edgeOfPos(o, p), Q = edgeOfPos(o, q);
          const vp = get(s, T, P.j, P.i);
          if (vp < 0) continue;
          const w = walkUp(hi, nb, T, P.j, vp);
          if (!w.ok || !w.exit || w.exit.j !== Q.j) return false;
          pokes += w.pokes;
          const r = set(s, T, Q.j, Q.i, w.exit.i);
          if (r === false) return false;
          if (r === 'new') changed = true;
        }
      }
    }
    return pokes;
  };
  const solutions: Solution[] = [];
  let tried = 0;
  let components = 0;
  const firstFree = (s: Map<string, Int32Array>): { T: HexType; j: number; i: number } | null => {
    for (const T of HEX_TYPES) for (let j = 0; j < 6; j++) for (let i = 0; i < lo[T].perEdge[j]; i++) if (get(s, T, j, i) < 0) return { T, j, i };
    return null;
  };
  const rec = (s: Map<string, Int32Array>, depth: number): void => {
    if (solutions.length >= cap) return;
    const free = firstFree(s);
    if (!free) {
      const pokes = propagate(s);
      if (pokes === false) return;
      const phi: Phi = new Map();
      for (const T of HEX_TYPES) for (let j = 0; j < 6; j++) phi.set(`${T}.${j}`, Int32Array.from({ length: lo[T].perEdge[j] }, (_, i) => get(s, T, j, i)));
      solutions.push({ phi, pokes });
      return;
    }
    components = Math.max(components, depth + 1);
    for (let v = 0; v < hi[free.T].perEdge[free.j]; v++) {
      tried++;
      const t = clone(s);
      if (set(t, free.T, free.j, free.i, v) === false) continue;
      if (propagate(t) === false) continue;
      rec(t, depth + 1);
      if (solutions.length >= cap) return;
    }
  };
  rec(store, 0);
  return { solutions, components, tried };
}

/**
 * Every crossing of edge q.j the level-(f+2) strand entering a T at (j, i)
 * may stop at: the exits through edge `toEdge` met before (and including)
 * the first exit that some neighbour does not poke straight back. Every exit
 * before a stop is a poke that every possible neighbour returns the same way.
 */
export function stops(hi: State, nb: Map<string, { U: HexType; jj: number }[]>, T: HexType, j: number, i: number, toEdge: number): { at: number; pokes: number }[] {
  const b = hi[T];
  const o = offsets(b);
  let pos = o[j] + i;
  const out: { at: number; pokes: number }[] = [];
  for (let pokes = 0; pokes < 100000; pokes++) {
    const x = edgeOfPos(o, b.mate[pos]);
    if (x.j === toEdge) out.push({ at: x.i, pokes });
    const m = b.perEdge[x.j];
    const backs = new Set<number>();
    let leaves = false;
    for (const { U, jj } of nb.get(`${T}.${x.j}`) ?? []) {
      const ub = hi[U], uo = offsets(ub);
      const ret = edgeOfPos(uo, ub.mate[uo[jj] + (m - 1 - x.i)]);
      if (ret.j !== jj) leaves = true;
      else backs.add(m - 1 - ret.i);
    }
    if (leaves || backs.size !== 1) return out;
    pos = o[x.j] + [...backs][0];
  }
  return out;
}

/** The neighbour across each edge of one piece, or null where it is unknown. */
export type Context = readonly ({ readonly U: HexType; readonly jj: number } | null)[];

/**
 * As `stops`, with the neighbours given: the level-(f+2) strand entering a T
 * at (j, i) may stop at any exit through `toEdge` met before the first exit
 * the neighbour there does not poke straight back; an exit through an edge
 * with no known neighbour ends the walk.
 */
export function stopsIn(hi: State, ctx: Context, T: HexType, j: number, i: number, toEdge: number): { at: number; pokes: number }[] {
  const b = hi[T];
  const o = offsets(b);
  let pos = o[j] + i;
  const out: { at: number; pokes: number }[] = [];
  for (let pokes = 0; pokes < 100000; pokes++) {
    const x = edgeOfPos(o, b.mate[pos]);
    if (x.j === toEdge) out.push({ at: x.i, pokes });
    const n = ctx[x.j];
    if (!n) return out;
    const m = b.perEdge[x.j];
    const ub = hi[n.U], uo = offsets(ub);
    const ret = edgeOfPos(uo, ub.mate[uo[n.jj] + (m - 1 - x.i)]);
    if (ret.j !== n.jj) return out;
    pos = o[x.j] + (m - 1 - ret.i);
  }
  return out;
}

/** A piece of the tiling: a level-k supertile as an address (its slot path from a top supertile), with its neighbours found on demand. */
export class PieceGraph {
  private readonly nbs = new Map<string, ({ id: string; type: HexType; jj: number } | null)[]>();
  constructor(readonly root: HexType) {}
  typeOf(id: string): HexType {
    return addressFromId(this.root, id).leaf;
  }
  neighbours(id: string): ({ id: string; type: HexType; jj: number } | null)[] {
    let n = this.nbs.get(id);
    if (!n) {
      const a = addressFromId(this.root, id);
      n = [0, 1, 2, 3, 4, 5].map((j) => {
        const x = neighbourOf(a, j);
        return x.ok ? { id: idOf(x.address), type: x.address.leaf, jj: x.edge } : null;
      });
      if (this.nbs.size > 300000) this.nbs.clear();
      this.nbs.set(id, n);
    }
    return n;
  }
}

/**
 * Every crossing of edge `toEdge` of piece X at which the level-(f+2)
 * strand, entering X at crossing (j, i), leaves X while its walk, read as a
 * path of pieces with backtracks cancelled, is back at X alone. The walk is
 * cut where that path gets more than `depth` pieces past X, or leaves the
 * top supertile. `excursion` is the largest depth reached before each stop.
 */
export function stopsOnGraph(hi: State, g: PieceGraph, X: string, j: number, i: number, toEdge: number, depth: number, maxSteps = 200000): { at: number; steps: number }[] {
  const out: { at: number; steps: number }[] = [];
  const stack: string[] = [X];
  let cur = X;
  let T = g.typeOf(X);
  let pos = offsets(hi[T])[j] + i;
  const start = pos;
  for (let steps = 0; steps < maxSteps; steps++) {
    if (steps > 0 && cur === X && pos === start) return out;
    const b = hi[T], o = offsets(b);
    const x = edgeOfPos(o, b.mate[pos]);
    if (cur === X && stack.length === 1 && x.j === toEdge) out.push({ at: x.i, steps });
    const n = g.neighbours(cur)[x.j];
    if (!n) return out;
    if (stack.length >= 2 && stack[stack.length - 2] === n.id) stack.pop();
    else stack.push(n.id);
    if (stack.length - 1 > depth) return out;
    const m = b.perEdge[x.j];
    cur = n.id;
    T = n.type;
    pos = offsets(hi[T])[n.jj] + (m - 1 - x.i);
    if (stack.length === 1 && cur !== X) return out;
  }
  return out;
}

/**
 * A place for a supertile of type T two levels down inside a bigger one,
 * with none of its edges on the bigger one's border, so that walks may leave
 * it: [grandparent type, slot in it, slot in the parent]. Null if T is never
 * buried two levels down.
 */
export function burial(T: HexType): { top: HexType; prefix: number[] } | null {
  const onBorder = (P: HexType, s: number, edges: number[]): number[] =>
    [0, 1, 2, 3, 4, 5].filter((j) => edgeParts(P, j).some((p) => p.s === s && edges.includes(p.e)));
  for (const P2 of HEX_TYPES) for (let s2 = 0; s2 < 8; s2++) {
    const P = childType(P2, s2);
    if (!P) continue;
    for (let s = 0; s < 8; s++) {
      if (childType(P, s) !== T) continue;
      if (onBorder(P2, s2, onBorder(P, s, [0, 1, 2, 3, 4, 5])).length === 0) return { top: P2, prefix: [s2, s] };
    }
  }
  return null;
}
