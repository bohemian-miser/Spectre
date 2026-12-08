/**
 * The tiling the Meta Explorer shows: a chain (where it is in the
 * hierarchy), a rule and combination (its strands), and from those the two
 * things a frame is made of.
 *
 *  - `tiles(L, …)`: the level-L metatile view, every level-L supertile as a
 *    hexagon with one line per strand through it.
 *  - `morph(L)`: the level-(L + 1) supertiles as they morph from their
 *    level-L children into their own hexagons (`cluster.ts`).
 *
 * Coordinates are per level. The level-L frame has the chain's level-L
 * supertile as the hexagon at the origin with side 1, so numbers stay small
 * at any level. `morph(L).sim` takes the level-(L + 1) frame into the
 * level-L frame; a morph's t = 1 picture is the level-(L + 1) metatile view
 * under that map.
 */
import type { HexType } from '../../core';
import type { Chain } from './address';
import type { Borders, End } from './borders';
import { buildCluster, type ClusterSource, type MorphCell, type MorphCluster, type Samples, type Spacing } from './cluster';
import { lineShape, sidesApart, type LineShape } from './curves';
import { Layout, type Placed } from './layout';
import { crossingOn, edgeEnds, fineKey, fx, fy, inwardNormal, type Motion } from './lattice';
import { SCALE, handAt, simInverse, type Sim } from './shape';

export interface MetatileLine {
  /** Border positions, p < q, and the edge and crossing of each. */
  readonly p: number;
  readonly q: number;
  readonly from: End;
  readonly to: End;
  readonly shape: LineShape;
}

export interface Metatile {
  readonly key: string;
  readonly type: HexType;
  readonly at: Motion;
  readonly hand: number;
  /** x, y of vertex 0 to 5 (vertex j starts edge j). */
  readonly corners: Float64Array;
  readonly lines: readonly MetatileLine[];
}

/** A level-`level` supertile of this type placed by `at`, as a metatile in that level's frame. */
export function metatile(borders: Borders, level: number, key: string, type: HexType, at: Motion, straight = false): Metatile {
  const hand = handAt(level);
  const corners = new Float64Array(12);
  for (let j = 0; j < 6; j++) {
    const v = edgeEnds(at, hand, j).start;
    corners[2 * j] = fx(v); corners[2 * j + 1] = fy(v);
  }
  const perEdge = borders.state(level)[type].perEdge;
  const a = [0, 0], b = [0, 0];
  const lines = borders.lines(level, type).map((l) => {
    const ea = edgeEnds(at, hand, l.from.j), eb = edgeEnds(at, hand, l.to.j);
    crossingOn(ea.start, ea.end, l.from.i, perEdge[l.from.j], a, 0);
    crossingOn(eb.start, eb.end, l.to.i, perEdge[l.to.j], b, 0);
    const na = inwardNormal(ea.start, ea.end, at), nb = inwardNormal(eb.start, eb.end, at);
    return { ...l, shape: lineShape(a[0], a[1], b[0], b[1], na.x, na.y, nb.x, nb.y, sidesApart(l.from.j, l.to.j), straight) };
  });
  return { key, type, at, hand, corners, lines };
}

/** What the clusters of level L made of children of a type are built from, and where their crossings sit at t = 1. */
export type Geometry = (level: number, type: HexType) => { readonly source: ClusterSource; readonly spacing?: (side: number) => Spacing };

export class MorphLevel {
  /** The level-(L + 1) layout. */
  readonly layout: Layout;
  /** From the level-(L + 1) frame to the level-L frame, and back. */
  readonly sim: Sim;
  readonly back: Sim;
  private readonly built = new Map<string, MorphCluster>();
  /** Level-L cell (as a lattice key) to the cluster and child there. */
  private readonly cellAt = new Map<string, { cluster: MorphCluster; cell: MorphCell }>();

  constructor(private readonly tiling: MetaTiling, readonly level: number) {
    this.layout = tiling.layout(level + 1);
    this.sim = this.layout.sim!;
    this.back = simInverse(this.sim);
  }

  cluster(p: Placed): MorphCluster {
    let c = this.built.get(p.key);
    if (!c) {
      const g = this.tiling.geometry?.(this.level, p.node.type);
      c = buildCluster(g?.source ?? this.tiling.borders, { key: p.key, node: p.node, type: p.node.type, level: this.level, at: p.at, hand: this.layout.hand, cluster: p.cluster!, sim: this.sim, samples: this.tiling.samples, straight: this.tiling.straight, spacing: g?.spacing });
      this.built.set(p.key, c);
      for (const cell of c.cells) this.cellAt.set(fineKey(cell.at), { cluster: c, cell });
    }
    return c;
  }

  /** The clusters whose hexagons, at t = 1, are centred within `radius` of (x, y); both in the level-L frame. In key order, whatever was built before. */
  near(x: number, y: number, radius: number): MorphCluster[] {
    const b = this.back;
    const X = b.re * x - b.im * y + b.cx, Y = b.im * x + b.re * y + b.cy;
    return this.layout.within(X, Y, radius / SCALE).sort((p, q) => (p.key < q.key ? -1 : p.key > q.key ? 1 : 0)).map((p) => this.cluster(p));
  }

  /** The cluster and child whose level-L hexagon is the given cell, building round (x, y) if need be; null if it is out of reach. */
  childAt(cell: string, x: number, y: number): { cluster: MorphCluster; cell: MorphCell } | null {
    let hit = this.cellAt.get(cell);
    if (!hit) {
      this.near(x, y, 3 * SCALE);
      hit = this.cellAt.get(cell);
    }
    return hit ?? null;
  }

  clusters(): Iterable<MorphCluster> { return this.built.values(); }
}

export class MetaTiling {
  private readonly layouts = new Map<number, Layout>();
  private readonly morphs = new Map<number, MorphLevel>();

  /**
   * `samples`: segments each child line is drawn with, a number or a rule
   * (`cluster.ts`, `Samples`). `straight`: lines as straight segments.
   * `geometry`: what a level's clusters are built from, when not the full
   * borders (the Depoked mode: `depokedLevels.ts`); the camera moves with
   * the clusters drawn.
   */
  constructor(readonly chain: Chain, readonly borders: Borders, readonly samples: Samples = 12, readonly straight = false, public geometry: Geometry | null = null) {}

  /** Build the clusters from another source from now on. */
  setGeometry(g: Geometry | null): void { this.geometry = g; this.morphs.clear(); }

  layout(level: number): Layout {
    let l = this.layouts.get(level);
    if (!l) this.layouts.set(level, (l = new Layout(this.chain, level)));
    return l;
  }

  morph(level: number): MorphLevel {
    let m = this.morphs.get(level);
    if (!m) this.morphs.set(level, (m = new MorphLevel(this, level)));
    return m;
  }

  /** The level-L metatiles centred within `radius` of (x, y), in the level-L frame. */
  tiles(level: number, x: number, y: number, radius: number): Metatile[] {
    return this.layout(level).within(x, y, radius).map((p) => metatile(this.borders, level, p.key, p.node.type, p.at, this.straight));
  }

  /** Drop what is kept for levels outside [lo, hi]: layouts and built clusters. */
  keep(lo: number, hi: number): void {
    for (const k of [...this.layouts.keys()]) if (k < lo || k > hi + 1) this.layouts.delete(k);
    for (const k of [...this.morphs.keys()]) if (k < lo || k > hi) this.morphs.delete(k);
  }

  /** Levels with a layout in memory. */
  held(): number { return this.layouts.size; }
}
