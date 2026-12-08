/**
 * Climbing a line through the levels above it.
 *
 * Start at a line of a level-k supertile of type T. Each link the supertile
 * can have above it (`parentsOf`, or the one link a chain gives) takes the
 * line to a line of the level-(k + 1) parent, or closes it inside the parent
 * (`up`). Each line reached is climbed the same way, level after level. The
 * result is a graph over (level, type, line) whose edges are links; a
 * **path** is a sequence of links from the start, one per level, and each
 * line or closing reached counts the paths that reach it.
 *
 * With every link at every level the graph branches; with a chain (one link
 * per level) it is a single path that ends where the line closes.
 *
 * On depoked borders a parent can hand a line to the neighbour across one of
 * its edges (`settle.ts`): the edge then also carries the hops, and the line
 * reached is the neighbour's. Over every link, every neighbour that can lie
 * across is taken; along a chain, the neighbour the chain's tiling has there.
 */
import { neighbourOf } from '../../core/transducer';
import type { HexType } from '../../core';
import type { Borders } from './borders';
import { parentsOf, ups, type Hop, type Link, type Up } from './climb';

/** A line: a level-`level` supertile's type and the line's lower border position. */
export interface LineAt { readonly level: number; readonly type: HexType; readonly low: number }

export const lineKey = (l: { readonly type: HexType; readonly low: number }): string => `${l.type}|${l.low}`;

/** A way up from a line: the link its supertile sits in, and the hops across edges the parent hands the line on by (none on full borders). */
export interface Step { readonly link: Link; readonly hops: readonly Hop[] }

const sameHops = (a: readonly Hop[], b: readonly Hop[]): boolean =>
  a.length === b.length && a.every((h, i) => h.from === b[i].from && h.edge === b[i].edge && h.to === b[i].to && h.toEdge === b[i].toEdge);

/** Every way up from a line of a level-`level` supertile of this type, over every link and every neighbour, and where each lands. */
export function stepsUp(borders: Borders, level: number, type: HexType, low: number): { step: Step; to: Up }[] {
  return parentsOf(type).flatMap((link) => ups(borders, level, type, low, link).map((to) => ({ step: { link, hops: to.hops }, to })));
}

/** An edge into a line or a closing: the line one level down it came from (by `lineKey`) and the way up taken. */
export interface Edge extends Step { readonly from: string }

export interface Reached {
  readonly type: HexType;
  /** For a line, its `low`; for a closing, which circuit of the parent. */
  readonly low: number;
  readonly paths: bigint;
  readonly from: readonly Edge[];
}

export interface ClimbLevel {
  readonly level: number;
  /** Lines reached at this level, by `lineKey`. */
  readonly lines: ReadonlyMap<string, Reached>;
  /** Circuits closed inside a supertile of this level, by `type|circuit`; `low` is the circuit. */
  readonly closes: ReadonlyMap<string, Reached>;
}

/**
 * Which ways up to take: every one; the chain's link at each level (`at(i)`
 * for the step from level k + i), hops going to the neighbour the chain's
 * tiling has; or the steps given (`at(i)`, link and hops).
 */
export type Mode =
  | { readonly kind: 'all' }
  | { readonly kind: 'chain'; readonly at: (i: number) => Link }
  | { readonly kind: 'steps'; readonly at: (i: number) => Step };

/**
 * What a path ends in, as far as the climb is worked out: a circuit closing
 * at some level up to the top (`closes`), or a line of the top level
 * (`open`), split by whether that line closes on no chain above (`never`)
 * or is open so far (`sofar`). `all` is either.
 */
export type EndKind = 'all' | 'closes' | 'open' | 'never' | 'sofar';

/** Ways on from each line of each level to an end of one kind: by level, by `lineKey`. */
export type Onward = ReadonlyMap<number, ReadonlyMap<string, bigint>>;

/** A whole path: the lines from the start up to the level below its end, the way up out of each, and the end. */
export interface WholePath { readonly lines: readonly LineAt[]; readonly steps: readonly Step[]; readonly end: { readonly level: number; readonly type: HexType; readonly closes: boolean; readonly index: number } }

const closesFor = (kind: EndKind): boolean => kind === 'all' || kind === 'closes';

export class Climb {
  /** levels[i] is level start.level + i; levels[0] holds the start alone. */
  readonly levels: ClimbLevel[];
  /** Along a chain: its links, from the start's level; a hop moves it to the neighbour's chain. */
  private chain: ((i: number) => Link) | null;

  constructor(private readonly borders: Borders, readonly start: LineAt, private readonly mode: Mode) {
    this.chain = mode.kind === 'chain' ? mode.at : null;
    const low = Math.min(start.low, borders.state(start.level)[start.type].mate[start.low]);
    const first: Reached = { type: start.type, low, paths: 1n, from: [] };
    this.start = { level: start.level, type: start.type, low };
    this.levels = [{ level: start.level, lines: new Map([[lineKey(first), first]]), closes: new Map() }];
  }

