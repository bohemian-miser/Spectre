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
 *  - `square`, `sameRoutes`: the matrix squared, and comparisons.
 */
import { HEX_TYPES, childType, type HexType } from '../../core';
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
  const lines = linesAt(s, 0);
  try {
    return findMatch(s, 0, [], lines)?.match ?? null;
  } catch {
    // findMatch's last step can fail one level up; keep the same lines in the same order by requiring them one at a time.
    // Edges of lines that cannot be kept are then left without a matched crossing.
    const kept: typeof lines = [];
    let best = findMatch(s, 0, [], []);
    for (const l of lines) {
      try {
        const m = findMatch(s, 0, [...kept, l], []);
        if (m) { kept.push(l); best = m; }
      } catch { /* the line cannot be kept */ }
    }
    return best?.match ?? null;
  }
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

export function multiply(a: readonly (readonly number[])[], b: readonly (readonly number[])[]): number[][] {
  return a.map((row) => b[0].map((_, j) => row.reduce((s, x, k) => s + x * b[k][j], 0)));
}

/** Each type's block squared. */
export function square(r: Routes): Record<HexType, number[][]> {
  const out = {} as Record<HexType, number[][]>;
  for (const T of HEX_TYPES) { const m = block(r, T); out[T] = multiply(m, m); }
  return out;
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

/** What the page and the sweep say about a combination: rows of the level-2 routing that match the tile's (all 54, and those whose edge a strand crosses), and whether its square is the level-4 routing. */
export interface Summary {
  readonly rows: number;
  readonly crossed: number;
  readonly crossedSame: number;
  /** whether the level-2 routing squared is the level-4 routing, and in how many of the crossed rows they agree (the rest are empty in both) */
  readonly squareIsLevel4: boolean | null;
  readonly squareRows: number | null;
  /** crossed rows where the level-4 routing matches the tile's */
  readonly crossedSame4: number | null;
}

export function summarise(states: readonly State[]): Summary {
  const m0 = matchUp(states, 0)!, m2 = matchUp(states, 2);
  const r0 = routes(states, 0, m0);
  if (!m2) return { rows: 0, crossed: 0, crossedSame: 0, squareIsLevel4: null, squareRows: null, crossedSame4: null };
  const r2 = routes(states, 2, m2);
  const a = agreement(r2, r0, r0);
  let squareRows: number | null = null, crossedSame4: number | null = null;
  if (states.length > 4) {
    const m4 = matchUp(states, 4);
    if (m4) {
      const r4 = routes(states, 4, m4);
      crossedSame4 = agreement(r4, r0, r0).crossedSame;
      const sq = square(r2);
      squareRows = 0;
      for (const T of HEX_TYPES) { const b4 = block(r4, T); for (let e = 0; e < 6; e++) if (r0[T][e] >= 0 && sq[T][e].every((x, f) => x === b4[e][f])) squareRows++; }
    }
  }
  return { ...a, squareIsLevel4: squareRows === null ? null : squareRows === a.crossed, squareRows, crossedSame4 };
}
