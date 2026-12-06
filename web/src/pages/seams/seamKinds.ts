/**
 * Infinite seams and infinite vertex stars of the hexagon substitution.
 *
 * In most tilings every tile's supertiles grow to cover the plane. In some,
 * they stop short: the union of a tile's supertiles is an infinite-level
 * supertile with a boundary, and the plane is two or more of them, glued
 * along walls that lie on the outline of a supertile at every level.
 *
 * A **wall** is seen level by level as a `Pair` of `core/seam.ts`: edge j of
 * a level-n supertile of type T glued to edge jj of one of type U. One level
 * up, the near supertile takes a parent link, and the pair either meets in a
 * common parent (the seam was finite) or becomes a pair one level up with a
 * far parent link (`growPair`). An infinite wall is an infinite sequence of
 * pairs, each grown from the last. So the walls are the infinite paths of a
 * finite graph on pairs, and they live on its largest subgraph in which
 * every pair has a way on (`wallGraph`). Its strongly connected components
 * are the **kinds** of wall: a wall's pairs end up in one component and
 * stay there (a path in a finite graph enters a last component).
 *
 * A **corner** of a level-n supertile is kept by a parent link when it is a
 * corner of the parent too (`cornerUp`). An **infinite vertex star** is a
 * point that is a corner of every supertile round it at every level: three
 * supertiles meeting at a kept corner each, pairwise glued along walls that
 * grow consistently (`starGraph`).
 *
 * No combination enters here: the walls and stars are the substitution's.
 */
import { HEX_TYPES, childType, edgeClass, edgeParts, growPair, pairKey, type HexType, type Link, type Pair } from '../../core';

export const parentsOf = (t: HexType): Link[] => {
  const out: Link[] = [];
  for (const P of HEX_TYPES) for (let s = 0; s < 8; s++) if (childType(P, s) === t) out.push({ slot: s, parent: P });
  return out;
};

/** Every pair of edges of opposite class: edge j of T glued to edge jj of U. */
export function allPairs(): Pair[] {
  const out: Pair[] = [];
  for (const T of HEX_TYPES) for (let j = 0; j < 6; j++) for (const U of HEX_TYPES) for (let jj = 0; jj < 6; jj++) {
    if (edgeClass(U, jj) === -edgeClass(T, j)) out.push({ near: T, j, far: U, jj });
  }
  return out;
}

/** One step of a wall: the near and far parent links, and the pair one level up. */
export interface WallStep {
  readonly near: Link;
  readonly far: Link;
  readonly to: Pair;
}

export interface WallGraph {
  /** Pairs on some infinite wall, by key. */
  readonly pairs: ReadonlyMap<string, Pair>;
  /** Steps from each such pair that stay on an infinite wall. */
  readonly steps: ReadonlyMap<string, readonly WallStep[]>;
  /** Strongly connected components, each a list of pair keys; `closed` when it has a cycle. */
  readonly components: readonly { readonly keys: readonly string[]; readonly closed: boolean }[];
  /** Component index of each pair. */
  readonly componentOf: ReadonlyMap<string, number>;
}

/** Strongly connected components (Tarjan, iterative), each with whether it carries a cycle. */
export function components(nodes: readonly string[], next: (k: string) => readonly string[]): { keys: string[]; closed: boolean }[] {
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const out: { keys: string[]; closed: boolean }[] = [];
  let counter = 0;
  for (const root of nodes) {
    if (index.has(root)) continue;
    const work: { v: string; i: number }[] = [{ v: root, i: 0 }];
    index.set(root, counter);
    low.set(root, counter++);
    stack.push(root);
    onStack.add(root);
    while (work.length) {
      const top = work[work.length - 1];
      const ns = next(top.v);
      if (top.i < ns.length) {
        const w = ns[top.i++];
        if (!index.has(w)) {
          index.set(w, counter);
          low.set(w, counter++);
          stack.push(w);
          onStack.add(w);
          work.push({ v: w, i: 0 });
        } else if (onStack.has(w)) low.set(top.v, Math.min(low.get(top.v)!, index.get(w)!));
        continue;
      }
      work.pop();
      if (work.length) {
        const up = work[work.length - 1].v;
        low.set(up, Math.min(low.get(up)!, low.get(top.v)!));
      }
      if (low.get(top.v) === index.get(top.v)) {
        const keys: string[] = [];
        let w: string;
        do {
          w = stack.pop()!;
          onStack.delete(w);
          keys.push(w);
        } while (w !== top.v);
        const inside = new Set(keys);
        const closed = keys.length > 1 || next(keys[0]).includes(keys[0]);
        out.push({ keys: keys.filter((k) => inside.has(k)), closed });
      }
    }
  }
  return out;
}

