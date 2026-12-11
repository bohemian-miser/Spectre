/**
 * Patches round infinite seams: the three supertiles of each kind of
 * infinite vertex star, and the two supertiles of each pair on an infinite
 * wall, at any level, as `Patch`es for `straddle.ts`.
 *
 * A level-n star or wall pair is the n-fold inflation of the same
 * configuration of tiles, so it is legal at every level once it occurs
 * among the tiles of some supertile (`starsAtLevel0`; for wall pairs,
 * `meetingOf` in `core/seam.ts`).
 */
import { HEX_TYPES, childType, neighbour, pairKey, type Address, type HexType, type Link, type Pair } from '../../core';
import { starGraph, wallGraph, type Star } from './seamKinds';
import type { Patch } from './straddle';

/** One star per kind (closed component of `starGraph`), named by its types. */
export function starKinds(): { name: string; star: Star; period: number }[] {
  const g = starGraph();
  return g.components.filter((c) => c.closed).map((c) => {
    const star = g.stars.get(c.keys.sort()[0])!;
    const name = star.corners.map((x) => x.t).join('-');
    return { name, star, period: c.keys.length };
  });
}

/** The level-n patch of a star: its three supertiles, each wall a weld. */
export function patchOfStar(level: number, star: Star): Patch {
  return {
    level,
    pieces: star.corners.map((x) => x.t),
    welds: star.walls.map((w, i) => ({ a: i, ea: w.j, b: (i + 1) % 3, eb: w.jj })),
  };
}

/** The level-n patch of the star kind whose first type is `first`. */
export function starPatch(level: number, first: HexType): Patch {
  const k = starKinds().find((s) => s.star.corners.some((x) => x.t === first));
  if (!k) throw new Error(`no star kind with a ${first}`);
  return patchOfStar(level, k.star);
}

/** Pairs on the cycles of infinite walls (closed components), each wall once (a pair and its flip are one wall). */
export function wallPairs(): Pair[] {
  const g = wallGraph();
  const seen = new Set<string>();
  const out: Pair[] = [];
  for (const c of g.components) {
    if (!c.closed) continue;
    for (const k of c.keys) {
      const p = g.pairs.get(k)!;
      const flip = pairKey({ near: p.far, j: p.jj, far: p.near, jj: p.j });
      if (seen.has(k) || seen.has(flip)) continue;
      seen.add(k);
      out.push(p);
    }
  }
  return out;
}

/** The level-n patch of a wall pair: two supertiles, one weld. */
export const patchOfPair = (level: number, p: Pair): Patch => ({ level, pieces: [p.near, p.far], welds: [{ a: 0, ea: p.j, b: 1, eb: p.jj }] });

/** Every tile of a level-`level` supertile of `root`, as addresses. */
function* tilesOf(root: HexType, level: number): Generator<Address> {
  const path: Link[] = [];
  function* down(t: HexType, m: number): Generator<Address> {
    if (m === 0) {
      yield { leaf: t, path: [...path].reverse() };
      return;
    }
    for (let s = 0; s < 8; s++) {
      const c = childType(t, s);
      if (!c) continue;
      path.push({ slot: s, parent: t });
      yield* down(c, m - 1);
      path.pop();
    }
  }
  yield* down(root, level);
}

const sameAddress = (a: Address, b: Address): boolean =>
  a.leaf === b.leaf && a.path.length === b.path.length && a.path.every((l, i) => l.slot === b.path[i].slot && l.parent === b.path[i].parent);

/**
 * How often each star kind occurs among the tiles of the level-`level`
 * supertiles (every root type): a tile of the star's first type whose
 * neighbours across its two corner edges, and theirs, close up as the star
 * glues them, all inside the supertile.
 */
export function starsAtLevel0(level: number): { kinds: string[]; count: Map<string, number> } {
  const kinds = starKinds();
  const count = new Map(kinds.map((k) => [k.name, 0]));
  for (const root of HEX_TYPES) {
    for (const a of tilesOf(root, level)) {
      for (const k of kinds) {
        const { corners, walls } = k.star;
        if (a.leaf !== corners[0].t) continue;
        let at: Address = a;
        let ok = true;
        for (let i = 0; i < 3 && ok; i++) {
          const nb = neighbour(at, walls[i].j);
          if (!nb.ok || nb.address.leaf !== corners[(i + 1) % 3].t || nb.edge !== walls[i].jj) ok = false;
          else at = nb.address;
        }
        if (ok && sameAddress(at, a)) count.set(k.name, count.get(k.name)! + 1);
      }
    }
  }
  return { kinds: kinds.map((k) => k.name), count };
}
