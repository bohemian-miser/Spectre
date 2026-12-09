/**
 * Depoking: moving U-turns across supertile edges until none is left that
 * every possible neighbour agrees on (docs/research/depoke/DEPOKE.md).
 *
 * A **pair** is two crossings next to each other on one edge of a type's
 * metatile, (T, j, i) for crossings i and i + 1 of edge j. A type **has a
 * turn** at a pair when the two crossings are mates: one line that leaves
 * and comes straight back.
 *
 * When edge j of a T meets edge jj of a U (`adjacencies()`), crossing i of
 * the first is crossing m − 1 − i of the second, so the pair (T, j, i) is
 * the pair (U, jj, m − 2 − i). The **orbit** of a pair is every pair it is
 * identified with, through any chain of edges that can meet. An orbit is
 * **removable** when, for every two edges in it that can meet, at least one
 * of the two types has a turn at the pair. Removing it takes the two
 * crossings off every edge of the orbit: a type with the turn loses that
 * line, a type without it has its two lines there joined into one.
 *
 * A step removes a set of removable orbits no two of which share a
 * crossing, chosen along each edge class from one end. Steps are repeated
 * until no orbit is removable.
 */
import { HEX_TYPES, type HexType } from '../../core';
import { adjacencies } from '../../pages/harmonicProof/adjacency';
import { baseState, sameState, step, type Border, type State } from '../../pages/period/period';
import { takeOff } from './takeOff';
import { reduceWith, type CornerRemoval } from './corners';

/** An edge of a type as it lies in an edge class: `rev` when its crossings run against the class's reference edge. */
export interface ClassEdge { readonly type: HexType; readonly edge: number; readonly rev: boolean }

/**
 * Edges that can meet, directly or through a chain of edges, with the way
 * each lies. `meets` lists the pairs of members that can lie against each
 * other. `twoWay` is set when some edge of the class occurs both ways
 * round (an edge that can meet itself, or a chain of odd length back to
 * it); crossing i of the reference is then also its crossing m − 1 − i.
 */
export interface EdgeClass {
  readonly edges: readonly ClassEdge[];
  readonly meets: readonly (readonly [number, number])[];
  readonly twoWay: boolean;
}

let classes: EdgeClass[] | null = null;

/** The edge classes of the hexagon substitution, from `adjacencies()`. */
export function edgeClasses(): readonly EdgeClass[] {
  if (classes) return classes;
  const adj = adjacencies();
  const nb = new Map<string, { U: HexType; jj: number }[]>();
  for (const a of adj) (nb.get(`${a.T}.${a.j}`) ?? nb.set(`${a.T}.${a.j}`, []).get(`${a.T}.${a.j}`)!).push({ U: a.U, jj: a.jj });
  const seen = new Set<string>();
  const out: EdgeClass[] = [];
  for (const T of HEX_TYPES) for (let j = 0; j < 6; j++) {
    if (seen.has(`${T}.${j}`)) continue;
    const index = new Map<string, number>();
    const edges: ClassEdge[] = [];
    const add = (type: HexType, edge: number, rev: boolean): number => {
      const k = `${type}.${edge}.${rev ? 1 : 0}`;
      let n = index.get(k);
      if (n === undefined) { n = edges.length; index.set(k, n); edges.push({ type, edge, rev }); seen.add(`${type}.${edge}`); }
      return n;
    };
    add(T, j, false);
    const meets: [number, number][] = [];
    for (let n = 0; n < edges.length; n++) {
      const e = edges[n];
      for (const { U, jj } of nb.get(`${e.type}.${e.edge}`) ?? []) {
        const m = add(U, jj, !e.rev);
        if (n <= m) meets.push([n, m]);
      }
    }
    out.push({ edges, meets, twoWay: index.has(`${T}.${j}.1`) });
  }
  return (classes = out);
}

