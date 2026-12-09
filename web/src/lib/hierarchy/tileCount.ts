/**
 * Tile counts of depoked lines and of the circuits that close, exact
 * (BigInt), level by level (docs/research/depoke/DEPOKE.md).
 *
 * A line's count is the tiles its stretch of strand passes through, a tile
 * passed twice counted twice: the `chords` of `period.ts`, taken as far as
 * the depoked line runs. That includes the turns of neighbours it takes in,
 * so it is more than the `chords` of `depokeSteps` and `depokedState`,
 * which count the type's own lines only.
 *
 * Counts are carried the way the depoked metatiles are built (T3): level 0
 * is the tiles, depoked; level n + 1 is level n composed (`compose`) and
 * then depoked (`depokedBuild`). In a step:
 *
 *  - a line made by joins has the counts of the lines joined, plus, at each
 *    pair it takes in, the count of the turn the neighbour holds there;
 *  - in an edge class that meets itself, a type can keep one crossing of a
 *    pair whose turn the neighbour gives up beside its own; the line through
 *    the kept crossing takes that turn's count in the same way;
 *  - a turn given up leaves the type's count; it is counted in the line of
 *    the neighbour that takes it in, or in the circuit it makes with the
 *    neighbour's turn.
 *
 * A line's count is a convention; a circuit's is not. When two removable
 * pairs share a crossing (DEPOKE.md, T2 case 2), removing either leaves the
 * same metatiles, but one gives a turn up and the other joins it into the
 * line beside it, so the turn's tiles are counted in a different line (or a
 * different type). Counts here are those of the build from below. A
 * circuit's count is the tiles of a closed strand, whichever lines hold its
 * pieces; the circuit sizes agree with those of the full metatiles (test).
 *
 * Every neighbour that can hold a turn the type takes in must hold one of
 * the same count, or the metatile's counts would depend on its neighbours.
 * That is checked at every pair; where it fails (01234568 · 400420040 at
 * level 1) `NeighbourDependent` is thrown.
 *
 * Circuits closing at level n + 1 are of three kinds: inside a supertile
 * composed of depoked children (`inside`, from `compose`), closed inside it
 * by joins while it is depoked (`joins`), and a turn against a turn across
 * an edge (`turns`, listed once for each two types and edges that meet).
 * Level 0 has the last two only, from depoking the tiles.
 *
 * With corner steps (`corners.ts`) there is a fourth kind, `corners`: the
 * three corner arcs round a vertex, listed once for each configuration
 * whose three types all hold the arc. A type that joins its two lines at a
 * ring takes in the two arcs the other types hold there, and they must have
 * the same count in every configuration its corner takes part in.
 */
import { HEX_TYPES, type HexType } from '../../core';
import { baseState, compose, step, type State } from '../../pages/period/period';
import { depokedBuild, depokedState, reduceAll, type ReduceOptions, type WholeStep } from './depoke';
import type { VertexConfig } from './corners';

/** By type, by border position: the tile count of the line through it (both ends carry it). */
export type LineTiles<C = bigint> = Readonly<Record<HexType, readonly C[]>>;

/**
 * How counts add. Tile counts are `bigint`s; `linear` counts are vectors of
 * coefficients over the lines of some level, which turn the steps into a
 * linear map (`catalogue.ts`). `same` takes the count of a turn that several
 * neighbours can hold; for `bigint` they must agree.
 */
export interface Arith<C> {
  readonly zero: C;
  add(a: C, b: C): C;
  same(where: string, xs: readonly C[]): C;
}

export type CircuitKind = 'inside' | 'joins' | 'turns' | 'corners';

/** A circuit closing at a level, and its tile count. */
export interface Circuit<C = bigint> {
  readonly kind: CircuitKind;
  /** The type it closes in; for `turns`, the first of the two whose turns meet. */
  readonly type: HexType;
  /** For `turns`: the edge of `type`, and the other type and its edge. */
  readonly across?: { readonly edge: number; readonly type: HexType; readonly toEdge: number };
  /** For `corners`: the configuration the circle goes round; `type` is its first type. */
  readonly round?: VertexConfig;
  readonly tiles: C;
  /**
   * The lines it is made of and the metatiles that hold them: for `inside`,
   * child lines (`slot`) of the level below; otherwise lines of the
   * metatiles as they are at the step that closes it (`state`).
   */
  readonly parts?: CircuitParts;
}