  /** The highest level worked out. */
  get top(): number { return this.start.level + this.levels.length - 1; }

  /** Whether every path has closed: no line is left to climb. */
  get done(): boolean { return this.levels[this.levels.length - 1].lines.size === 0; }

  /** Work out one more level. */
  step(): ClimbLevel {
    const below = this.levels[this.levels.length - 1];
    const level = below.level + 1;
    const lines = new Map<string, { type: HexType; low: number; paths: bigint; from: Edge[] }>();
    const closes = new Map<string, { type: HexType; low: number; paths: bigint; from: Edge[] }>();
    const add = (into: typeof lines, type: HexType, low: number, paths: bigint, edge: Edge): void => {
      const key = `${type}|${low}`;
      const r = into.get(key);
      if (r) { r.paths += paths; r.from.push(edge); } else into.set(key, { type, low, paths, from: [edge] });
    };
    const i = this.levels.length - 1;
    for (const [key, r] of below.lines) {
      for (const { step, to } of this.ways(i, r.type, r.low, below.level)) {
        const edge = { from: key, ...step };
        if (to.closes) add(closes, to.type, to.circuit, r.paths, edge);
        else add(lines, to.type, to.low, r.paths, edge);
      }
    }
    const out: ClimbLevel = { level, lines, closes };
    this.levels.push(out);
    return out;
  }

  /** The ways up taken from a line at step i of the climb. */
  private ways(i: number, type: HexType, low: number, level: number): { step: Step; to: Up }[] {
    if (this.mode.kind === 'all') return stepsUp(this.borders, level, type, low);
    if (this.mode.kind === 'steps') {
      const want = this.mode.at(i);
      const to = ups(this.borders, level, type, low, want.link).find((u) => sameHops(u.hops, want.hops));
      if (!to) throw new Error(`no way up by slot ${want.link.slot} of ${want.link.parent} with those hops`);
      return [{ step: want, to }];
    }
    const chain = this.chain!;
    const link = chain(i);
    const all = ups(this.borders, level, type, low, link);
    if (all.length === 1 && all[0].hops.length === 0) return [{ step: { link, hops: [] }, to: all[0] }];
    // the neighbours the chain's tiling has, hop by hop; the chain goes on from the last
    let at: (k: number) => Link = (k) => chain(i + 1 + k);
    let here: HexType = link.parent;
    const hops: Hop[] = [];
    let to: Up | undefined;
    for (;;) {
      to = all.find((u) => u.hops.length === hops.length && sameHops(u.hops, hops));
      if (to) break;
      const next = all.find((u) => u.hops.length > hops.length && sameHops(u.hops.slice(0, hops.length), hops))!.hops[hops.length];
      const n = neighbourAlong(here, at, next.edge);
      const hop = { from: here, edge: next.edge, to: n.type, toEdge: n.edge };
      if (!all.some((u) => u.hops.length > hops.length && sameHops(u.hops.slice(0, hops.length + 1), [...hops, hop]))) throw new Error(`the ${n.type} across edge ${next.edge} of the ${here} is not a neighbour the depoking allows`);
      hops.push(hop);
      here = n.type;
      at = n.at;
    }
    const above = at;
    this.chain = (k) => (k <= i ? chain(k) : above(k - i - 1));
    return [{ step: { link, hops }, to }];
  }

  /** Work out the levels up to `level`, or until every path has closed. */
  climbTo(level: number): this {
    while (this.top < level && !this.done) this.step();
    return this;
  }

  private at(level: number): ClimbLevel {
    const c = this.levels[level - this.start.level];
    if (!c) throw new Error(`level ${level} is not worked out`);
    return c;
  }

  /** Paths reaching a line of a level (by `lineKey`), or a closing (`closes`, by `type|circuit`). */
  paths(level: number, key: string, closes = false): bigint {
    return (closes ? this.at(level).closes : this.at(level).lines).get(key)?.paths ?? 0n;
  }

  /**
   * Path number `index` (from 0) of those reaching a line or closing: the
   * lines it passes from the start up to the level below the end, and the
   * link taken out of each. Paths are numbered by the edge they come in by,
   * at the end first and then on down.
   */
  path(level: number, key: string, index: bigint, closes = false): { readonly lines: readonly LineAt[]; readonly steps: readonly Step[] } {
    const end = (closes ? this.at(level).closes : this.at(level).lines).get(key);
    if (!end || index < 0n || index >= end.paths) throw new Error(`no path ${index} to ${key} at level ${level}`);
    const lines: LineAt[] = [];
    const steps: Step[] = [];
    let r: Reached = end;
    let rest = index;
    for (let l = level; l > this.start.level; l--) {
      const prev = this.at(l - 1).lines;
      let chosen: Edge | null = null;
      // the paths through each edge, numbered within the edge after those through edges before it
      let n = 0n;
      for (const e of r.from) {
        const p = prev.get(e.from)!.paths;
        if (rest < n + p) { chosen = e; rest -= n; break; }
        n += p;
      }
      if (!chosen) throw new Error('path index out of range');
      steps.unshift({ link: chosen.link, hops: chosen.hops });
      r = prev.get(chosen.from)!;
      lines.unshift({ level: l - 1, type: r.type, low: r.low });
    }
    return { lines, steps };
  }

