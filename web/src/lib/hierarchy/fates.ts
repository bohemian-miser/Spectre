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
 */
import { HEX_TYPES, type HexType } from '../../core';
import type { Borders } from './borders';
import { linesOf } from './climb';
import { stepsUp, type Step } from './graph';

export type Fate =
  | { readonly kind: 'always'; readonly within: number }
  | { readonly kind: 'never' }
  | { readonly kind: 'depends'; readonly escape: { readonly prefix: readonly Step[]; readonly cycle: readonly Step[] } };

interface Out { readonly step: Step; readonly to: number }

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
      this.out[n] = stepsUp(borders, this.levelOf[set], type, low).map(({ step, to }) => ({ step, to: to.closes ? -1 : this.node(this.nextOf[set], to.type, to.low) }));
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
    return { kind: 'depends', escape: this.escape(n) };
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
