/**
 * From a parent composed of its children's lines to the parent's lines at
 * the next level.
 *
 * `compose` on a level's metatiles gives each parent's lines as routes
 * through its children (`period.ts`). For the full metatiles those routes
 * are the parent's lines. For the depoked metatiles the composed parent is
 * depoked again (`depokedBuild`): some pairs of crossings are taken off its
 * border. A route that ends at such a pair either continues, through the
 * turn the neighbour across the edge holds, into the route at the other
 * crossing of the pair (a turn **taken in**), or is itself the turn and is
 * handed to the neighbour (a turn **given up**). Following routes through
 * the pairs taken in ends at a crossing left on the border (a line of the
 * parent), comes back round (a circuit closed by the joins), or reaches a
 * turn given up.
 *
 * A turn given up is part of a line of whichever metatile lies across the
 * edge: the joined line of a neighbour that takes the turn in, or, against a
 * neighbour that holds the turn too, a circuit of the two turns. Each
 * neighbour that can lie across the edge is one **hop**; the line goes on
 * in that neighbour, at the same level.
 *
 * With corner steps (`corners.ts`) a route can also end at a corner arc of
 * a circle ring: it is one of the three arcs of a circle round the vertex,
 * and the line closes there, with no hop. A ring with joins hands an arc to
 * a type round the corner; that is not followed here, and `land` throws.
 *
 * Positions here are those of the composed parent (step 0) unless named
 * otherwise.
 */
import { HEX_TYPES, type HexType } from '../../core';
import type { DepokeCase, WholeStep } from './depoke';
import type { State } from '../../pages/period/period';

/** A line handed across an edge: from edge `edge` of a `from` to edge `toEdge` of a `to` lying against it. */
export interface Hop { readonly from: HexType; readonly edge: number; readonly to: HexType; readonly toEdge: number }

/** Where a composed route ends up at the next level, after the hops listed. */
export type Landing =
  | { readonly closes: false; readonly type: HexType; readonly low: number; readonly hops: readonly Hop[] }
  | { readonly closes: true; readonly type: HexType; readonly circuit: number; readonly hops: readonly Hop[] };

interface TypeMap {
  /** Composed parent's crossings. */
  readonly mate: Int32Array;
  /** By composed position: its position at the next level, or −1 for a crossing taken off. */
  readonly alive: Int32Array;
  /** By next-level position: the composed position. */
  readonly at: Int32Array;
  /** By composed position taken off: the other crossing of its pair. */
  readonly partner: Int32Array;
  /** By composed position taken off: the step and the pair (index k into that step's `removed`, or −1 − k for its `corners`). */
  readonly step: Int32Array;
  readonly pair: Int32Array;
  /** By step: composed position of each position before that step. */
  readonly orig: readonly Int32Array[];
  /** Next-level mates. */
  readonly finalMate: Int32Array;
  /** By composed position on a walk that comes back round: circuit of joins k as k, turn or corner arc given up g as −2 − g; −1 otherwise. */
  readonly cycle: Int32Array;
  readonly joins: number;
  readonly given: number;
}

const offsetsOf = (perEdge: readonly number[]): number[] => {
  const o = [0];
  for (const m of perEdge) o.push(o[o.length - 1] + m);
  return o;
};

/**
 * A composed level (the `step` of a level's metatiles) and the steps that
 * take it to the next level's metatiles: none for the full metatiles.
 * `circuits[T]` is how many circuits `compose` closes inside a T; closings
 * found here are numbered after them: circuits of joins, then turns given
 * up against a turn.
 */
export class Settle {
  private readonly maps: Record<HexType, TypeMap>;
  private readonly perEdge0: Record<HexType, readonly number[]>;

  constructor(composed: State, private readonly steps: readonly WholeStep[], private readonly circuits: Readonly<Record<HexType, number>>) {
    this.maps = Object.fromEntries(HEX_TYPES.map((T) => [T, this.build(composed, T)])) as Record<HexType, TypeMap>;
    this.perEdge0 = Object.fromEntries(HEX_TYPES.map((T) => [T, composed[T].perEdge])) as Record<HexType, readonly number[]>;
  }

  private build(composed: State, T: HexType): TypeMap {
    const mate = composed[T].mate, n = mate.length;
    const partner = new Int32Array(n).fill(-1), step = new Int32Array(n).fill(-1), pair = new Int32Array(n).fill(-1);
    const orig: Int32Array[] = [Int32Array.from({ length: n }, (_, p) => p)];
    let perEdge = composed[T].perEdge;
    this.steps.forEach((s, k) => {
      const it = s.types[T], o = offsetsOf(perEdge), here = orig[k];
      it.removed.forEach((r, idx) => {
        const a = here[o[r.edge] + r.i], b = here[o[r.edge] + r.i + 1];
        partner[a] = b; partner[b] = a;
        step[a] = step[b] = k;
        pair[a] = pair[b] = idx;
      });
      (it.corners ?? []).forEach((r, idx) => {
        const a = here[r.at[0]], b = here[r.at[1]];
        partner[a] = b; partner[b] = a;
        step[a] = step[b] = k;
        pair[a] = pair[b] = -1 - idx;
      });
      orig.push(Int32Array.from(it.from, (q) => here[q]));
      perEdge = it.state.perEdge;
    });
    const at = orig[orig.length - 1];
    const alive = new Int32Array(n).fill(-1);
    at.forEach((p, q) => { alive[p] = q; });
    const finalMate = this.steps.length ? this.steps[this.steps.length - 1].types[T].state.mate : mate;
    // circuits: walks through pairs that come back round, numbered by the crossing they are first met at
    const cycle = new Int32Array(n).fill(-1);
    const seen = new Uint8Array(n);
    let joins = 0, given = 0;
    for (let p = 0; p < n; p++) {
      if (seen[p] || alive[p] >= 0) continue;
      const walked: number[] = [];
      let cur = p, turn = false, closed = false;
      for (;;) {
        walked.push(cur);
        if (alive[cur] >= 0) break;
        if (this.givenUp(T, step[cur], pair[cur])) turn = true;
        const y = partner[cur];
        walked.push(y);
        cur = mate[y];
        if (cur === p) { closed = true; break; }
      }
      for (const x of walked) seen[x] = 1;
      if (!closed) continue;
      // circuits of joins count up from 0, turns given up down from −2
      const id = turn ? -2 - given++ : joins++;
      for (const x of walked) cycle[x] = id;
    }
    return { mate, alive, at, partner, step, pair, orig, finalMate, cycle, joins, given };
  }

