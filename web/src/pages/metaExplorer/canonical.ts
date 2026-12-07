/**
 * Where a supertile's hexagon sits over its cluster of children, from the
 * supertile's address alone. CANONICAL.md has the statements and proofs.
 *
 * A level-M supertile U has a hexagon (a cell of the level-M lattice) and a
 * cluster (its children, cells of the level-(M − 1) lattice). The level-M
 * lattice lies over the level-(M − 1) lattice under one similarity, and that
 * similarity puts U's hexagon at the point `centreInCluster` of U's own
 * cluster frame. The point depends on the slots U and its ancestors fill
 * and on nothing else, so any supertile can be taken as the root.
 *
 * Everything here is worked out from the substitution tables: the offsets of
 * children inside supertiles one to six levels deep (`patchOffsets`, in
 * integers), split into a part that grows by 4 + √15 every two levels, a
 * part that stays, and a part that shrinks by 4 + √15.
 */
import { HEX_TYPES, childType, edgeParts, gluedPairs, type HexType } from '../../core';
import { chainFrom, chainNode, type Chain, type Link, type Node } from './address';
import { CORNER, add, fx, fy, inverse, mod6, turn, type Fine, type Motion } from './lattice';
import { SCALE, clusterShape, handAt, type Sim } from './shape';

/** A complex number. */
export type C = readonly [number, number];
const cadd = (p: C, q: C): C => [p[0] + q[0], p[1] + q[1]];
const csub = (p: C, q: C): C => [p[0] - q[0], p[1] - q[1]];
const cmul = (p: C, q: C): C => [p[0] * q[0] - p[1] * q[1], p[0] * q[1] + p[1] * q[0]];
const cdiv = (p: C, q: C): C => {
  const d = q[0] * q[0] + q[1] * q[1];
  return [(p[0] * q[0] + p[1] * q[1]) / d, (p[1] * q[0] - p[0] * q[1]) / d];
};
const conj = (p: C): C => [p[0], -p[1]];
const scale = (p: C, k: number): C => [p[0] * k, p[1] * k];
const norm = (p: C): number => Math.hypot(p[0], p[1]);
/** e^(iπk/3). */
const unit = (k: number): C => [Math.cos((k * Math.PI) / 3), Math.sin((k * Math.PI) / 3)];
const UNITS: readonly C[] = [0, 1, 2, 3, 4, 5].map(unit);
const point = (p: Fine): C => [fx(p), fy(p)];

/**
 * A supertile n levels deep, drawn as tiles of hand +1 on the lattice.
 * `corners[type][j]` is vertex j of the supertile; `offsets[type][slot]`
 * places child `slot`'s own (n − 1)-deep drawing inside it. The frame of a
 * drawing is the frame of its tile reached by going down slot 1 every level.
 */
export interface Patch {
  readonly depth: number;
  readonly corners: Readonly<Record<HexType, readonly Fine[]>>;
  /** Null at depth 0, and for the empty slot. */
  readonly offsets: Readonly<Record<HexType, readonly (Motion | null)[]>> | null;
}

const place = (m: Motion, p: Fine): Fine => add(turn(p, m.r), m);