  /**
   * For each line, how many ways the climb goes on from it to an end of
   * `kind`. `never(type, low)` says whether a top-level line closes on no
   * chain above; only `never` and `sofar` ask it.
   */
  onward(kind: EndKind, never: (type: HexType, low: number) => boolean = () => false): Onward {
    const out = new Map<number, Map<string, bigint>>();
    const closing = closesFor(kind) ? 1n : 0n;
    const top = this.levels[this.levels.length - 1];
    const ends = new Map<string, bigint>();
    for (const [key, r] of top.lines) {
      const open = kind === 'all' || kind === 'open' ? true : kind === 'never' ? never(r.type, r.low) : kind === 'sofar' ? !never(r.type, r.low) : false;
      ends.set(key, open ? 1n : 0n);
    }
    out.set(top.level, ends);
    for (let i = this.levels.length - 2; i >= 0; i--) {
      const here = this.levels[i], above = this.levels[i + 1], on = out.get(above.level)!;
      const n = new Map<string, bigint>();
      for (const key of here.lines.keys()) n.set(key, 0n);
      for (const [key, r] of above.lines) for (const e of r.from) n.set(e.from, n.get(e.from)! + on.get(key)!);
      for (const r of above.closes.values()) for (const e of r.from) n.set(e.from, n.get(e.from)! + closing);
      out.set(here.level, n);
    }
    return out;
  }

  /**
   * Whole path number `index` (from 0) of those through a line or closing
   * that end in `kind`: the paths to it (numbered as `path` numbers them)
   * times the ways on from it (`onward`), the way on varying fastest. Ways
   * on are numbered by the edges out of each line, lines of the level
   * above first, in the order they were reached, then closings.
   */
  wholePath(level: number, key: string, index: bigint, closes: boolean, kind: EndKind, on: Onward): WholePath {
    const closing = closesFor(kind) ? 1n : 0n;
    const ways = closes ? closing : on.get(level)?.get(key) ?? 0n;
    if (ways === 0n) throw new Error(`no path through ${key} at level ${level} ends in ${kind}`);
    const first = this.path(level, key, index / ways, closes);
    const lines = [...first.lines], steps = [...first.steps];
    const r0 = (closes ? this.at(level).closes : this.at(level).lines).get(key)!;
    if (closes) return { lines, steps, end: { level, type: r0.type, closes: true, index: r0.low } };
    let rest = index % ways, cur = key, l = level;
    for (;;) {
      const r = this.at(l).lines.get(cur)!;
      // the top level `on` was counted to, which further steps of the climb do not move
      if (!on.has(l + 1)) return { lines, steps, end: { level: l, type: r.type, closes: false, index: r.low } };
      const above = this.at(l + 1);
      let next: { key: string; step: Step; closes: boolean } | null = null;
      for (const [k, t] of above.lines) {
        for (const e of t.from) {
          if (e.from !== cur) continue;
          const w = on.get(l + 1)!.get(k)!;
          if (rest < w) { next = { key: k, step: { link: e.link, hops: e.hops }, closes: false }; break; }
          rest -= w;
        }
        if (next) break;
      }
      if (!next) {
        for (const [k, t] of above.closes) {
          for (const e of t.from) {
            if (e.from !== cur || closing === 0n) continue;
            if (rest < closing) { next = { key: k, step: { link: e.link, hops: e.hops }, closes: true }; break; }
            rest -= closing;
          }
          if (next) break;
        }
      }
      if (!next) throw new Error('path index out of range');
      lines.push({ level: l, type: r.type, low: r.low });
      steps.push(next.step);
      if (next.closes) { const c = above.closes.get(next.key)!; return { lines, steps, end: { level: l + 1, type: c.type, closes: true, index: c.low } }; }
      cur = next.key;
      l++;
    }
  }
}

/**
 * The supertile across edge `edge` of a `type` whose links up are `at(0)`,
 * `at(1)`, …: its type, the edge it lies against, and its links up. Above the
 * level where the two meet inside one supertile, the links are the same.
 */
export function neighbourAlong(type: HexType, at: (k: number) => Link, edge: number): { type: HexType; edge: number; at: (k: number) => Link } {
  for (let n = 8; ; n *= 2) {
    const r = neighbourOf({ leaf: type, path: Array.from({ length: n }, (_, k) => at(k)) }, edge);
    if (!r.ok) continue;
    const path = r.address.path;
    return { type: r.address.leaf, edge: r.edge, at: (k) => (k < path.length ? path[k] : at(k)) };
  }
}