const offsetsOf = (b: Border): number[] => {
  const o = [0];
  for (const m of b.perEdge) o.push(o[o.length - 1] + m);
  return o;
};

/** What a type across the edge has at a pair: its edge, the pair there, and whether it has a turn. */
export interface DepokeCase { readonly type: HexType; readonly edge: number; readonly i: number; readonly turn: boolean }

/** A pair taken off one type's metatile in a step. Positions and lines are those of the metatile before the step. */
export interface DepokePair {
  readonly edge: number;
  /** Crossings i and i + 1 of the edge. */
  readonly i: number;
  /** `turn`: the type's own line between the two crossings is removed. `join`: its two lines there become one. */
  readonly kind: 'turn' | 'join';
  /** The lines ending at crossing i and at crossing i + 1, each by its lower border position; equal for a turn. */
  readonly lines: readonly [number, number];
  /** Every type that can lie across the edge. For a `join` all of them have a turn. */
  readonly cases: readonly DepokeCase[];
}

/** One type's part of a step. */
export interface DepokeIteration {
  /** The metatile after the step. `chords` counts the tiles of the type's own lines joined into each line. */
  readonly state: Border;
  readonly removed: readonly DepokePair[];
  /** In a corner step (`corners.ts`): the ring crossings taken off this type; `removed` is then empty. */
  readonly corners?: readonly CornerRemoval[];
  /**
   * Circuits closed inside the type by this step's joins alone, whatever
   * the neighbours: each one's lines (by lower position) and, in the same
   * order, the edge of the pair that joins each line to the next.
   */
  readonly closed: readonly { readonly lines: readonly number[]; readonly edges: readonly number[] }[];
  /** By border position after the step: the position before it. */
  readonly from: Int32Array;
  /**
   * By border position before the step: the line after the step that the
   * line through this crossing is part of, by its lower position; −1 for a
   * removed turn, −2 for a line on a circuit closed by the step.
   */
  readonly into: Int32Array;
}

export interface StepOptions {
  /** Which end of each class's reference edge the choice of orbits starts from. */
  readonly order?: 'up' | 'down';
  /** Remove at most this many orbits. */
  readonly limit?: number;
}

export interface WholeStep {
  readonly types: Readonly<Record<HexType, DepokeIteration>>;
  readonly state: State;
  /** Orbits removed. */
  readonly orbits: number;
}

const turnAt = (b: Border, o: readonly number[], edge: number, i: number): boolean => b.mate[o[edge] + i] === o[edge] + i + 1;

/** The pair of a class member for the reference pair i, with m crossings on the edge. */
const pairAt = (e: ClassEdge, i: number, m: number): number => (e.rev ? m - 2 - i : i);

/** Whether the orbit of reference pair i of a class is removable. */
function removable(state: State, offs: Readonly<Record<HexType, number[]>>, c: EdgeClass, i: number, m: number): boolean {
  const has = c.edges.map((e) => turnAt(state[e.type], offs[e.type], e.edge, pairAt(e, i, m)));
  return c.meets.every(([a, b]) => has[a] || has[b]);
}