/** The drawings of depth 0 to `depth`, in integers. Throws if a glued pair of child edges does not coincide. */
export function patches(depth: number): Patch[] {
  const first = {} as Record<HexType, Fine[]>;
  for (const t of HEX_TYPES) first[t] = CORNER.slice();
  const out: Patch[] = [{ depth: 0, corners: first, offsets: null }];
  for (let n = 1; n <= depth; n++) {
    const below = out[n - 1].corners;
    const corners = {} as Record<HexType, Fine[]>;
    const offsets = {} as Record<HexType, (Motion | null)[]>;
    for (const type of HEX_TYPES) {
      const at: (Motion | null)[] = new Array(8).fill(null);
      at[1] = { r: 0, a: 0, b: 0 };
      for (let changed = true; changed;) {
        changed = false;
        for (const [x, y] of gluedPairs(type)) for (const [p, q] of [[x, y], [y, x]]) {
          const m = at[p.s];
          if (!m) continue;
          const mine = below[childType(type, p.s) as HexType], theirs = below[childType(type, q.s) as HexType];
          // child edge p.e runs from vertex p.e to p.e + 1; the edge glued to it runs the other way
          const from = place(m, mine[(p.e + 1) % 6]), to = place(m, mine[p.e]);
          const a = theirs[q.e], b = theirs[(q.e + 1) % 6];
          let found: Motion | null = null;
          for (let r = 0; r < 6 && !found; r++) {
            const ta = turn(a, r), tb = turn(b, r);
            if (tb.a - ta.a === to.a - from.a && tb.b - ta.b === to.b - from.b) found = { r, a: from.a - ta.a, b: from.b - ta.b };
          }
          if (!found) throw new Error(`${type}, depth ${n}: glued edges ${p.s}.${p.e} and ${q.s}.${q.e} differ`);
          const had = at[q.s];
          if (!had) { at[q.s] = found; changed = true; } else if (had.r !== found.r || had.a !== found.a || had.b !== found.b) throw new Error(`${type}, depth ${n}: the children do not close up`);
        }
      }
      offsets[type] = at;
      corners[type] = [0, 1, 2, 3, 4, 5].map((j) => {
        // vertex j is where the first child edge of edge j ends, in the child's own direction
        const part = edgeParts(type, j)[0];
        return place(at[part.s]!, below[childType(type, part.s) as HexType][(part.e + 1) % 6]);
      });
    }
    out.push({ depth: n, corners, offsets });
  }
  return out;
}

export interface Constants {
  /** 4 + √15: what offsets grow by over two levels. */
  readonly lambda: number;
  /** By slot: the child's drawing is turned 60°·turn against its parent's when the tiles below have hand +1 at odd depth, and the other way at even depth. */
  readonly turn: readonly number[];
  /**
   * The level-M lattice over the level-(M − 1) one, when the children have
   * hand +1 and the chain's cluster frame is unturned: z ↦ grow·z + shift.
   * |grow|² = lambda.
   */
  readonly grow: C;
  /** The other root: |shrink|² = 1/lambda. */
  readonly shrink: C;
  /** The point of every drawing's frame that the offsets are measured between once their constant part is removed. */
  readonly anchor: C;
  /** The hexagon's centre in the cluster's frame when every ancestor fills slot 1. */
  readonly base: C;
  /** By parent type and slot: the shrinking part of the child's offset at depth 1. */
  readonly kappa: Readonly<Record<HexType, readonly (C | null)[]>>;
}

let cached: Constants | null = null;

