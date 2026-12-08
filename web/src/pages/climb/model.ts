/**
 * What the Climb page shows, worked out from the hierarchy library
 * (`lib/hierarchy/`): each level's metatiles, a line's climb through the
 * levels above it, one path of that climb, and the supertile a path step is
 * in, as a mesh for the Meta Explorer's renderer. Runs in the page's worker.
 */
import { HEX_TYPES, type HexType } from '../../core';
import { Borders } from '../../lib/hierarchy/borders';
import { circuitPieces, down, type Link } from '../../lib/hierarchy/climb';
import { Fates, type Fate } from '../../lib/hierarchy/fates';
import { Climb, type ClimbLevel, type LineAt, type Mode } from '../../lib/hierarchy/graph';
import { seededChain } from '../metaExplorer/address';
import { packMesh, lineSamples, type PackedMesh } from '../metaExplorer/view/engine';
import { localCluster } from '../metaExplorer/view/local';
import { INFLATION, clusterShape, handAt } from '../metaExplorer/shape';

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

/** A step of a path: the line at a level and the link out of it to the next level. */
export interface PathStep { readonly line: LineAt; readonly link: Link }

/** The supertile of one step drawn by the Meta Explorer's renderer, and what to light in it. */
export interface Supertile {
  /** The level of the children; the supertile is one level up. */
  readonly level: number;
  readonly type: HexType;
  readonly mesh: PackedMesh;
  /** The map from the hexagon's frame to the children's frame (re, im, tx, ty). */
  readonly to: readonly [number, number, number, number];
  /** The strand lit (index among the mesh's strands), or the circuit (index among its circuits); −1 for none. */
  readonly strand: number;
  readonly loop: number;
  /** Which child line of that strand or circuit the path comes up through; −1 for none. */
  readonly piece: number;
}

export class ClimbModel {
  readonly borders: Borders;

  constructor(readonly rule: readonly number[], readonly combo: string) {
    this.borders = new Borders(rule, combo);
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

  /** The line's fate over every chain, once the levels built show the borders repeating; null before. */
  fate(start: LineAt): Fate | null {
    return Fates.of(this.borders)?.fate(start.level, start.type, start.low) ?? null;
  }

  /**
   * The supertile at `level` + 1 of a path, drawn from its level-`level`
   * children: the parent's line or circuit `end` lit, and the child line the
   * path comes up through.
   */
  supertile(level: number, type: HexType, end: { readonly closes: boolean; readonly index: number }, from: { readonly slot: number; readonly low: number } | null, unit: number): Supertile {
    const cluster = localCluster(this.borders, level, type, lineSamples(unit));
    const mesh = packMesh(`${level}.${type}`, cluster);
    const comp = this.borders.composition(level, type);
    let strand = -1, loop = -1, piece = -1;
    const pieces = end.closes ? circuitPieces(this.borders, level, type, end.index) : down(this.borders, level, type, end.index);
    if (end.closes) loop = end.index;
    else strand = comp.routes.findIndex((r) => r.from === end.index);
    if (from) piece = pieces.findIndex((x) => x.slot === from.slot && Math.min(x.p, x.q) === from.low);
    // the mesh's pieces run in the order of the composition's crossings entered, from the route's lower end
    const h = -handAt(level + 1);
    const shape = clusterShape(type, h);
    const a = h > 0 ? INFLATION : { re: INFLATION.re, im: -INFLATION.im };
    const c = Math.cos((shape.turn * Math.PI) / 3), s = Math.sin((shape.turn * Math.PI) / 3);
    return { level, type, mesh, to: [a.re * c - a.im * s, a.re * s + a.im * c, shape.mx, shape.my], strand, loop, piece };
  }
}

/** The links of a seeded chain from a type: the same seed gives the same chain, whatever level the type is at. */
export function chainLinks(type: HexType, seed: number): (i: number) => Link {
  const chain = seededChain(type, seed);
  return (i) => chain.linkAt(i);
}