/** A circuit's lines, each by the type and border position of one end, in the metatiles of `state`. */
export interface CircuitParts {
  readonly state: State;
  readonly lines: readonly { readonly type: HexType; readonly pos: number; readonly slot?: number }[];
}

const offsetsOf = (perEdge: readonly number[]): number[] => {
  const o = [0];
  for (const m of perEdge) o.push(o[o.length - 1] + m);
  return o;
};

/** Neighbours that can lie across one pair hold turns of different tile counts there. */
export class NeighbourDependent extends Error {}

export const TILES: Arith<bigint> = {
  zero: 0n,
  add: (a, b) => a + b,
  same(where, xs) {
    for (const x of xs) if (x !== xs[0]) throw new NeighbourDependent(`${where}: the neighbours' turns there differ in tiles (${xs.join(', ')})`);
    return xs[0];
  },
};

/** Vectors of `n` coefficients. Of several neighbours' turns the first is taken: the bigint counts check they agree. */
export function linear(n: number): Arith<readonly bigint[]> {
  const zero = new Array<bigint>(n).fill(0n);
  return { zero, add: (a, b) => a.map((x, i) => x + b[i]), same: (_, xs) => xs[0] };
}

/**
 * Carry tile counts through depoking steps from `state` with counts
 * `tiles`: the counts after the last step, and the circuits the steps close.
 * `each`, if given, hears the counts before each step.
 */
