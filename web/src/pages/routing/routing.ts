/**
 * Routing matrices: where a strand goes through a supertile, edge to edge.
 *
 * A tile has at most one crossing per edge. Grown k levels, each edge of the
 * supertile carries many crossings; a **match** (`findMatch` in
 * `strongHarmonics/lines.ts`, from level 0 to level k) picks one of them to
 * stand for the tile's crossing on that edge, consistently across edges that
 * supertiles share. The **routing** of a type T at level k sends edge e to
 * the edge f by which the strand from e's matched crossing leaves the level-k
 * supertile (or -1 if the tile has no crossing on e). At level 0 it is the
 * tile's own chords.
 *
 *  - `pairTable`: rows are types, columns the 15 pairs of edges; a cell counts
 *    the strands from matched crossings that run between those two edges.
 *  - `routes`: the square matrix, (type, entry edge) to (type, exit edge),
 *    stored per type as six exits. It is zero between different types.
 *  - `compose`: does routing compose? A level-4 T is a level-2 T whose
 *    pieces are level-2 supertiles. Run the two-level routing through those
 *    pieces as if each were a tile, crossing into the neighbouring piece
 *    across each edge, and compare where it leaves with the real strand four
 *    levels up, started from the same crossing (the matched crossing, inside
 *    the matched piece).
 */
import { HEX_TYPES, buildSystem, childType, flatten, transPt, type HexType } from '../../core';
import { HEX_OUTLINE } from '../../lib/hexBoard';
import { crossingsOn, metaEdge } from '../strongHarmonics/metaEdge';
import type { State } from '../period/period';
import { edgeOfPos, offsets } from '../harmonicProof/simulation';
import { Unfolder } from '../harmonicProof/unfold';
import { findMatch, linesAt, type Match } from '../strongHarmonics/lines';

/** The 15 unordered pairs of hexagon edges, in order. */
export const PAIRS: readonly (readonly [number, number])[] = Array.from({ length: 6 }, (_, e) => Array.from({ length: 5 - e }, (_, k) => [e, e + 1 + k] as const)).flat();

/** Per type, the six exits: exits[T][e] = f, or -1 for no strand. */
export type Routes = Readonly<Record<HexType, readonly number[]>>;

/**
 * The match from level 0 to level k that keeps as many tile-lines as it can,
 * in their order (the one the Strong harmonics edge view uses at k = 2). Level
 * 0 matches itself.
 */
export function matchUp(states: readonly State[], k: number): Match | null {
  if (k === 0) return { size: 0, get: (T, j, i) => (states[0][T].perEdge[j] > i ? i : undefined) };
  const s = [states[0], states[0], states[k]];
  return findMatch(s, 0, [], linesAt(s, 0))?.match ?? null;
}

/** The crossing on edge e that the strand of type T at level k starts from: its border position, or -1. */
export function startOf(states: readonly State[], k: number, match: Match, T: HexType, e: number): number {
  if (!states[0][T].perEdge[e]) return -1;
  const a = match.get(T, e, 0);
  return a === undefined ? -1 : offsets(states[k][T])[e] + a;
}

/** Where each strand from a matched crossing leaves the level-k supertile. */
export function routes(states: readonly State[], k: number, match: Match): Routes {
  const out = {} as Record<HexType, number[]>;
  for (const T of HEX_TYPES) {
    const b = states[k][T];
    const o = offsets(b);
    out[T] = [0, 1, 2, 3, 4, 5].map((e) => {
      const p = startOf(states, k, match, T, e);
      return p < 0 ? -1 : edgeOfPos(o, b.mate[p]).j;
    });
  }
  return out;
}

