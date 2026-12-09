/**
 * Whether a line closes, over every chain of links above it at once.
 *
 * Once the borders repeat (level s + p has the borders of level s), `up` at
 * level l depends only on which border set level l has, so the graph of
 * `graph.ts` folds onto a finite one: its nodes are (border set, type, line)
 * and each link is an edge to a node of the next border set, or a closing.
 * On that graph, for every line:
 *
 *  - **closes on every chain**: no path avoids closing for ever. Every node
 *    has finitely many edges, so then every path closes within some number
 *    of levels, `within`.
 *  - **closes on no chain**: no path reaches a closing.
 *  - **depends on the chain**: some path closes and some path never does; an
 *    endless one is given as `escape`, ways up that end in a cycle.
 *
 * On depoked borders an edge can hand the line to a neighbour (`graph.ts`,
 * `stepsUp`), and the graph takes every neighbour that can lie across the
 * edge, whichever chain is above. So it has every path a chain can give, and
 * maybe more: `always` and `never` hold for every chain, and `depends`
 * means some path of the graph closes and some does not.
 *
 * An edge is **carried** when it has no hop and the parent's line is the
 * one child line alone (`down` gives one piece): the stretch of strand is
 * the same a level up. Otherwise it is **growing** (docs/research/FORMAL.md,
 * §5). A cycle of carried edges is a line handed up unchanged for ever and
 * says nothing about infinite strands (Gap 6), so a `depends` line is marked
 * `growing` only when a non-closing path from it reaches a cycle with a
 * growing edge, and `cycles` says whether the graph has such a cycle at all,
 * and one with no hops.
 */
import { HEX_TYPES, type HexType } from '../../core';
import type { Borders } from './borders';
import { down, linesOf } from './climb';
import { stepsUp, type Step } from './graph';

export type Fate =
  | { readonly kind: 'always'; readonly within: number }
  | { readonly kind: 'never' }
  | { readonly kind: 'depends'; readonly escape: { readonly prefix: readonly Step[]; readonly cycle: readonly Step[] }; readonly growing: boolean };

interface Out { readonly step: Step; readonly to: number; readonly growing: boolean }

/** An edge of the folded graph, from a line of a level-`level` supertile; `to` null for a closing. */
export interface FateEdge { readonly level: number; readonly type: HexType; readonly low: number; readonly to: { readonly type: HexType; readonly low: number } | null; readonly growing: boolean; readonly hops: number }

export class Fates {
  /** By border set: the level it first occurs at. */
  private readonly levelOf: number[] = [];
  /** By border set: the border set of the level above. */
  private readonly nextOf: number[] = [];
  private readonly ids = new Map<string, number>();
  private readonly nodes: { set: number; type: HexType; low: number }[] = [];
  /** By node: its edges; `to` −1 is a closing. */
  private readonly out: Out[][] = [];
  private readonly canClose: boolean[];
  /** By node: levels within which every path closes, or −1 if some path never does. */
  private readonly within: number[];
  /** By node: a non-closing path from it reaches a cycle with a growing edge. */
  private readonly toGrowing: boolean[];
  private readonly growingCycle: boolean;
  private readonly hopFreeGrowingCycle: boolean;

  /** Null when the borders have not repeated within the levels built so far. */
  static of(borders: Borders): Fates | null {
    const r = borders.repeat();
    return r ? new Fates(borders, r.start + r.length) : null;
  }

  private constructor(private readonly borders: Borders, built: number) {
    for (let l = 0; l <= built; l++) {
      const d = borders.id(l);
      if (this.levelOf[d] === undefined) this.levelOf[d] = l;
      if (l > 0 && this.nextOf[borders.id(l - 1)] === undefined) this.nextOf[borders.id(l - 1)] = d;
    }
    for (let d = 0; d < this.levelOf.length; d++) for (const T of HEX_TYPES) for (const low of linesOf(borders, this.levelOf[d], T)) this.node(d, T, low);
    for (let n = 0; n < this.nodes.length; n++) {
      const { set, type, low } = this.nodes[n];
      const level = this.levelOf[set];
      this.out[n] = stepsUp(borders, level, type, low).map(({ step, to }) => to.closes
        ? { step, to: -1, growing: true }
        : { step, to: this.node(this.nextOf[set], to.type, to.low), growing: step.hops.length > 0 || down(borders, level, to.type, to.low).length !== 1 });
    }
    const N = this.nodes.length;
    const into: number[][] = Array.from({ length: N }, () => []);
    for (let n = 0; n < N; n++) for (const e of this.out[n]) if (e.to >= 0) into[e.to].push(n);
    // reaches a closing: back from every node with a closing edge
    this.canClose = new Array<boolean>(N).fill(false);
    const queue: number[] = [];
    for (let n = 0; n < N; n++) if (this.out[n].some((e) => e.to < 0)) { this.canClose[n] = true; queue.push(n); }
    while (queue.length) for (const m of into[queue.pop()!]) if (!this.canClose[m]) { this.canClose[m] = true; queue.push(m); }
    // closes on every path: a node all of whose edges close or lead to such nodes, found leaves first
    this.within = new Array<number>(N).fill(-1);
    const pending = this.out.map((es) => es.filter((e) => e.to >= 0).length);
    const ready: number[] = [];
    for (let n = 0; n < N; n++) if (pending[n] === 0) ready.push(n);
    while (ready.length) {
      const n = ready.pop()!;
      this.within[n] = Math.max(...this.out[n].map((e) => (e.to < 0 ? 1 : 1 + this.within[e.to])));
      for (const m of into[n]) if (--pending[m] === 0) ready.push(m);
    }
    // cycles of non-closing edges with a growing edge: a strongly connected component holding one
    const inGrowing = (keep: (e: Out) => boolean): boolean[] => {
      const comp = components(N, (n) => this.out[n].filter((e) => e.to >= 0 && keep(e)).map((e) => e.to));
      const hot = new Array<boolean>(N).fill(false);
      for (let n = 0; n < N; n++) for (const e of this.out[n]) if (e.to >= 0 && keep(e) && e.growing && comp[e.to] === comp[n]) hot[n] = true;
      const hotComp = new Set(hot.flatMap((h, n) => (h ? [comp[n]] : [])));
      return comp.map((c) => hotComp.has(c));
    };
    const onGrowing = inGrowing(() => true);
    this.growingCycle = onGrowing.some(Boolean);
    this.hopFreeGrowingCycle = inGrowing((e) => e.step.hops.length === 0).some(Boolean);
    this.toGrowing = [...onGrowing];
    const back = onGrowing.flatMap((h, n) => (h ? [n] : []));
    while (back.length) for (const m of into[back.pop()!]) if (!this.toGrowing[m]) { this.toGrowing[m] = true; back.push(m); }
  }