/** One step on all nine metatiles, or null when no orbit is removable. */
export function depokeStep(state: State, opts: StepOptions = {}): WholeStep | null {
  const offs = Object.fromEntries(HEX_TYPES.map((T) => [T, offsetsOf(state[T])])) as Record<HexType, number[]>;
  const marks = Object.fromEntries(HEX_TYPES.map((T) => [T, new Uint8Array(state[T].mate.length)])) as Record<HexType, Uint8Array>;
  const picked: Record<HexType, { edge: number; i: number }[]> = Object.fromEntries(HEX_TYPES.map((T) => [T, []])) as never;
  const nb = neighbours();
  let orbits = 0;
  const limit = opts.limit ?? Infinity;
  for (const c of edgeClasses()) {
    const ref = c.edges[0], m = state[ref.type].perEdge[ref.edge];
    for (const e of c.edges) if (state[e.type].perEdge[e.edge] !== m) throw new Error('edges that meet differ in crossings');
    const taken = new Uint8Array(m);
    for (let k = 0; k + 1 < m && orbits < limit; k++) {
      const i = opts.order === 'down' ? m - 2 - k : k;
      const other = m - 2 - i;
      if (taken[i] || taken[i + 1]) continue;
      if (c.twoWay && (taken[other] || taken[other + 1])) continue;
      if (!removable(state, offs, c, i, m)) continue;
      // The orbit's two pairs on an edge share the middle crossing: every type has its turn at one of
      // them (a type with neither would need a neighbour with both), and that one is removed.
      const shared = c.twoWay && Math.abs(other - i) === 1;
      taken[i] = taken[i + 1] = 1;
      if (c.twoWay) taken[other] = taken[other + 1] = 1;
      orbits++;
      for (const e of c.edges) {
        const li = pairAt(e, i, m), p = offs[e.type][e.edge] + li;
        if (shared && !turnAt(state[e.type], offs[e.type], e.edge, li)) continue;
        if (marks[e.type][p]) continue;
        marks[e.type][p] = marks[e.type][p + 1] = 1;
        picked[e.type].push({ edge: e.edge, i: li });
      }
    }
  }
  if (orbits === 0) return null;
  const types = {} as Record<HexType, DepokeIteration>;
  const next = {} as Record<HexType, Border>;
  for (const T of HEX_TYPES) {
    const b = state[T], o = offs[T], n = b.mate.length;
    // the other crossing of a removed pair
    const partner = new Int32Array(n).fill(-1);
    const removed: DepokePair[] = picked[T].sort((x, y) => x.edge - y.edge || x.i - y.i).map(({ edge, i }) => {
      const p = o[edge] + i, m = b.perEdge[edge];
      partner[p] = p + 1;
      partner[p + 1] = p;
      const cases = (nb.get(`${T}.${edge}`) ?? []).map(({ U, jj }) => ({ type: U, edge: jj, i: m - 2 - i, turn: turnAt(state[U], offs[U], jj, m - 2 - i) }));
      return { edge, i, kind: b.mate[p] === p + 1 ? 'turn' as const : 'join' as const, lines: [Math.min(p, b.mate[p]), Math.min(p + 1, b.mate[p + 1])] as const, cases };
    });
    const t = takeOff(b, o, partner);
    next[T] = t.state;
    types[T] = { state: t.state, removed, closed: t.closed, from: t.from, into: t.into };
  }
  return { types, state: next, orbits };
}

let nbCache: Map<string, { U: HexType; jj: number }[]> | null = null;
function neighbours(): Map<string, { U: HexType; jj: number }[]> {
  if (nbCache) return nbCache;
  nbCache = new Map();
  for (const a of adjacencies()) (nbCache.get(`${a.T}.${a.j}`) ?? nbCache.set(`${a.T}.${a.j}`, []).get(`${a.T}.${a.j}`)!).push({ U: a.U, jj: a.jj });
  return nbCache;
}

/** Steps until no orbit is removable: every step, and the state left. */
export function depokeAll(state: State, opts: StepOptions = {}): { steps: WholeStep[]; state: State } {
  const steps: WholeStep[] = [];
  for (let s = depokeStep(state, opts); s; s = depokeStep(state, opts)) { steps.push(s); state = s.state; }
  return { steps, state };
}

/** How many orbits of a state are removable. */
export function removableOrbits(state: State): number {
  const offs = Object.fromEntries(HEX_TYPES.map((T) => [T, offsetsOf(state[T])])) as Record<HexType, number[]>;
  let n = 0;
  for (const c of edgeClasses()) {
    const m = state[c.edges[0].type].perEdge[c.edges[0].edge];
    for (let i = 0; i + 1 < m; i++) if (!(c.twoWay && m - 2 - i < i) && removable(state, offs, c, i, m)) n++;
  }
  return n;
}

