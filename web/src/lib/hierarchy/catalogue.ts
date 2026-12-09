/**
 * Every circuit a combination can make, from its depoked metatiles
 * (`depoke.ts`) and their tile counts (`tileCount.ts`).
 *
 * Level L + 1's line counts are a linear map of level L's: composing adds
 * children's counts, and depoking adds the counts of lines joined and of
 * turns taken in (`A_L`, an integer matrix from the lines of level L to
 * those of level L + 1). The circuits closing at level L + 1 are linear
 * forms of level L's counts too (`W_L`). Both depend only on level L's
 * depoked metatiles. So once those repeat — level n₀ + p has the metatiles of
 * level n₀ (`Borders.repeat`) — the circuits closing at level L + p are those
 * of level L, one for one, for every L > n₀, and only their counts change.
 *
 * The catalogue is then finite:
 *
 *  - the circuits closing at levels 0 to n₀, with their counts;
 *  - for each residue r < p, the circuits closing at levels n₀ + 1 + r + jp,
 *    one class per circuit, with its count at j = 0, 1, …;
 *  - one linear recurrence that every class's counts satisfy in j: the
 *    first linear relation among v, Bv, B²v, … for the counts v of level
 *    n₀ and the period's map B = A_{n₀+p−1} ⋯ A_{n₀}. Each count is a fixed
 *    linear form of Bʲv, so it satisfies the same relation.
 *
 * `verify` compares the recurrence with counts built level by level.
 */
import { HEX_TYPES, type HexType } from '../../core';
import type { State } from '../../pages/period/period';
import type { Borders } from './borders';
import { depokedCircuits, depokedTiles, linear, tilesComposed, tilesThrough, type Circuit, type LineTiles } from './tileCount';

/** The lines of a state in a fixed order: types in `HEX_TYPES` order, each by its lower border position. */
function linesIn(state: State): { type: HexType; low: number }[] {
  const out: { type: HexType; low: number }[] = [];
  for (const T of HEX_TYPES) state[T].mate.forEach((m, p) => { if (m > p) out.push({ type: T, low: p }); });
  return out;
}

/** Counts by line, in the order of `linesIn`. */
function vectorOf(state: State, tiles: LineTiles): bigint[] {
  return linesIn(state).map((l) => tiles[l.type][l.low]);
}

/** A level's map: the next level's line counts (rows) and its circuits (rows), each over this level's lines. */
interface LevelMap { readonly lines: (readonly bigint[])[]; readonly circuits: Circuit<readonly bigint[]>[] }

function levelMap(borders: Borders, level: number): LevelMap {
  const state = borders.state(level), lines = linesIn(state), d = lines.length;
  const ar = linear(d);
  const unit = {} as Record<HexType, (readonly bigint[])[]>;
  for (const T of HEX_TYPES) unit[T] = new Array(state[T].mate.length);
  lines.forEach((l, k) => {
    const e = new Array<bigint>(d).fill(0n);
    e[k] = 1n;
    unit[l.type][l.low] = unit[l.type][state[l.type].mate[l.low]] = e;
  });
  const c = tilesComposed(state, unit, ar);
  const t = tilesThrough(c.state, c.tiles, borders.build(level + 1), ar);
  const next = borders.state(level + 1);
  return { lines: linesIn(next).map((l) => t.tiles[l.type][l.low]), circuits: [...c.circuits, ...t.circuits] };
}

const apply = (m: readonly (readonly bigint[])[], v: readonly bigint[]): bigint[] => m.map((row) => row.reduce((a, x, i) => a + x * v[i], 0n));
const times = (a: readonly (readonly bigint[])[], b: readonly (readonly bigint[])[]): bigint[][] => a.map((row) => b[0].map((_, j) => row.reduce((s, x, k) => s + x * b[k][j], 0n)));

/** A circuit closing at a level, with its count. */
export interface Closing { readonly level: number; readonly circuit: Circuit }