export function tilesThrough<C = bigint>(state: State, tiles: LineTiles<C>, steps: readonly WholeStep[], ar: Arith<C> = TILES as unknown as Arith<C>, each?: (tiles: LineTiles<C>) => void): { tiles: LineTiles<C>; circuits: Circuit<C>[] } {
  const circuits: Circuit<C>[] = [];
  let cur: Record<HexType, readonly C[]> = { ...tiles } as Record<HexType, readonly C[]>;
  let st = state;
  for (const s of steps) {
    each?.(cur);
    const offs = Object.fromEntries(HEX_TYPES.map((T) => [T, offsetsOf(st[T].perEdge)])) as Record<HexType, number[]>;
    const turnTiles = (U: HexType, edge: number, i: number): C | null => {
      const p = offs[U][edge] + i;
      return st[U].mate[p] === p + 1 ? cur[U][p] : null;
    };
    // what each type takes in, by the position (before the step) of a crossing of the line that takes it
    const takes = Object.fromEntries(HEX_TYPES.map((T) => [T, new Map<number, C[]>()])) as Record<HexType, Map<number, C[]>>;
    const give = (U: HexType, p: number, n: C): void => { const m = takes[U]; (m.get(p) ?? m.set(p, []).get(p)!).push(n); };
    const gone = Object.fromEntries(HEX_TYPES.map((T) => [T, new Set(s.types[T].removed.flatMap((r) => [offs[T][r.edge] + r.i, offs[T][r.edge] + r.i + 1]))])) as Record<HexType, Set<number>>;
    const seenTurns = new Set<string>();
    for (const T of HEX_TYPES) {
      const it = s.types[T];
      for (const r of it.removed) {
        const p = offs[T][r.edge] + r.i;
        if (r.kind === 'join') {
          give(T, p, ar.same(`${T}.${r.edge} pair ${r.i}`, r.cases.filter((c) => c.turn).map((c) => turnTiles(c.type, c.edge, c.i)!)));
          continue;
        }
        for (const c of r.cases) {
          if (c.turn) {
            // a turn against a turn: one circuit for each two edges that meet, listed from the first type
            const a = `${T}.${r.edge}.${r.i}`, b = `${c.type}.${c.edge}.${c.i}`;
            const key = a < b ? `${a}|${b}` : `${b}|${a}`;
            if (seenTurns.has(key)) continue;
            seenTurns.add(key);
            circuits.push({ kind: 'turns', type: T, across: { edge: r.edge, type: c.type, toEdge: c.edge }, tiles: ar.add(cur[T][p], turnTiles(c.type, c.edge, c.i)!), parts: { state: st, lines: [{ type: T, pos: p }, { type: c.type, pos: offs[c.type][c.edge] + c.i }] } });
            continue;
          }
          // the neighbour takes the turn in: by a join there, counted on its side; or, at the middle of a class
          // that meets itself, through the crossing of the pair it keeps
          if (s.types[c.type].removed.some((x) => x.edge === c.edge && x.i === c.i)) continue;
          const q = offs[c.type][c.edge] + c.i;
          give(c.type, gone[c.type].has(q) ? q + 1 : q, cur[T][p]);
        }
      }
    }
    // a corner step: arcs taken in by the type that joins, and the circles
    const seenCircles = new Set<string>();
    for (const T of HEX_TYPES) {
      for (const r of s.types[T].corners ?? []) {
        if (r.kind === 'join') {
          give(T, r.at[0], ar.same(`${T} corner ${r.corner}`, r.cases.map((c) => c.config.reduce((a, y, i) => (i === c.me ? a : ar.add(a, cur[y.type][c.at[i][0]])), ar.zero))));
          continue;
        }
        for (const c of r.cases) {
          if (!c.circle) continue;
          const key = c.config.map((y, i) => `${y.type}.${c.at[i][0]}`).join('|');
          if (seenCircles.has(key)) continue;
          seenCircles.add(key);
          circuits.push({ kind: 'corners', type: c.config[0].type, round: c.config, tiles: c.config.reduce((a, y, i) => ar.add(a, cur[y.type][c.at[i][0]]), ar.zero), parts: { state: st, lines: c.config.map((y, i) => ({ type: y.type, pos: c.at[i][0] })) } });
        }
      }
    }
    const next = {} as Record<HexType, C[]>;
    for (const T of HEX_TYPES) {
      const it = s.types[T], old = cur[T], b = st[T];
      const n = it.state.mate.length;
      const out = new Array<C>(n).fill(ar.zero);
      // own lines into the line they become part of, each once (from its lower end)
      for (let p = 0; p < old.length; p++) {
        if (b.mate[p] < p) continue;
        const q = it.into[p];
        if (q >= 0) out[q] = ar.add(out[q], old[p]);
      }
      // what it takes in, once per pair, whatever the number of neighbours that agree
      const circuitAt = new Map<number, number>();
      it.closed.forEach((c, k) => { for (const l of c.lines) circuitAt.set(l, k); });
      const closedTiles = it.closed.map((c) => c.lines.reduce((a, l) => ar.add(a, old[l]), ar.zero));
      for (const [p, xs] of takes[T]) {
        const n0 = ar.same(`${T} crossing ${p}`, xs);
        const q = it.into[p];
        if (q >= 0) out[q] = ar.add(out[q], n0);
        else if (q === -2) { const k = circuitAt.get(Math.min(p, b.mate[p]))!; closedTiles[k] = ar.add(closedTiles[k], n0); }
      }
      for (let q = 0; q < n; q++) if (it.state.mate[q] < q) out[q] = out[it.state.mate[q]];
      next[T] = out;
      closedTiles.forEach((t, k) => circuits.push({ kind: 'joins', type: T, tiles: t, parts: { state: st, lines: it.closed[k].lines.map((pos) => ({ type: T, pos })) } }));
    }
    cur = next;
    st = s.state;
  }
  return { tiles: cur, circuits };
}

/** Tile counts of a level-(n + 1) supertile composed of level-n children with counts `tiles`, and its circuits. */
export function tilesComposed<C = bigint>(state: State, tiles: LineTiles<C>, ar: Arith<C> = TILES as unknown as Arith<C>): { state: State; tiles: LineTiles<C>; circuits: Circuit<C>[] } {
  const next = step(state).state;
  const out = {} as Record<HexType, C[]>;
  const circuits: Circuit<C>[] = [];
  for (const T of HEX_TYPES) {
    const c = compose(state, T);
    const typeOf = new Map(c.kids.map((k) => [k.slot, k.type]));
    const t = new Array<C>(c.border.length).fill(ar.zero);
    for (const r of c.routes) {
      const n = r.enters.reduce((a, e) => ar.add(a, tiles[typeOf.get(e.slot)!][e.pos]), ar.zero);
      t[r.from] = t[r.to] = n;
    }
    out[T] = t;
    for (const w of c.circuits) circuits.push({ kind: 'inside', type: T, tiles: w.reduce((a, e) => ar.add(a, tiles[typeOf.get(e.slot)!][e.pos]), ar.zero), parts: { state, lines: w.map((e) => ({ type: typeOf.get(e.slot)!, pos: e.pos, slot: e.slot })) } });
  }
  return { state: next, tiles: out, circuits };
}

