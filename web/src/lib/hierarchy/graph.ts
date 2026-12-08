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
}