/** The largest set of nodes each with a successor in the set. */
function infiniteCore<K>(nodes: readonly K[], key: (k: K) => string, succ: (k: K) => readonly K[]): Set<string> {
  const alive = new Set(nodes.map(key));
  for (let changed = true; changed;) {
    changed = false;
    for (const n of nodes) {
      const k = key(n);
      if (alive.has(k) && !succ(n).some((m) => alive.has(key(m)))) {
        alive.delete(k);
        changed = true;
      }
    }
  }
  return alive;
}

let wallCache: WallGraph | null = null;

/** The pairs on infinite walls, their steps and the kinds of wall. */
export function wallGraph(): WallGraph {
  if (wallCache) return wallCache;
  const all = allPairs();
  const raw = new Map<string, WallStep[]>();
  for (const p of all) {
    const out: WallStep[] = [];
    for (const l of parentsOf(p.near)) for (const g of growPair(p, l)) if (g.kind === 'pair') out.push({ near: l, far: g.farLink, to: g.pair });
    raw.set(pairKey(p), out);
  }
  const alive = infiniteCore(all, pairKey, (p) => raw.get(pairKey(p))!.map((s) => s.to));
  const pairs = new Map(all.filter((p) => alive.has(pairKey(p))).map((p) => [pairKey(p), p]));
  const steps = new Map([...pairs.keys()].map((k) => [k, raw.get(k)!.filter((s) => alive.has(pairKey(s.to)))]));
  const comps = components([...pairs.keys()], (k) => steps.get(k)!.map((s) => pairKey(s.to)));
  const componentOf = new Map<string, number>();
  comps.forEach((c, i) => c.keys.forEach((k) => componentOf.set(k, i)));
  wallCache = { pairs, steps, components: comps, componentOf };
  return wallCache;
}

/** The pair seen from the other side. */
export const flipPair = (p: Pair): Pair => ({ near: p.far, j: p.jj, far: p.near, jj: p.j });

/**
 * Where edge j of a child at slot s sits on its parent's outline: the
 * parent's edge and the position along it (i of n), or null when the edge
 * is glued inside the parent.
 */
export function onParentEdge(P: HexType, s: number, j: number): { edge: number; i: number; n: number } | null {
  for (let k = 0; k < 6; k++) {
    const parts = edgeParts(P, k);
    const i = parts.findIndex((x) => x.s === s && x.e === j);
    if (i >= 0) return { edge: k, i, n: parts.length };
  }
  return null;
}

/**
 * The corner of the parent that corner c of the child at slot s is, or null.
 * Corner c of a supertile is where its edge c - 1 ends and edge c starts.
 * A parent's edge runs through its children's edges reversed, so parent
 * corner c is the child corner e when the last part of parent edge c - 1 is
 * child edge e and the first part of parent edge c is child edge e - 1 of
 * the same child.
 */
export function cornerUp(P: HexType, s: number, c: number): number | null {
  for (let k = 0; k < 6; k++) {
    const before = edgeParts(P, (k + 5) % 6);
    const after = edgeParts(P, k);
    const a = before[before.length - 1], b = after[0];
    if (a.s === s && b.s === s && a.e === c && b.e === (c + 5) % 6) return k;
  }
  return null;
}

/** Corners kept at every level: (type, corner) with a parent link keeping it a corner, into the set, for ever. */
export function cornerGraph(): { keys: Set<string>; steps: Map<string, { link: Link; to: string }[]>; components: { keys: string[]; closed: boolean }[] } {
  const nodes: { t: HexType; c: number }[] = HEX_TYPES.flatMap((t) => [0, 1, 2, 3, 4, 5].map((c) => ({ t, c })));
  const key = (n: { t: HexType; c: number }): string => `${n.t}.${n.c}`;
  const succ = (n: { t: HexType; c: number }) =>
    parentsOf(n.t).flatMap((l) => {
      const c = cornerUp(l.parent, l.slot, n.c);
      return c === null ? [] : [{ t: l.parent, c, link: l }];
    });
  const alive = infiniteCore(nodes, key, succ);
  const steps = new Map<string, { link: Link; to: string }[]>();
  for (const n of nodes) if (alive.has(key(n))) steps.set(key(n), succ(n).filter((m) => alive.has(key(m))).map((m) => ({ link: m.link, to: key(m) })));
  const comps = components([...steps.keys()], (k) => steps.get(k)!.map((s) => s.to));
  return { keys: alive, steps, components: comps };
}

/**
 * A vertex star: three supertiles round a point, each at a corner, each
 * glued to the next along the edge at that corner. `walls[i]` glues supertile
 * i to supertile i + 1 (mod 3): `walls[i].near` is supertile i's type, its
 * edge `j` one of the two at its corner, and `far`, `jj` supertile i + 1's.
 */
export interface Star {
  readonly corners: readonly { readonly t: HexType; readonly c: number }[];
  readonly walls: readonly Pair[];
}