/**
 * Pairs at which every type across the edge has a turn (the condition as
 * first stated, one type and one edge at a time), and those of them whose
 * orbit is not removable: some type holding the turn can also lie against
 * a type that neither has the turn nor has turns across all its own
 * neighbours.
 */
export function certainPokes(state: State): { certain: number; blocked: number } {
  const offs = Object.fromEntries(HEX_TYPES.map((T) => [T, offsetsOf(state[T])])) as Record<HexType, number[]>;
  const nb = neighbours();
  let certain = 0, blocked = 0;
  for (const c of edgeClasses()) {
    const m = state[c.edges[0].type].perEdge[c.edges[0].edge];
    for (let i = 0; i + 1 < m; i++) {
      const ok = removable(state, offs, c, i, m);
      for (const e of c.edges) {
        const li = pairAt(e, i, m);
        if (turnAt(state[e.type], offs[e.type], e.edge, li)) continue;
        const all = (nb.get(`${e.type}.${e.edge}`) ?? []).every(({ U, jj }) => turnAt(state[U], offs[U], jj, m - 2 - li));
        if (!all) continue;
        certain++;
        if (!ok) blocked++;
      }
    }
  }
  return { certain, blocked };
}

/**
 * Which reduction a stack of levels is built with. `corners` adds corner
 * steps (`corners.ts`) to depoking, the two in turn until neither changes
 * anything: `circles` takes off a ring only where every vertex of its
 * corner class has a closed circle, `cornerLoops` also where one of the
 * three types joins its two lines instead (a corner-loop: a poke round a
 * vertex). Left out, the levels are depoked only.
 */
export interface ReduceOptions { readonly corners?: 'circles' | 'cornerLoops' }

const reduceKey = (opts: ReduceOptions): string => opts.corners ?? '';

/** Depoking steps, with corner steps if asked for, until nothing is left to take off. */
export function reduceAll(state: State, opts: ReduceOptions & StepOptions = {}): { steps: WholeStep[]; state: State } {
  if (!opts.corners) return depokeAll(state, opts);
  return reduceWith(depokeAll, state, { joins: opts.corners === 'cornerLoops', order: opts.order });
}

/**
 * A combination's depoked metatiles, level on level, each built from the
 * depoked level below (T3); only the tiles are full metatiles. Each level
 * keeps its own state (its `chords` grow with the level); `id` numbers the
 * distinct pairings, so `repeat` can say where the levels start to repeat.
 * Climb, Build-up and the Meta Explorer's Depoked mode all build on this.
 */
export class DepokedLevels {
  private readonly states: State[];
  /** By level L: the `step` of level L, and the depoking steps from it to level L + 1. */
  private readonly ups: { composed: ReturnType<typeof step>; steps: WholeStep[] }[] = [];
  private readonly distinct: State[] = [];
  private readonly ids: number[] = [];

  constructor(readonly rule: readonly number[], readonly combo: string, readonly opts: ReduceOptions = {}) {
    const base = baseState([...rule], [...combo].map(Number));
    this.states = [reduceAll(base, opts).state];
    this.distinct.push(this.states[0]);
    this.ids.push(0);
  }

  private grow(level: number): void {
    while (this.states.length <= level) {
      const L = this.states.length - 1;
      const composed = step(this.states[L]);
      const done = reduceAll(composed.state, this.opts);
      this.ups[L] = { composed, steps: done.steps };
      this.states.push(done.state);
      let hit = this.distinct.findIndex((x) => sameState(x, done.state));
      if (hit < 0) { this.distinct.push(done.state); hit = this.distinct.length - 1; }
      this.ids.push(hit);
    }
  }

  state(level: number): State { this.grow(level); return this.states[level]; }