  /** Where the composed line through crossing `p` of a `type` ends up: one landing, or one per neighbour a turn given up can be handed to. */
  land(type: HexType, p: number): Landing[] {
    return this.walk(type, this.maps[type].mate[p], []);
  }

  /** The line through `b`, met as the end of a route, followed on past `b` through the pairs taken in. */
  private walk(T: HexType, b: number, hops: readonly Hop[]): Landing[] {
    const m = this.maps[T];
    let cur = b;
    for (;;) {
      if (m.alive[cur] >= 0) {
        const q = m.alive[cur];
        return [{ closes: false, type: T, low: Math.min(q, m.finalMate[q]), hops }];
      }
      cur = m.mate[m.partner[cur]];
      if (cur === b) break;
    }
    const c = m.cycle[b];
    if (c >= 0) return [{ closes: true, type: T, circuit: this.circuits[T] + c, hops }];
    // a turn given up: the one pair of the walk removed as a turn, and every neighbour across it
    let x = b;
    while (!this.givenUp(T, m.step[x], m.pair[x])) x = m.mate[m.partner[x]];
    const k = m.step[x];
    const circuit = this.circuits[T] + m.joins + (-2 - c);
    if (m.pair[x] < 0) {
      // a corner arc: one of the three arcs of a circle wherever the type lies
      const arc = this.steps[k].types[T].corners![-1 - m.pair[x]];
      if (!arc.cases.every((u) => u.circle)) throw new Error(`corner ${arc.corner} of ${T} gives its arc to a join round the corner, which is not followed`);
      return [{ closes: true, type: T, circuit, hops }];
    }
    const r = this.steps[k].types[T].removed[m.pair[x]];
    return r.cases.flatMap((u) => this.across(T, r.edge, k, u, circuit, hops));
  }

  /** Whether the pair taken off is the type's own line there (a turn, or a corner arc), which leaves it. */
  private givenUp(T: HexType, k: number, pair: number): boolean {
    const it = this.steps[k].types[T];
    return pair < 0 ? it.corners![-1 - pair].kind === 'arc' : it.removed[pair].kind === 'turn';
  }

  private across(T: HexType, edge: number, k: number, u: DepokeCase, circuit: number, hops: readonly Hop[]): Landing[] {
    const next = [...hops, { from: T, edge, to: u.type, toEdge: u.edge }];
    // a turn against a turn: the two close each other
    if (u.turn) return [{ closes: true, type: T, circuit, hops: next }];
    const m = this.maps[u.type];
    const perEdge = k === 0 ? this.perEdge0[u.type] : this.steps[k - 1].types[u.type].state.perEdge;
    const p = offsetsOf(perEdge)[u.edge] + u.i;
    const a = m.orig[k][p], b = m.orig[k][p + 1];
    if (m.partner[a] === b && m.step[a] === k) return this.walk(u.type, m.mate[a], next);
    // An edge class that meets itself, at its middle crossing: the neighbour gives up its own turn at the
    // pair beside this one, sharing a crossing with it, and the line goes on through the crossing it keeps.
    const kept = m.step[a] === k ? b : m.step[b] === k ? a : -1;
    if (kept < 0 || m.step[kept] === k) throw new Error(`${u.type} neither takes in nor sits beside the pair across ${T}.${edge}`);
    return this.walk(u.type, kept, next);
  }

  /** The composed position of crossing `q` at the next level. */
  composedOf(type: HexType, q: number): number { return this.maps[type].at[q]; }

  /**
   * The routes a next-level line is made of, walked from its crossing `q`:
   * each route's composed ends, in order. Routes of the neighbours' turns
   * taken in are not among them.
   */
  routes(type: HexType, q: number): { from: number; to: number }[] {
    const m = this.maps[type];
    const out: { from: number; to: number }[] = [];
    let cur = m.at[q];
    for (;;) {
      const y = m.mate[cur];
      out.push({ from: cur, to: y });
      if (m.alive[y] >= 0) return out;
      cur = m.partner[y];
    }
  }

  /** The routes of a closing found here (numbered from `circuits[type]`), once round. */
  circuitRoutes(type: HexType, circuit: number): { from: number; to: number }[] {
    const m = this.maps[type], c = circuit - this.circuits[type];
    const want = c < m.joins ? c : -2 - (c - m.joins);
    const start = m.cycle.indexOf(want);
    if (start < 0) throw new Error(`no circuit ${circuit} of a ${type}`);
    const out: { from: number; to: number }[] = [];
    let cur = start;
    do {
      const y = m.mate[cur];
      out.push({ from: cur, to: y });
      cur = m.partner[y];
    } while (cur !== start);
    return out;
  }

  /** Closings found here in a type: circuits of joins, and turns and corner arcs given up. */
  closings(type: HexType): number { return this.maps[type].joins + this.maps[type].given; }
}