export const starKey = (s: Star): string => s.corners.map((x, i) => `${x.t}.${x.c}:${s.walls[i].j}>${s.walls[i].jj}`).join(' ');

/** The two edges at corner c. */
const atCorner = (c: number): [number, number] => [(c + 5) % 6, c];

/** Every star at one level: three corners, each corner's two edges glued to the neighbours', classes opposed. */
export function allStars(): Star[] {
  const corners = HEX_TYPES.flatMap((t) => [0, 1, 2, 3, 4, 5].map((c) => ({ t, c })));
  const out: Star[] = [];
  for (const a of corners) for (const b of corners) for (const c of corners) {
    const cs = [a, b, c];
    // all supertiles of a level have one handedness: going round the point,
    // each glues the edge ending at its corner to the edge starting at the
    // next one's (mask 0), or, listed the other way round, the reverse (mask 7)
    for (const mask of [0, 7]) {
      const walls: Pair[] = [];
      let ok = true;
      for (let i = 0; i < 3 && ok; i++) {
        const me = cs[i], nx = cs[(i + 1) % 3];
        const j = atCorner(me.c)[(mask >> i) & 1];
        const jj = atCorner(nx.c)[1 - ((mask >> ((i + 1) % 3)) & 1)];
        if (edgeClass(nx.t, jj) !== -edgeClass(me.t, j)) ok = false;
        walls.push({ near: me.t, j, far: nx.t, jj });
      }
      if (ok) out.push({ corners: cs, walls });
    }
  }
  // one star per rotation class
  const seen = new Set<string>();
  return out.filter((s) => {
    const keys = [0, 1, 2].map((r) => starKey({ corners: [0, 1, 2].map((i) => s.corners[(i + r) % 3]), walls: [0, 1, 2].map((i) => s.walls[(i + r) % 3]) }));
    const k = keys.sort()[0];
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * The stars one level up: a parent link for each supertile that keeps its
 * corner a corner, such that each wall grows (`growPair` with the near
 * supertile's link) into a pair whose far link is the next supertile's.
 */
export function starUp(s: Star): { links: Link[]; to: Star }[] {
  const options = s.corners.map((x) => parentsOf(x.t).filter((l) => cornerUp(l.parent, l.slot, x.c) !== null));
  const out: { links: Link[]; to: Star }[] = [];
  for (const l0 of options[0]) for (const l1 of options[1]) for (const l2 of options[2]) {
    const links = [l0, l1, l2];
    const walls: Pair[] = [];
    let ok = true;
    for (let i = 0; i < 3 && ok; i++) {
      const g = growPair(s.walls[i], links[i]).find((x) => x.kind === 'pair' && x.farLink.slot === links[(i + 1) % 3].slot && x.farLink.parent === links[(i + 1) % 3].parent);
      if (!g || g.kind !== 'pair') ok = false;
      else walls.push(g.pair);
    }
    if (!ok) continue;
    const corners = s.corners.map((x, i) => ({ t: links[i].parent, c: cornerUp(links[i].parent, links[i].slot, x.c)! }));
    // the grown walls must leave from the new corners
    const ends = walls.every((w, i) => w.j === atCorner(corners[i].c)[0] && w.jj === atCorner(corners[(i + 1) % 3].c)[1]);
    const starts = walls.every((w, i) => w.j === atCorner(corners[i].c)[1] && w.jj === atCorner(corners[(i + 1) % 3].c)[0]);
    if (!ends && !starts) continue;
    out.push({ links, to: { corners, walls } });
  }
  return out;
}

/** The stars kept at every level, their steps and kinds. */
export function starGraph(): { stars: Map<string, Star>; steps: Map<string, { links: Link[]; to: string }[]>; components: { keys: string[]; closed: boolean }[] } {
  const all = allStars();
  const canon = (s: Star): string => [0, 1, 2].map((r) => starKey({ corners: [0, 1, 2].map((i) => s.corners[(i + r) % 3]), walls: [0, 1, 2].map((i) => s.walls[(i + r) % 3]) })).sort()[0];
  const byKey = new Map(all.map((s) => [canon(s), s]));
  const raw = new Map<string, { links: Link[]; to: string }[]>();
  for (const [k, s] of byKey) raw.set(k, starUp(s).map((x) => ({ links: x.links, to: canon(x.to) })));
  const nodes = [...byKey.keys()];
  const alive = infiniteCore(nodes, (k) => k, (k) => raw.get(k)!.map((x) => x.to).filter((t) => byKey.has(t)));
  const stars = new Map([...byKey].filter(([k]) => alive.has(k)));
  const steps = new Map([...stars.keys()].map((k) => [k, raw.get(k)!.filter((x) => alive.has(x.to))]));
  const comps = components([...stars.keys()], (k) => steps.get(k)!.map((x) => x.to));
  return { stars, steps, components: comps };
}