/** The full metatiles' counts: their `chords`, exact while below 2^53. */
export function chordTiles(state: State): LineTiles {
  const out = {} as Record<HexType, bigint[]>;
  for (const T of HEX_TYPES) out[T] = Array.from(state[T].chords, (x) => {
    if (!Number.isSafeInteger(x)) throw new Error('chords past 2^53');
    return BigInt(x);
  });
  return out;
}

interface Family { readonly levels: { tiles: LineTiles; circuits: Circuit[] }[] }
const families = new Map<string, Family>();

function family(rule: readonly number[], combo: string, opts: ReduceOptions): Family {
  const key = `${rule.join('')}|${combo}|${opts.corners ?? ''}`;
  let f = families.get(key);
  if (!f) {
    const base = baseState([...rule], [...combo].map(Number));
    const first = tilesThrough(base, chordTiles(base), reduceAll(base, opts).steps);
    families.set(key, (f = { levels: [first] }));
  }
  return f;
}

function levelOf(rule: readonly number[], combo: string, level: number, opts: ReduceOptions): { tiles: LineTiles; circuits: Circuit[] } {
  const f = family(rule, combo, opts);
  while (f.levels.length <= level) {
    const n = f.levels.length;
    const below = depokedState(rule, combo, n - 1, opts);
    const c = tilesComposed(below, f.levels[n - 1].tiles);
    const d = tilesThrough(c.state, c.tiles, depokedBuild(rule, combo, n, opts));
    f.levels.push({ tiles: d.tiles, circuits: [...c.circuits, ...d.circuits] });
  }
  return f.levels[level];
}

/** Drop every combination's counts kept here (`depokedTiles`, `depokedCircuits`, `circuitTilesInTiling`): for a sweep over many combinations. */
export function forgetCounts(): void { families.clear(); partials.clear(); }

/** Tile counts of the depoked metatiles of a level (`depokedState`), by type and border position. */
export function depokedTiles(rule: readonly number[], combo: string, level: number, opts: ReduceOptions = {}): LineTiles {
  return levelOf(rule, combo, level, opts).tiles;
}

/** The circuits closing at a level of the depoked build, with their tile counts. */
export function depokedCircuits(rule: readonly number[], combo: string, level: number, opts: ReduceOptions = {}): readonly Circuit[] {
  return levelOf(rule, combo, level, opts).circuits;
}

/**
 * Counts where they do not depend on what lies across: `null` for a line
 * that takes in, somewhere below, a turn whose count differs between the
 * neighbours that can hold it, and for every line made with one.
 */
export const PARTIAL: Arith<bigint | null> = {
  zero: 0n,
  add: (a, b) => (a === null || b === null ? null : a + b),
  same: (_, xs) => (xs.some((x) => x === null || x !== xs[0]) ? null : xs[0]),
};

/** One level of the depoked build: the state before each step (the last is the depoked metatiles), its counts where they do not depend on neighbours, and the steps. */
interface PartialLevel {
  readonly states: readonly State[];
  readonly tiles: readonly LineTiles<bigint | null>[];
  readonly steps: readonly WholeStep[];
}
const partials = new Map<string, PartialLevel[]>();

function partialLevel(rule: readonly number[], combo: string, level: number, opts: ReduceOptions = {}): PartialLevel {
  const key = `${rule.join('')}|${combo}|${opts.corners ?? ''}`;
  let f = partials.get(key);
  if (!f) partials.set(key, (f = []));
  while (f.length <= level) {
    const n = f.length;
    let start: State, tiles: LineTiles<bigint | null>, steps: readonly WholeStep[];
    if (n === 0) {
      start = baseState([...rule], [...combo].map(Number));
      tiles = chordTiles(start);
      steps = reduceAll(start, opts).steps;
    } else {
      const c = tilesComposed(depokedState(rule, combo, n - 1, opts), f[n - 1].tiles[f[n - 1].tiles.length - 1], PARTIAL);
      start = c.state;
      tiles = c.tiles;
      steps = depokedBuild(rule, combo, n, opts);
    }
    const all: LineTiles<bigint | null>[] = [];
    const end = tilesThrough(start, tiles, steps, PARTIAL, (t) => all.push(t));
    all.push(end.tiles);
    f.push({ states: [start, ...steps.map((s) => s.state)], tiles: all, steps });
  }
  return f[level];
}