/** Rows by type, columns by `PAIRS`: the strands from matched crossings between the two edges, each counted once. */
export function pairTable(states: readonly State[], k: number, match: Match): Record<HexType, number[]> {
  const out = {} as Record<HexType, number[]>;
  for (const T of HEX_TYPES) {
    const b = states[k][T];
    const o = offsets(b);
    const seen = new Set<number>();
    const row = new Array<number>(PAIRS.length).fill(0);
    for (let e = 0; e < 6; e++) {
      const p = startOf(states, k, match, T, e);
      if (p < 0) continue;
      const q = b.mate[p];
      const f = edgeOfPos(o, q).j;
      const id = Math.min(p, q);
      if (seen.has(id) || f === e) continue;
      seen.add(id);
      row[PAIRS.findIndex(([x, y]) => x === Math.min(e, f) && y === Math.max(e, f))]++;
    }
    out[T] = row;
  }
  return out;
}

/** One type's block of the square matrix as 6 x 6 counts. */
export function block(r: Routes, T: HexType): number[][] {
  return [0, 1, 2, 3, 4, 5].map((e) => [0, 1, 2, 3, 4, 5].map((f) => (r[T][e] === f ? 1 : 0)));
}

/** Rows of the square matrix (54) where two routings agree; and the same among the edges the tile's strand crosses. */
export function agreement(a: Routes, b: Routes, tile: Routes): { rows: number; crossed: number; crossedSame: number } {
  let rows = 0, crossed = 0, crossedSame = 0;
  for (const T of HEX_TYPES) for (let e = 0; e < 6; e++) {
    const same = a[T][e] === b[T][e];
    if (same) rows++;
    if (tile[T][e] >= 0) { crossed++; if (same) crossedSame++; }
  }
  return { rows, crossed, crossedSame };
}

export interface Step { readonly type: HexType; readonly path: readonly number[]; readonly entry: number; readonly exit: number }

/** The tiles a strand passes through in a level-k T, entered at border position `enter`, with its entry and exit edges in each. */
export function strandTiles(u: Unfolder, k: number, T: HexType, enter: number): Step[] {
  const out: Step[] = [];
  const down = (level: number, type: HexType, p: number, path: number[]): void => {
    if (level === 0) {
      const b = u.states[0][type];
      const o = offsets(b);
      out.push({ type, path, entry: edgeOfPos(o, p).j, exit: edgeOfPos(o, b.mate[p]).j });
      return;
    }
    for (const [slot, e] of u.childPasses(level, type, p)) down(level - 1, childType(type, slot)!, e, [...path, slot]);
  };
  down(k, T, enter, []);
  return out;
}

/** The pieces of a level-2 T: each one's type, and its neighbour across each edge inside T (or none). */
function piecesOf(T: HexType): Map<string, { type: HexType; across: ({ id: string; edge: number } | null)[] }> {
  const tiles = flatten(buildSystem('hex', 2)[T]);
  const mid = (xf: Parameters<typeof transPt>[0], e: number) => { const a = transPt(xf, HEX_OUTLINE[e]), b = transPt(xf, HEX_OUTLINE[(e + 1) % 6]); return `${((a.x + b.x) / 2).toFixed(3)},${((a.y + b.y) / 2).toFixed(3)}`; };
  const at = new Map<string, { id: string; edge: number }[]>();
  for (const t of tiles) for (let e = 0; e < 6; e++) { const k = mid(t.xform, e); (at.get(k) ?? at.set(k, []).get(k)!).push({ id: t.id, edge: e }); }
  return new Map(tiles.map((t) => [t.id, { type: t.type as HexType, across: [0, 1, 2, 3, 4, 5].map((e) => at.get(mid(t.xform, e))!.find((x) => x.id !== t.id) ?? null) }]));
}
const PIECES = new Map<HexType, ReturnType<typeof piecesOf>>();

export interface Composed {
  /** per type and entry edge: where the two-level routing, run through the pieces, leaves (-1: no strand, or it runs on without leaving) */
  readonly through: Routes;
  /** the same, by the real strand four levels up from the same crossing */
  readonly direct: Routes;
  /** the pieces walked, as steps on the level-2 T */
  readonly walks: Readonly<Record<HexType, readonly (readonly Step[] | null)[]>>;
  /** the level-4 border position the real strand starts from, or -1 */
  readonly starts: Readonly<Record<HexType, readonly number[]>>;
}