  /** Whether the graph has a cycle of non-closing edges with a growing edge, and one whose edges have no hops (FORMAL.md, D2.3 and D2.4). */
  cycles(): { readonly growing: boolean; readonly hopFree: boolean } {
    return { growing: this.growingCycle, hopFree: this.hopFreeGrowingCycle };
  }

  /** Every edge of the folded graph, from the level each border set first occurs at. */
  edges(): FateEdge[] {
    return this.nodes.flatMap((x, n) => this.out[n].map((e) => ({
      level: this.levelOf[x.set], type: x.type, low: x.low,
      to: e.to < 0 ? null : { type: this.nodes[e.to].type, low: this.nodes[e.to].low },
      growing: e.growing, hops: e.step.hops.length,
    })));
  }

  private node(set: number, type: HexType, low: number): number {
    const key = `${set}|${type}|${low}`;
    let n = this.ids.get(key);
    if (n === undefined) {
      n = this.nodes.length;
      this.ids.set(key, n);
      this.nodes.push({ set, type, low });
    }
    return n;
  }

  /** Nodes of the folded graph: one per border set, type and line. */
  get size(): number { return this.nodes.length; }

  /** The fate of a line of a level-`level` supertile of this type, named by either end. */
  fate(level: number, type: HexType, pos: number): Fate {
    const low = Math.min(pos, this.borders.state(level)[type].mate[pos]);
    const n = this.ids.get(`${this.borders.id(level)}|${type}|${low}`);
    if (n === undefined) throw new Error(`no line ${low} of a level-${level} ${type}`);
    if (this.within[n] >= 0) return { kind: 'always', within: this.within[n] };
    if (!this.canClose[n]) return { kind: 'never' };
    return { kind: 'depends', escape: this.escape(n), growing: this.toGrowing[n] };
  }

  /** Ways up from a node that never close: always to a node from which some path never closes, until a node comes round again. */
  private escape(start: number): { prefix: Step[]; cycle: Step[] } {
    const links: Step[] = [];
    const seenAt = new Map<number, number>();
    let n = start;
    while (!seenAt.has(n)) {
      seenAt.set(n, links.length);
      const e = this.out[n].find((x) => x.to >= 0 && this.within[x.to] < 0)!;
      links.push(e.step);
      n = e.to;
    }
    const at = seenAt.get(n)!;
    return { prefix: links.slice(0, at), cycle: links.slice(at) };
  }
}

/** Strongly connected components of a graph on nodes 0 to n − 1 (Tarjan, without recursion): by node, its component. */
function components(n: number, next: (v: number) => readonly number[]): number[] {
  const index = new Array<number>(n).fill(-1), low = new Array<number>(n).fill(0), comp = new Array<number>(n).fill(-1);
  const onStack = new Array<boolean>(n).fill(false), stack: number[] = [];
  let counter = 0, count = 0;
  for (let root = 0; root < n; root++) {
    if (index[root] >= 0) continue;
    const work: { v: number; out: readonly number[]; i: number }[] = [];
    const open = (v: number): void => { index[v] = low[v] = counter++; stack.push(v); onStack[v] = true; work.push({ v, out: next(v), i: 0 }); };
    open(root);
    while (work.length) {
      const top = work[work.length - 1];
      if (top.i < top.out.length) {
        const w = top.out[top.i++];
        if (index[w] < 0) open(w);
        else if (onStack[w]) low[top.v] = Math.min(low[top.v], index[w]);
        continue;
      }
      work.pop();
      if (work.length) low[work[work.length - 1].v] = Math.min(low[work[work.length - 1].v], low[top.v]);
      if (low[top.v] === index[top.v]) {
        for (;;) { const w = stack.pop()!; onStack[w] = false; comp[w] = count; if (w === top.v) break; }
        count++;
      }
    }
  }
  return comp;
}
