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
 */
import type { HexType } from '../../core';
import type { Borders } from './borders';
import { parentsOf, up, type Link } from './climb';

/** A line: a level-`level` supertile's type and the line's lower border position. */
export interface LineAt { readonly level: number; readonly type: HexType; readonly low: number }

export const lineKey = (l: { readonly type: HexType; readonly low: number }): string => `${l.type}|${l.low}`;

/** An edge into a line or a closing: the line one level down it came from (by `lineKey`) and the link taken. */
export interface Edge { readonly from: string; readonly link: Link }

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

/** Which links to take: every one a type can have, or the chain's link at each level (`at(i)` for the step from level k + i). */
export type Mode = { readonly kind: 'all' } | { readonly kind: 'chain'; readonly at: (i: number) => Link };

/**
 * What a path ends in, as far as the climb is worked out: a circuit closing
 * at some level up to the top (`closes`), or a line of the top level
 * (`open`), split by whether that line closes on no chain above (`never`)
 * or is open so far (`sofar`). `all` is either.
 */
export type EndKind = 'all' | 'closes' | 'open' | 'never' | 'sofar';

/** Ways on from each line of each level to an end of one kind: by level, by `lineKey`. */
export type Onward = ReadonlyMap<number, ReadonlyMap<string, bigint>>;

/** A whole path: the lines from the start up to the level below its end, the link out of each, and the end. */
export interface WholePath { readonly lines: readonly LineAt[]; readonly links: readonly Link[]; readonly end: { readonly level: number; readonly type: HexType; readonly closes: boolean; readonly index: number } }

const closesFor = (kind: EndKind): boolean => kind === 'all' || kind === 'closes';

export class Climb {
  /** levels[i] is level start.level + i; levels[0] holds the start alone. */
  readonly levels: ClimbLevel[];

  constructor(private readonly borders: Borders, readonly start: LineAt, private readonly mode: Mode) {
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
      const links = this.mode.kind === 'all' ? parentsOf(r.type) : [this.mode.at(i)];
      for (const link of links) {
        const u = up(this.borders, below.level, r.type, r.low, link);
        const edge = { from: key, link };
        if (u.closes) add(closes, link.parent, u.circuit, r.paths, edge);
        else add(lines, link.parent, u.low, r.paths, edge);
      }
    }
    const out: ClimbLevel = { level, lines, closes };
    this.levels.push(out);
    return out;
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
  path(level: number, key: string, index: bigint, closes = false): { readonly lines: readonly LineAt[]; readonly links: readonly Link[] } {
    const end = (closes ? this.at(level).closes : this.at(level).lines).get(key);
    if (!end || index < 0n || index >= end.paths) throw new Error(`no path ${index} to ${key} at level ${level}`);
    const lines: LineAt[] = [];
    const links: Link[] = [];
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
      links.unshift(chosen.link);
      r = prev.get(chosen.from)!;
      lines.unshift({ level: l - 1, type: r.type, low: r.low });
    }
    return { lines, links };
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
    const lines = [...first.lines], links = [...first.links];
    const r0 = (closes ? this.at(level).closes : this.at(level).lines).get(key)!;
    if (closes) return { lines, links, end: { level, type: r0.type, closes: true, index: r0.low } };
    let rest = index % ways, cur = key, l = level;
    for (;;) {
      const r = this.at(l).lines.get(cur)!;
      // the top level `on` was counted to, which further steps of the climb do not move
      if (!on.has(l + 1)) return { lines, links, end: { level: l, type: r.type, closes: false, index: r.low } };
      const above = this.at(l + 1);
      let next: { key: string; link: Link; closes: boolean } | null = null;
      for (const [k, t] of above.lines) {
        for (const e of t.from) {
          if (e.from !== cur) continue;
          const w = on.get(l + 1)!.get(k)!;
          if (rest < w) { next = { key: k, link: e.link, closes: false }; break; }
          rest -= w;
        }
        if (next) break;
      }
      if (!next) {
        for (const [k, t] of above.closes) {
          for (const e of t.from) {
            if (e.from !== cur || closing === 0n) continue;
            if (rest < closing) { next = { key: k, link: e.link, closes: true }; break; }
            rest -= closing;
          }
          if (next) break;
        }
      }
      if (!next) throw new Error('path index out of range');
      lines.push({ level: l, type: r.type, low: r.low });
      links.push(next.link);
      if (next.closes) { const c = above.closes.get(next.key)!; return { lines, links, end: { level: l + 1, type: c.type, closes: true, index: c.low } }; }
      cur = next.key;
      l++;
    }
  }
}