/** The constants, from the tables. Throws if the offsets do not split as CANONICAL.md says. */
export function constants(): Constants {
  if (cached) return cached;
  const lambda = SCALE * SCALE, trace = lambda + 1 / lambda;
  const ps = patches(6);
  const off = (n: number, type: HexType, slot: number): C => point(ps[n].offsets![type][slot]!);
  // a sequence x(m) = lambda^m·A + K + lambda^(−m)·B from three terms: its constant and shrinking parts
  const split = (x0: C, x1: C, x2: C): { stays: C; shrinks: C; grows: C } => {
    const stays = scale(cadd(csub(x0, scale(x1, trace)), x2), 1 / (2 - trace));
    const y0 = csub(x0, stays), y1 = csub(x1, stays);
    const shrinks = scale(csub(scale(y0, lambda), y1), 1 / (lambda - 1 / lambda));
    return { stays, shrinks, grows: csub(y0, shrinks) };
  };
  const turnOf: number[] = new Array(8).fill(-1);
  const kappa = {} as Record<HexType, (C | null)[]>;
  let anchor: C | null = null, grow: C | null = null, shrink: C | null = null, growBy = 0, shrinkBy = 0;
  const slots: { type: HexType; slot: number; odd: ReturnType<typeof split>; even: ReturnType<typeof split> }[] = [];
  for (const type of HEX_TYPES) {
    kappa[type] = new Array(8).fill(null);
    for (let slot = 0; slot < 8; slot++) {
      if (!childType(type, slot)) continue;
      const r = ps[1].offsets![type][slot]!.r;
      if (turnOf[slot] < 0) turnOf[slot] = r;
      for (let n = 1; n <= 6; n++) if (ps[n].offsets![type][slot]!.r !== (n % 2 ? r : mod6(-r)) || r !== turnOf[slot]) throw new Error(`${type} slot ${slot}: the turn is not one number per slot`);
      const odd = split(off(1, type, slot), off(3, type, slot), off(5, type, slot));
      const even = split(off(2, type, slot), off(4, type, slot), off(6, type, slot));
      slots.push({ type, slot, odd, even });
      kappa[type][slot] = odd.shrinks;
      if (r !== 0) {
        // stays = anchor·(1 − e^(iπr/3))
        const a = cdiv(odd.stays, csub([1, 0], UNITS[r]));
        if (!anchor) anchor = a;
        else if (norm(csub(a, anchor)) > 1e-9) throw new Error('the constant parts of the offsets are not one anchor');
      } else if (norm(odd.stays) > 1e-9) throw new Error('an unturned child has a constant offset');
      // the growing part at depth 2 is grow·conj(the growing part at depth 1); likewise the shrinking parts
      if (norm(odd.grows) > growBy) { growBy = norm(odd.grows); grow = cdiv(even.grows, conj(odd.grows)); }
      if (norm(odd.shrinks) > shrinkBy) { shrinkBy = norm(odd.shrinks); shrink = cdiv(even.shrinks, conj(odd.shrinks)); }
    }
  }
  if (!anchor || !grow || !shrink) throw new Error('the tables have no turned child');
  for (const s of slots) {
    if (norm(csub(s.even.grows, cmul(grow, conj(s.odd.grows)))) > 1e-9 || norm(csub(s.even.shrinks, cmul(shrink, conj(s.odd.shrinks)))) > 1e-9) throw new Error(`${s.type} slot ${s.slot}: depth 2 is not depth 1 under one map`);
  }
  const base = csub(anchor, cmul(grow, conj(anchor)));
  cached = { lambda, turn: turnOf, grow, shrink, anchor, base, kappa };
  return cached;
}

/** How many links of an address `internal` reads. The rest change it by less than 0.61·0.356^TERMS < 1e-18. */
export const TERMS = 40;

/**
 * The internal coordinate of a supertile: a bounded complex number worked
 * out from the slots it and its ancestors fill, lowest first.
 *
 *     X(U) = e^(−iπ·turn/3) · (kappa + shrink · conj(X(parent of U)))
 *
 * `linkAt(i)` is the link i levels above the supertile's own.
 */
export function internal(linkAt: (i: number) => Link, terms: number = TERMS): C {
  const k = constants();
  let x: C = [0, 0];
  for (let i = terms - 1; i >= 0; i--) {
    const { slot, parent } = linkAt(i);
    x = cmul(UNITS[mod6(-k.turn[slot])], cadd(k.kappa[parent][slot]!, cmul(k.shrink, conj(x))));
  }
  return x;
}

/** The internal coordinate of a child, from its parent's. */
export function internalOfChild(parentX: C, link: Link): C {
  const k = constants();
  return cmul(UNITS[mod6(-k.turn[link.slot])], cadd(k.kappa[link.parent][link.slot]!, cmul(k.shrink, conj(parentX))));
}

/** The links above a level-`level` node: its own, then the chain's. */
export const linksAbove = (chain: Chain, level: number, node: Node) => (i: number): Link => (i < node.up.length ? node.up[i] : chain.linkAt(level + i));

/**
 * The centre of a supertile's hexagon in the frame of its own cluster
 * (`shape.ts`: the child in slot 1 at the origin, unturned), in child
 * sides. `childHand` is the hand of the children.
 */