/** The circuits closing at levels first + jp, one circuit each: its count at j = 0, 1, … (`counts`, as many as the recurrence needs to start). */
export interface CircuitClass {
  readonly first: number;
  readonly kind: Circuit['kind'];
  readonly type: HexType;
  readonly across?: Circuit['across'];
  readonly round?: Circuit['round'];
  readonly parts?: Circuit['parts'];
  readonly counts: readonly bigint[];
}

export interface Catalogue {
  /** Level n₀ + p has the depoked metatiles of level n₀. */
  readonly start: number;
  readonly period: number;
  /** The circuits closing at levels 0 to n₀. */
  readonly below: readonly Closing[];
  readonly classes: readonly CircuitClass[];
  /** a(j + k) = Σ recurrence[i] · a(j + i) for i < k, every class's counts a; k is its length. */
  readonly recurrence: readonly bigint[];
  /** Lines of the repeating levels' metatiles (the size of B), at n₀. */
  readonly lines: number;
}

/** The circuits closing at a level, built level by level from the tile counts. */
export function circuitsAt(borders: Borders, level: number): readonly Circuit[] {
  // level 0: the tiles, depoked from the full metatiles
  if (level === 0) return depokedCircuits(borders.rule, borders.combo, 0, borders.reduce);
  const below = borders.state(level - 1);
  const c = tilesComposed(below, tilesAt(borders, level - 1));
  return [...c.circuits, ...tilesThrough(c.state, c.tiles, borders.build(level)).circuits];
}

const tileCache = new WeakMap<Borders, LineTiles[]>();

/** Line counts of a level of depoked borders, built from below. */
export function tilesAt(borders: Borders, level: number): LineTiles {
  let t = tileCache.get(borders);
  if (!t) tileCache.set(borders, (t = [depokedTiles(borders.rule, borders.combo, 0, borders.reduce)]));
  while (t.length <= level) {
    const n = t.length;
    const c = tilesComposed(borders.state(n - 1), t[n - 1]);
    t.push(tilesThrough(c.state, c.tiles, borders.build(n)).tiles);
  }
  return t[level];
}

/**
 * The catalogue, once the depoked metatiles have repeated within the levels
 * built; null before (`borders.repeat()`).
 */
export function catalogue(borders: Borders): Catalogue | null {
  const r = borders.repeat();
  if (!r) return null;
  const { start, length: period } = r;
  const below: Closing[] = [];
  for (let level = 0; level <= start; level++) for (const circuit of circuitsAt(borders, level)) below.push({ level, circuit });
  // maps over one period, from level n₀
  const maps = Array.from({ length: period }, (_, i) => levelMap(borders, start + i));
  let B: bigint[][] = maps[0].lines.map((row) => [...row]);
  for (let i = 1; i < period; i++) B = times(maps[i].lines, B);
  const v = vectorOf(borders.state(start), tilesAt(borders, start));
  const recurrence = krylov(B, v);
  const k = recurrence.length;
  // B^j v for j < k, and the maps from level n₀ to n₀ + r
  const powers: bigint[][] = [v];
  for (let j = 1; j < k; j++) powers.push(apply(B, powers[j - 1]));
  const classes: CircuitClass[] = [];
  for (let r0 = 0; r0 < period; r0++) {
    // counts at level n₀ + r0 for each B^j v
    let at = powers.map((x) => x);
    for (let i = 0; i < r0; i++) at = at.map((x) => apply(maps[i].lines, x));
    for (const c of maps[r0].circuits) {
      classes.push({ first: start + r0 + 1, kind: c.kind, type: c.type, across: c.across, round: c.round, parts: c.parts, counts: at.map((x) => c.tiles.reduce((a, w, i) => a + w * x[i], 0n)) });
    }
  }
  return { start, period, below, classes, recurrence, lines: v.length };
}

/** A class's count at level `first + j·period`. */
export function classCount(cat: Catalogue, cls: CircuitClass, j: number): bigint {
  const a = [...cls.counts], k = cat.recurrence.length;
  while (a.length <= j) {
    const n = a.length;
    let x = 0n;
    for (let i = 0; i < k; i++) x += cat.recurrence[i] * a[n - k + i];
    a.push(x);
  }
  return a[j];
}