/**
 * A tiling to count in: its supertiles, by level, as the caller names them.
 * `across` is the level-`level` supertile across edge j of `n` and its edge
 * there; `child` the level-(level − 1) supertile in a slot of `n`.
 */
export interface Tiling<N> {
  key(n: N): string;
  type(n: N): HexType;
  across(level: number, n: N, j: number): { readonly node: N; readonly edge: number } | null;
  child(level: number, n: N, slot: number): N;
}

/**
 * The tiles of a closed circuit in an actual tiling: the sum of its depoked
 * lines at one level, once round, each line through a border position of
 * a level-`level` supertile. A line's count is the library's where it does
 * not depend on neighbours; where it does, the line is taken apart, down
 * the build, and each turn it takes in is counted in the supertile that
 * actually lies across. So the count is exact whatever `depokedTiles`
 * would throw.
 */
export function circuitTilesInTiling<N>(rule: readonly number[], combo: string, t: Tiling<N>, lines: readonly { readonly level: number; readonly node: N; readonly pos: number }[], opts: ReduceOptions = {}): bigint {
  const memo = new Map<string, bigint>();
  const comps = new Map<string, Map<number, readonly { readonly slot: number; readonly pos: number }[]>>();
  const routeOf = (L: number, T: HexType, low: number): readonly { readonly slot: number; readonly pos: number }[] => {
    const key = `${L}|${T}`;
    let m = comps.get(key);
    if (!m) {
      const c = compose(depokedState(rule, combo, L - 1, opts), T);
      m = new Map();
      for (const r of c.routes) { m.set(r.from, r.enters); m.set(r.to, r.enters); }
      comps.set(key, m);
    }
    return m.get(low)!;
  };
  /** The count of the line through `pos` of n's metatile at level L after k steps of that level's build. */
  const count = (L: number, n: N, k: number, pos: number): bigint => {
    const lv = partialLevel(rule, combo, L, opts), T = t.type(n), st = lv.states[k][T];
    const low = Math.min(pos, st.mate[pos]);
    const known = lv.tiles[k][T][low];
    if (known !== null) return known;
    const key = `${L}|${k}|${t.key(n)}|${low}`;
    const hit = memo.get(key);
    if (hit !== undefined) return hit;
    let sum = 0n;
    if (k === 0) {
      // a composed line: its children's depoked lines
      const below = partialLevel(rule, combo, L - 1, opts);
      for (const e of routeOf(L, T, low)) sum += count(L - 1, t.child(L, n, e.slot), below.states.length - 1, e.pos);
    } else {
      const s = lv.steps[k - 1], it = s.types[T], before = lv.states[k - 1], b = before[T], o = offsetsOf(b.perEdge);
      // own lines that become part of it, each from its lower end
      for (let p = 0; p < b.mate.length; p++) if (b.mate[p] > p && it.into[p] === low) sum += count(L, n, k - 1, p);
      // turns taken in from the supertiles that actually lie across
      const gone = new Set(it.removed.flatMap((r) => [o[r.edge] + r.i, o[r.edge] + r.i + 1]));
      for (let j = 0; j < 6; j++) {
        const m = b.perEdge[j];
        if (m < 2) continue;
        const nb = t.across(L, n, j);
        if (!nb) throw new Error(`level ${L}: no supertile across edge ${j} of ${t.key(n)}`);
        const U = t.type(nb.node), bu = before[U], ou = offsetsOf(bu.perEdge);
        for (const r of s.types[U].removed) {
          if (r.edge !== nb.edge || r.kind !== 'turn') continue;
          const i = m - 2 - r.i;
          const mine = it.removed.find((x) => x.edge === j && x.i === i);
          // a turn against its own turn closes a circuit, counted in neither line
          if (mine && mine.kind === 'turn') continue;
          const q = o[j] + i, at = mine ? q : gone.has(q) ? q + 1 : q;
          if (it.into[at] === low) sum += count(L, nb.node, k - 1, ou[r.edge] + r.i);
        }
      }
    }
    memo.set(key, sum);
    return sum;
  };
  let total = 0n;
  for (const l of lines) {
    const lv = partialLevel(rule, combo, l.level, opts);
    total += count(l.level, l.node, lv.states.length - 1, l.pos);
  }
  return total;
}