/** The two-level routing run through the pieces of each level-4 supertile, against the real strand four levels up. */
export function compose(states: readonly State[], match2: Match, r2: Routes, rule: readonly number[]): Composed {
  const through = {} as Record<HexType, number[]>, direct = {} as Record<HexType, number[]>;
  const walks = {} as Record<HexType, (Step[] | null)[]>, starts = {} as Record<HexType, number[]>;
  for (const T of HEX_TYPES) {
    let pieces = PIECES.get(T);
    if (!pieces) { pieces = piecesOf(T); PIECES.set(T, pieces); }
    through[T] = []; direct[T] = []; walks[T] = []; starts[T] = [];
    for (let e = 0; e < 6; e++) {
      const a = states[0][T].perEdge[e] ? match2.get(T, e, 0) : undefined;
      if (a === undefined) { through[T].push(-1); direct[T].push(-1); walks[T].push(null); starts[T].push(-1); continue; }
      // the piece the matched crossing lies in, and the edge of the piece it lies on
      const c = crossingsOn(T, e, 2, rule)[a];
      // through the pieces
      const steps: Step[] = [];
      let id = c.path.join('.'), x = c.edge, out = -1;
      while (steps.length < 500) {
        const piece = pieces.get(id)!;
        const y = r2[piece.type][x];
        steps.push({ type: piece.type, path: id.split('.').map(Number), entry: x, exit: y });
        if (y < 0) break;
        const next = piece.across[y];
        if (!next) { out = [0, 1, 2, 3, 4, 5].find((j) => metaEdge(T, j, 2).some((p) => p.path.join('.') === id && p.edge === y)) ?? -1; break; }
        id = next.id; x = next.edge;
      }
      through[T].push(out);
      walks[T].push(steps);
      // the real strand four levels up, from the crossing matched inside the matched piece
      const b = match2.get(c.type as HexType, c.edge, 0);
      const d = b === undefined ? null : crossingsOn(c.type as HexType, c.edge, 2, rule)[b];
      const i = d ? crossingsOn(T, e, 4, rule).findIndex((p) => p.edge === d.edge && p.path.join('.') === [...c.path, ...d.path].join('.')) : -1;
      if (i < 0) { direct[T].push(-1); starts[T].push(-1); continue; }
      const hi = states[4][T];
      const o = offsets(hi);
      starts[T].push(o[e] + i);
      direct[T].push(edgeOfPos(o, hi.mate[o[e] + i]).j);
    }
  }
  return { through, direct, walks, starts };
}

/** Crossed rows where two routings agree. */
export function crossedAgree(a: Routes, b: Routes, tile: Routes): number {
  let n = 0;
  for (const T of HEX_TYPES) for (let e = 0; e < 6; e++) if (tile[T][e] >= 0 && a[T][e] === b[T][e]) n++;
  return n;
}

/** What the page and the sweep say about a combination: crossed rows of the two- and four-level routing that match the tile's, and of the composed routing that match the four-level one. */
export interface Summary {
  readonly rows: number;
  readonly crossed: number;
  readonly crossedSame: number;
  readonly crossedSame4: number | null;
  readonly composeSame: number | null;
}

export function summarise(states: readonly State[], rule: readonly number[]): Summary {
  const m0 = matchUp(states, 0)!, m2 = matchUp(states, 2);
  const r0 = routes(states, 0, m0);
  if (!m2) return { rows: 0, crossed: 0, crossedSame: 0, crossedSame4: null, composeSame: null };
  const r2 = routes(states, 2, m2);
  const a = agreement(r2, r0, r0);
  if (states.length <= 4) return { ...a, crossedSame4: null, composeSame: null };
  const c = compose(states, m2, r2, rule);
  return { ...a, crossedSame4: crossedAgree(c.direct, r0, r0), composeSame: crossedAgree(c.through, c.direct, r0) };
}
