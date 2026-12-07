/**
 * One level laid out as hexagons: every level-M supertile near the chain's
 * own, as a cell of the hexagon lattice with a turn. The chain's supertile
 * is the cell at the origin, unturned; the rest follow from which edge
 * meets which (`across`). The layout grows where it is asked to and keeps
 * what it has placed.
 *
 * For M ≥ 1 each supertile also carries the placement of its cluster of
 * children in the frame of level M − 1, and the layout carries the map from
 * its own frame into that one (`sim`).
 */
import { edgeParts, type HexType } from '../../core';
import { across, chainNode, nodeKey, type Chain, type Node } from './address';
import { IDENTITY, STEP, acrossEdge, compose, facing, fineKey, fx, fy, inverse, sameMotion, type Motion } from './lattice';
import { INFLATION, clusterShape, handAt, type Sim } from './shape';

/** How many cells out from the chain's supertile the shift of `sim` is averaged over. */
export const PIN_REACH = 2;

export interface Placed {
  readonly node: Node;
  readonly key: string;
  /** Placement in this level's frame. */
  readonly at: Motion;
  /** Placement of the cluster's frame (`shape.ts`) in the frame one level down; null at level 0. */
  readonly cluster: Motion | null;
}

export class Layout {
  readonly hand: number;
  readonly byKey = new Map<string, Placed>();
  readonly byCell = new Map<string, Placed>();
  private readonly open = new Map<string, Placed>();
  /** From this level's frame to the frame one level down; null at level 0. */
  readonly sim: Sim | null;

  /** `sim`: the similarity to the frame below, where it is already settled; left out, `pin` works it out. */
  constructor(readonly chain: Chain, readonly level: number, sim?: Sim | null) {
    this.hand = handAt(level);
    const node = chainNode(chain, level);
    let cluster: Motion | null = null;
    if (level > 0) cluster = inverse(clusterShape(node.type, -this.hand).child[chain.linkAt(level - 1).slot]!);
    this.put({ node, key: nodeKey(node), at: IDENTITY, cluster });
    this.sim = level > 0 ? (sim ?? this.pin(node.type, cluster!)) : null;
  }

  /**
   * The similarity from this level's frame to the one below. Its linear part
   * is the inflation, turned to suit how the chain's supertile is turned in
   * each frame. Its shift makes the hexagons of the chain's supertile and of
   * the supertiles within `PIN_REACH` cells of it sit, on average, on the
   * mean of their children's centres.
   */
  private pin(type: HexType, cluster: Motion): Sim {
    const shape = clusterShape(type, -this.hand);
    const ang = ((shape.turn + cluster.r) * Math.PI) / 3;
    const im0 = -this.hand * INFLATION.im;
    const re = INFLATION.re * Math.cos(ang) - im0 * Math.sin(ang);
    const im = INFLATION.re * Math.sin(ang) + im0 * Math.cos(ang);
    const reach = PIN_REACH * Math.sqrt(3) + 0.01;
    let cx = 0, cy = 0, n = 0;
    for (const p of this.within(0, 0, reach).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))) {
      const sh = clusterShape(p.node.type, -this.hand);
      const c = Math.cos((p.cluster!.r * Math.PI) / 3), s = Math.sin((p.cluster!.r * Math.PI) / 3);
      const mx = c * sh.mx - s * sh.my + fx(p.cluster!), my = s * sh.mx + c * sh.my + fy(p.cluster!);
      cx += mx - (re * fx(p.at) - im * fy(p.at));
      cy += my - (im * fx(p.at) + re * fy(p.at));
      n++;
    }
    return { re, im, cx: cx / n, cy: cy / n };
  }

  private put(p: Placed): void {
    this.byKey.set(p.key, p);
    this.byCell.set(fineKey(p.at), p);
    this.open.set(p.key, p);
  }

  /** Place the six supertiles round one. */
  private expand(p: Placed): void {
    this.open.delete(p.key);
    for (let j = 0; j < 6; j++) {
      const d = facing(p.at, this.hand, j);
      const cell = fineKey({ a: p.at.a + STEP[d].a, b: p.at.b + STEP[d].b });
      if (this.byCell.has(cell)) continue;
      const nb = across(this.chain, this.level, p.node, j);
      if (!nb) continue;
      const at = acrossEdge(p.at, this.hand, j, nb.edge);
      let cluster: Motion | null = null;
      if (p.cluster) {
        // the first child edge of our edge j meets the last child edge of theirs
        const mine = edgeParts(p.node.type, j), theirs = edgeParts(nb.node.type, nb.edge);
        if (mine.length !== theirs.length) throw new Error('two supertiles meet along edges of different lengths');
        const a = mine[0], b = theirs[theirs.length - 1];
        const child = compose(p.cluster, clusterShape(p.node.type, -this.hand).child[a.s]!);
        const met = acrossEdge(child, -this.hand, a.e, b.e);
        cluster = compose(met, inverse(clusterShape(nb.node.type, -this.hand).child[b.s]!));
      }
      const key = nodeKey(nb.node);
      const had = this.byKey.get(key);
      if (had) {
        if (!sameMotion(had.at, at)) throw new Error('the layout does not close up');
        continue;
      }
      this.put({ node: nb.node, key, at, cluster });
    }
  }

  /** Place every supertile whose centre is within `radius` of (x, y), in this level's frame. */
  ensure(x: number, y: number, radius: number): void {
    const r2 = radius * radius;
    for (;;) {
      let todo: Placed[] = [];
      let nearest: Placed | null = null, nd = Infinity;
      for (const p of this.open.values()) {
        const d = (fx(p.at) - x) ** 2 + (fy(p.at) - y) ** 2;
        if (d <= r2) todo.push(p);
        if (d < nd) { nd = d; nearest = p; }
      }
      if (todo.length === 0) {
        // nothing open in reach: done if a placed supertile is, else walk toward the disc
        if (nd <= r2 || !nearest) return;
        let inside = false;
        for (const p of this.byKey.values()) if ((fx(p.at) - x) ** 2 + (fy(p.at) - y) ** 2 <= r2) { inside = true; break; }
        if (inside) return;
        todo = [nearest];
      }
      for (const p of todo) this.expand(p);
    }
  }

  /** The placed supertiles with centres within `radius` of (x, y). */
  within(x: number, y: number, radius: number): Placed[] {
    this.ensure(x, y, radius);
    const out: Placed[] = [];
    const r2 = radius * radius;
    for (const p of this.byKey.values()) if ((fx(p.at) - x) ** 2 + (fy(p.at) - y) ** 2 <= r2) out.push(p);
    return out;
  }

  size(): number { return this.byKey.size; }
}