export function centreInCluster(x: C, childHand: number): C {
  const k = constants();
  const z = cadd(k.base, cmul(csub(k.grow, k.shrink), conj(x)));
  // an unturned hexagon of hand −1 is the mirror image of one of hand +1, turned 60° (`lattice.ts`, `edgeEnds`)
  return childHand > 0 ? z : cmul(UNITS[1], conj(z));
}

/**
 * A supertile's hexagon in the frame of its own cluster: the similarity that
 * takes the unturned hexagon at the origin (side 1, the supertile's hand) to
 * it. Its linear part is a when the children have hand +1 and conj(a) when
 * they have hand −1, for every supertile. Followed by the cluster's
 * placement it is `Layout.sim` after the supertile's own placement, so a
 * renderer can place a hexagon from its supertile alone.
 */
export function hexagonInCluster(x: C, childHand: number): Sim {
  const k = constants();
  const a = cmul(k.grow, UNITS[5]);
  const c = centreInCluster(x, childHand);
  return { re: a[0], im: childHand > 0 ? a[1] : -a[1], cx: c[0], cy: c[1] };
}

const moved = (m: Motion, z: C): C => cadd(cmul(UNITS[m.r], z), point(m));

/** The centre of a level-`level` node's hexagon in the frame of level − 1, given its cluster's placement there. */
export function hexagonCentre(chain: Chain, level: number, node: Node, cluster: Motion): C {
  return moved(cluster, centreInCluster(internal(linksAbove(chain, level, node)), handAt(level - 1)));
}

/** The placement of the chain's level-`level` cluster in the frame of level − 1. */
export function chainCluster(chain: Chain, level: number): Motion {
  return inverse(clusterShape(chain.typeAt(level), handAt(level - 1)).child[chain.linkAt(level - 1).slot]!);
}

/**
 * The similarity from the frame of `level` to the frame of `level − 1`
 * (`Layout.sim`). It reads the chain from `level − 1` up and nothing else.
 */
export function canonicalSim(chain: Chain, level: number): Sim {
  if (level < 1) throw new Error('level 0 has no frame below it');
  const k = constants();
  const cluster = chainCluster(chain, level);
  const a = cmul(k.grow, UNITS[5]);
  const lin = cmul(handAt(level - 1) > 0 ? a : conj(a), UNITS[cluster.r]);
  const c = hexagonCentre(chain, level, chainNode(chain, level), cluster);
  return { re: lin[0], im: lin[1], cx: c[0], cy: c[1] };
}

export const simAfter = (s: Sim, t: Sim): Sim => ({
  re: s.re * t.re - s.im * t.im,
  im: s.im * t.re + s.re * t.im,
  cx: s.re * t.cx - s.im * t.cy + s.cx,
  cy: s.im * t.cx + s.re * t.cy + s.cy,
});

/** The similarity from the frame of `level` to the frame of `to` ≤ level: the product of the levels between. */
export function frameSim(chain: Chain, level: number, to: number = 0): Sim {
  let s: Sim = { re: 1, im: 0, cx: 0, cy: 0 };
  for (let m = to + 1; m <= level; m++) s = simAfter(s, canonicalSim(chain, m));
  return s;
}

/**
 * The centre of the level-`level` hexagon that holds the chain's tile, in
 * the tile's own frame (the tile at the origin, unturned, side 1).
 */
export function positionOf(chain: Chain, level: number): C {
  const s = frameSim(chain, level, 0);
  return [s.cx, s.cy];
}

/**
 * The same tiling with another root: a chain whose level-`level` supertile
 * is `node`. Below `level` it goes down slot 1 (a Delta in every type).
 */
export function chainThrough(chain: Chain, level: number, node: Node): Chain {
  const above = linksAbove(chain, level, node);
  return chainFrom(level === 0 ? node.type : 'Delta', (i) => {
    if (i < level - 1) return { slot: 1, parent: 'Delta' };
    if (i === level - 1) return { slot: 1, parent: node.type };
    return above(i - level);
  });
}
