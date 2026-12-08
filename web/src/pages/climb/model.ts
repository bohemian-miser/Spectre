/**
 * What the Climb page shows, worked out from the hierarchy library
 * (`lib/hierarchy/`): each level's metatiles, full or depoked, a line's
 * climb through the levels above it, and one path of that climb. The worker
 * runs all but `pathPlace`, which gives the Meta Explorer's view a path to
 * show.
 */
import { HEX_TYPES, type HexType } from '../../core';
import { Borders } from '../../lib/hierarchy/borders';
import { slotsOf, type Link } from '../../lib/hierarchy/climb';
import { depokedLines } from '../../lib/hierarchy/depoke';
import { Fates, type Fate } from '../../lib/hierarchy/fates';
import { Climb, type ClimbLevel, type EndKind, type LineAt, type Mode, type Onward, type Step } from '../../lib/hierarchy/graph';
import { seededChain } from '../metaExplorer/address';
import type { TilingPlace } from '../metaExplorer/view/metaView';
import type { ChainLine } from '../metaExplorer/view/protocol';

/** One metatile: crossings per side, and per line its two ends as side and crossing (j, i, j, i), lines in order of `lows`. */
export interface Tile { readonly type: HexType; readonly perEdge: readonly number[]; readonly lines: readonly number[]; readonly lows: readonly number[] }

/** How the climb picks links: every link, or the one link of a seeded chain per level. */
export type Pick = { readonly kind: 'all' } | { readonly kind: 'seed'; readonly seed: number };

/** One level of a climb, for the page: lines reached (by type, `low`) and circuits closed, with path counts as decimal text. */
export interface Column {
  readonly level: number;
  readonly lines: readonly { readonly type: HexType; readonly low: number; readonly paths: string }[];
  readonly closes: readonly { readonly type: HexType; readonly circuit: number; readonly paths: string }[];
}

export const columnOf = (l: ClimbLevel): Column => ({
  level: l.level,
  lines: [...l.lines.values()].map((r) => ({ type: r.type, low: r.low, paths: r.paths.toString() })),
  closes: [...l.closes.values()].map((r) => ({ type: r.type, circuit: r.low, paths: r.paths.toString() })),
});

/** A step of a path: the line at a level and the way up out of it to the next level (a link, and any hops across edges). */
export interface PathStep extends Step { readonly line: LineAt }

export class ClimbModel {
  readonly borders: Borders;

  constructor(readonly rule: readonly number[], readonly combo: string, readonly depoked = false, readonly corners = false) {
    this.borders = new Borders(rule, combo, { depoked, corners: depoked && corners ? 'circles' : undefined });
  }

  /** How many lines of the full metatile a depoked line is made of. */
  fullLines(line: LineAt): number {
    const { into } = depokedLines(this.rule, this.combo, line.level, line.type, { corners: this.corners && this.depoked ? 'circles' : undefined });
    let n = 0;
    for (let p = 0; p < into.length; p++) if (into[p] === line.low) n++;
    // both ends of each full line are counted
    return n / 2;
  }

  tiles(level: number): Tile[] {
    return HEX_TYPES.map((type) => {
      const lines: number[] = [];
      const lows: number[] = [];
      for (const l of this.borders.lines(level, type)) {
        lines.push(l.from.j, l.from.i, l.to.j, l.to.i);
        lows.push(l.p);
      }
      return { type, perEdge: this.borders.state(level)[type].perEdge, lines, lows };
    });
  }

  /** The climb from a line; its first level holds the line alone. */
  climb(start: LineAt, pick: Pick): Climb {
    const mode: Mode = pick.kind === 'all' ? { kind: 'all' } : { kind: 'chain', at: chainLinks(start.type, pick.seed) };
    return new Climb(this.borders, start, mode);
  }

  /**
   * Ways on from each line of a climb to an end of each kind; where the
   * borders have repeated, the top lines are split into those that close on
   * no chain above and those open so far.
   */
  onward(c: Climb): Partial<Record<EndKind, Onward>> {
    const out: Partial<Record<EndKind, Onward>> = { all: c.onward('all'), closes: c.onward('closes'), open: c.onward('open') };
    const fates = Fates.of(this.borders);
    if (fates) {
      const never = (type: HexType, low: number): boolean => fates.fate(c.top, type, low).kind === 'never';
      out.never = c.onward('never', never);
      out.sofar = c.onward('sofar', never);
    }
    return out;
  }

  /** The line's fate over every chain, once the levels built show the borders repeating; null before. */
  fate(start: LineAt): Fate | null {
    return Fates.of(this.borders)?.fate(start.level, start.type, start.low) ?? null;
  }
}

/** The links of a seeded chain from a type: the same seed gives the same chain, whatever level the type is at. */
export function chainLinks(type: HexType, seed: number): (i: number) => Link {
  const chain = seededChain(type, seed);
  return (i) => chain.linkAt(i);
}

/**
 * A path as the Meta Explorer's view shows it: a chain whose supertiles
 * from the start's level up to the end's are the path's (below the start,
 * each supertile's first child; above the end, the climb's seeded chain or,
 * climbing over every parent, seeded chain `seed`), opened at the start
 * line; and the end's line or circuit lit down to the start's level, the
 * start line marked.
 *
 * A path that hops to a neighbour leaves its start's chain there: climbing
 * over every parent, the chain is the path's up to the first hop. The view
 * lights a line by its index in the full metatiles, so a depoked line is not
 * lit (`line` null).
 */
export function pathPlace(start: LineAt, steps: readonly PathStep[], end: { readonly level: number; readonly closes: boolean; readonly index: number }, pick: Pick, seed: number, depoked = false): { place: TilingPlace; line: ChainLine | null } {
  const below: Link[] = [];
  let type = start.type;
  for (let l = start.level; l > 0; l--) {
    const child = slotsOf(type)[0];
    below.unshift({ slot: child.slot, parent: type });
    type = child.type;
  }
  // with a fixed seed the path's links are the seeded chain's, and the chain goes on as it
  const hop = steps.findIndex((s) => s.hops.length > 0);
  const links = pick.kind === 'seed' ? below : [...below, ...(hop < 0 ? steps : steps.slice(0, hop)).map((s) => s.link)];
  return {
    place: { chain: { leaf: type, links, seed: pick.kind === 'seed' ? pick.seed : seed }, focus: { level: start.level, low: start.low, open: start.level } },
    line: depoked ? null : { top: end.level, closes: end.closes, index: end.index, from: start.level, mark: start.low },
  };
}