  /** Level L + 1 composed of the depoked level-L metatiles, and the circuits closing inside each type. */
  composed(L: number): ReturnType<typeof step> { this.grow(L + 1); return this.ups[L].composed; }

  /** The depoking steps from the composed level to this level's metatiles; none at level 0. */
  build(level: number): WholeStep[] { if (level === 0) return []; this.grow(level); return this.ups[level - 1].steps; }

  /** Which distinct pairing the level has. */
  id(level: number): number { this.grow(level); return this.ids[level]; }

  /** Levels built so far. */
  built(): number { return this.states.length; }

  /** How many distinct pairings the levels built have. */
  distinctCount(): number { return this.distinct.length; }

  /** The first level whose metatiles equal an earlier level's, among those built: level l + length has those of level l from `start` on. */
  repeat(): { readonly start: number; readonly length: number } | null {
    for (let l = 1; l < this.ids.length; l++) {
      const first = this.ids.indexOf(this.ids[l]);
      if (first < l) return { start: first, length: l - first };
    }
    return null;
  }
}

const stacks = new Map<string, DepokedLevels>();

/** Drop every combination's shared stack and full metatiles (`depokedLevels`, `depokeSteps`): for a sweep over many combinations. */
export function forgetStacks(): void { stacks.clear(); families.clear(); }

/** The one stack of depoked levels of a combination, for each reduction. */
export function depokedLevels(rule: readonly number[], combo: string, opts: ReduceOptions = {}): DepokedLevels {
  const key = `${rule.join('')}|${combo}|${reduceKey(opts)}`;
  let d = stacks.get(key);
  if (!d) stacks.set(key, (d = new DepokedLevels(rule, combo, opts)));
  return d;
}

/** The full metatiles of a combination, for depoking them directly (`depokeSteps`, `depokedLines`). */
interface Family { readonly raw: State[]; readonly direct: Map<number, WholeStep[]>; readonly opts: ReduceOptions }
const families = new Map<string, Family>();

function family(rule: readonly number[], combo: string, opts: ReduceOptions = {}): Family {
  const key = `${rule.join('')}|${combo}|${reduceKey(opts)}`;
  let f = families.get(key);
  if (!f) families.set(key, (f = { raw: [baseState([...rule], [...combo].map(Number))], direct: new Map(), opts }));
  return f;
}

function rawState(f: Family, level: number): State {
  while (f.raw.length <= level) f.raw.push(step(f.raw[f.raw.length - 1]).state);
  return f.raw[level];
}

function directSteps(f: Family, level: number): WholeStep[] {
  let s = f.direct.get(level);
  if (!s) f.direct.set(level, (s = reduceAll(rawState(f, level), f.opts).steps));
  return s;
}

/**
 * A type's level-`level` metatile taken step by step from the full
 * metatile to the one with no removable orbit left. Each iteration's
 * positions refer to the state of the iteration before it (the full
 * metatile for the first).
 */
export function depokeSteps(rule: readonly number[], combo: string, level: number, type: HexType, opts: ReduceOptions = {}): DepokeIteration[] {
  return directSteps(family(rule, combo, opts), level).map((s) => s.types[type]);
}

/**
 * Every type's level-`level` metatile with no removable orbit left. Built
 * from the level below: the depoked metatiles of level n + 1 are the
 * depoked `step` of the depoked metatiles of level n (DEPOKE.md, T3), so
 * the full metatiles are never made. `chords` here leaves out the tiles of
 * turns given up between children at every level below, so it is less than
 * the `chords` of `depokeSteps`, which counts every tile inside the type.
 */
export function depokedState(rule: readonly number[], combo: string, level: number, opts: ReduceOptions = {}): State {
  return depokedLevels(rule, combo, opts).state(level);
}

/**
 * The steps from the `step` of the depoked level below to this level's
 * depoked metatiles: what is left to remove once the children are depoked.
 * Empty at level 0.
 */