/**
 * Check the catalogue against the circuits built level by level, up to
 * level `top`: at every level the same circuits, in the same order, with
 * the same counts. Returns the first level that differs, or null.
 */
export function verify(borders: Borders, cat: Catalogue, top: number): number | null {
  for (let level = cat.start + 1; level <= top; level++) {
    const r0 = (level - cat.start - 1) % cat.period, j = Math.floor((level - cat.start - 1) / cat.period);
    const want = cat.classes.filter((c) => c.first === cat.start + 1 + r0);
    const got = circuitsAt(borders, level);
    if (got.length !== want.length) return level;
    for (let i = 0; i < got.length; i++) {
      const c = want[i], g = got[i];
      if (g.kind !== c.kind || g.type !== c.type || g.tiles !== classCount(cat, c, j)) return level;
    }
  }
  return null;
}

/** Fractions, for exact elimination. */
interface Q { n: bigint; d: bigint }
const gcd = (a: bigint, b: bigint): bigint => { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) [a, b] = [b, a % b]; return a; };
const q = (n: bigint, d = 1n): Q => { if (d < 0n) { n = -n; d = -d; } const g = gcd(n, d) || 1n; return { n: n / g, d: d / g }; };
const sub = (a: Q, b: Q): Q => q(a.n * b.d - b.n * a.d, a.d * b.d);
const mul = (a: Q, b: Q): Q => q(a.n * b.n, a.d * b.d);
const div = (a: Q, b: Q): Q => q(a.n * b.d, a.d * b.n);

/**
 * The first linear relation among v, Bv, B²v, …: coefficients c with
 * Bᵏv = Σ cᵢ Bⁱv. They come out whole numbers (an integer matrix's
 * minimal polynomial on a vector is monic with integer coefficients).
 */
function krylov(B: readonly (readonly bigint[])[], v: readonly bigint[]): bigint[] {
  // rows kept reduced: each a vector and, beside it, its combination of the powers so far
  const rows: { vec: Q[]; comb: Q[]; pivot: number }[] = [];
  let u = [...v];
  for (let k = 0; ; k++) {
    let vec = u.map((x) => q(x));
    let comb: Q[] = Array.from({ length: k + 1 }, (_, i) => q(i === k ? 1n : 0n));
    for (const r of rows) {
      const f = vec[r.pivot];
      if (f.n === 0n) continue;
      vec = vec.map((x, i) => sub(x, mul(f, r.vec[i])));
      comb = comb.map((x, i) => sub(x, mul(f, r.comb[i] ?? q(0n))));
    }
    const pivot = vec.findIndex((x) => x.n !== 0n);
    if (pivot < 0) {
      // comb · (v, …, Bᵏv) = 0 with comb[k] = 1: Bᵏv = −Σ comb[i] Bⁱv
      const c = comb.slice(0, k).map((x) => { const y = q(-x.n, x.d); if (y.d !== 1n) throw new Error('a recurrence with a fraction'); return y.n; });
      return c;
    }
    const p = vec[pivot];
    rows.push({ vec: vec.map((x) => div(x, p)), comb: comb.map((x) => div(x, p)), pivot });
    u = apply(B, u);
  }
}


/** Classes that close at the same levels with the same counts, together: how many, and in which types. */
export interface ClassGroup {
  readonly first: number;
  readonly kind: Circuit['kind'];
  readonly counts: readonly bigint[];
  readonly copies: number;
  readonly types: readonly HexType[];
}

export function groupClasses(cat: Catalogue): ClassGroup[] {
  const by = new Map<string, { first: number; kind: Circuit['kind']; counts: readonly bigint[]; copies: number; types: Set<HexType> }>();
  for (const c of cat.classes) {
    const key = `${c.first}|${c.kind}|${c.counts.join(',')}`;
    const g = by.get(key) ?? by.set(key, { first: c.first, kind: c.kind, counts: c.counts, copies: 0, types: new Set() }).get(key)!;
    g.copies++;
    g.types.add(c.type);
  }
  return [...by.values()].map((g) => ({ ...g, types: HEX_TYPES.filter((T) => g.types.has(T)) }));
}