export function depokedBuild(rule: readonly number[], combo: string, level: number, opts: ReduceOptions = {}): WholeStep[] {
  return depokedLevels(rule, combo, opts).build(level);
}

/** Where the lines of a full metatile go in the depoked one. */
export interface DepokedLines {
  /**
   * By border position of the full metatile: the depoked line that the line
   * through this crossing is part of, by its lower depoked position; −1 for
   * a turn that was removed (it lies in the neighbours' lines now), −2 for
   * a line on a circuit closed inside the type.
   */
  readonly into: Int32Array;
  /** By depoked border position: the position in the full metatile. */
  readonly at: Int32Array;
}

/** The map from a type's full level-`level` metatile to its depoked one, composed over the steps of `depokeSteps`. */
export function depokedLines(rule: readonly number[], combo: string, level: number, type: HexType, opts: ReduceOptions = {}): DepokedLines {
  const f = family(rule, combo, opts);
  const steps = directSteps(f, level).map((s) => s.types[type]);
  const n = rawState(f, level)[type].mate.length;
  const into = Int32Array.from({ length: n }, (_, p) => p);
  // `into` holds a position of the current state while the line is alive, and −1 or −2 once it is not
  let at = Int32Array.from({ length: n }, (_, p) => p);
  for (const s of steps) {
    for (let p = 0; p < n; p++) if (into[p] >= 0) into[p] = s.into[into[p]];
    at = s.from.map((q) => at[q]);
  }
  const mate = steps.length ? steps[steps.length - 1].state.mate : rawState(f, level)[type].mate;
  for (let p = 0; p < n; p++) if (into[p] >= 0) into[p] = Math.min(into[p], mate[into[p]]);
  return { into, at };
}

/**
 * A metatile with each bundle of parallel lines drawn as one line. Two
 * lines are parallel when their ends are next to each other at both ends:
 * crossings p and p + 1 of one edge joined to crossings q and q − 1 of one
 * edge. `width[k]` is the number of lines in the bundle whose kept line has
 * lower position k in `border`.
 */
export function bundles(b: Border): { border: Border; width: Int32Array } {
  const o = offsetsOf(b), n = b.mate.length;
  const edgeOf = new Int32Array(n);
  for (let j = 0; j < 6; j++) for (let p = o[j]; p < o[j + 1]; p++) edgeOf[p] = j;
  // keep[p]: the crossing is the first of its bundle's run on this side
  const keep = new Uint8Array(n).fill(1);
  for (let p = 0; p + 1 < n; p++) {
    const q = b.mate[p];
    // seen from each line's lower end only, so the kept line of a bundle is its first going round
    if (q > p + 1 && edgeOf[p] === edgeOf[p + 1] && b.mate[p + 1] === q - 1 && edgeOf[q] === edgeOf[q - 1]) { keep[p + 1] = 0; keep[q - 1] = 0; }
  }
  const rank = new Int32Array(n).fill(-1);
  let count = 0;
  for (let p = 0; p < n; p++) if (keep[p]) rank[p] = count++;
  const perEdge = [0, 1, 2, 3, 4, 5].map((j) => { let k = 0; for (let p = o[j]; p < o[j + 1]; p++) k += keep[p]; return k; });
  const mate = new Int32Array(count), chords = new Float64Array(count), width = new Int32Array(count);
  for (let p = 0; p < n; p++) {
    if (!keep[p]) continue;
    if (!keep[b.mate[p]]) throw new Error('a bundle kept one end of a line');
    mate[rank[p]] = rank[b.mate[p]];
    chords[rank[p]] = b.chords[p];
  }
  for (let p = 0; p < n; p++) {
    if (b.mate[p] < p) continue;
    let first = p;
    while (!keep[first]) first--;
    width[rank[first]]++;
  }
  for (let k = 0; k < count; k++) if (mate[k] < k) width[k] = width[mate[k]];
  return { border: { perEdge, mate, chords }, width };
}
