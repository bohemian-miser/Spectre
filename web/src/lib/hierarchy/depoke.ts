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
import { baseState, step, type Border, type State } from '../../pages/period/period';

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
    const b = state[T], o = offs[T], gone = marks[T], n = b.mate.length;
    // the other crossing of a removed pair
    const partner = new Int32Array(n).fill(-1);
    const removed: DepokePair[] = picked[T].sort((x, y) => x.edge - y.edge || x.i - y.i).map(({ edge, i }) => {
      const p = o[edge] + i, m = b.perEdge[edge];
      partner[p] = p + 1;
      partner[p + 1] = p;
      const cases = (nb.get(`${T}.${edge}`) ?? []).map(({ U, jj }) => ({ type: U, edge: jj, i: m - 2 - i, turn: turnAt(state[U], offs[U], jj, m - 2 - i) }));
      return { edge, i, kind: b.mate[p] === p + 1 ? 'turn' as const : 'join' as const, lines: [Math.min(p, b.mate[p]), Math.min(p + 1, b.mate[p + 1])] as const, cases };
    });
    const rank = new Int32Array(n).fill(-1), from: number[] = [];
    for (let p = 0; p < n; p++) if (!gone[p]) { rank[p] = from.length; from.push(p); }
    const perEdge = [0, 1, 2, 3, 4, 5].map((j) => { let k = 0; for (let p = o[j]; p < o[j + 1]; p++) if (!gone[p]) k++; return k; });
    const mate = new Int32Array(from.length).fill(-1), chords = new Float64Array(from.length);
    const into = new Int32Array(n).fill(-3);
    for (const start of from) {
      if (mate[rank[start]] >= 0) continue;
      const walked: number[] = [];
      let p = start, tiles = 0;
      for (;;) {
        const q = b.mate[p];
        walked.push(p, q);
        tiles += b.chords[p];
        if (!gone[q]) {
          const lo = Math.min(rank[start], rank[q]);
          mate[rank[start]] = rank[q];
          mate[rank[q]] = rank[start];
          chords[rank[start]] = chords[rank[q]] = tiles;
          for (const x of walked) into[x] = lo;
          break;
        }
        p = partner[q];
      }
    }
    const closed: { lines: number[]; edges: number[] }[] = [];
    const edgeAt = (p: number): number => { let j = 0; while (p >= o[j + 1]) j++; return j; };
    for (let s = 0; s < n; s++) {
      if (into[s] !== -3) continue;
      if (b.mate[s] === partner[s]) { into[s] = into[b.mate[s]] = -1; continue; }
      const lines: number[] = [], edges: number[] = [];
      let p = s;
      do {
        const q = b.mate[p];
        into[p] = into[q] = -2;
        lines.push(Math.min(p, q));
        edges.push(edgeAt(q));
        p = partner[q];
      } while (p !== s);
      closed.push({ lines, edges });
    }
    next[T] = { perEdge, mate, chords };
    types[T] = { state: next[T], removed, closed, from: Int32Array.from(from), into };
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

interface Family { readonly raw: State[]; readonly reduced: State[]; readonly direct: Map<number, WholeStep[]> }
const families = new Map<string, Family>();

function family(rule: readonly number[], combo: string): Family {
  const key = `${rule.join('')}|${combo}`;
  let f = families.get(key);
  if (!f) {
    const base = baseState([...rule], [...combo].map(Number));
    families.set(key, (f = { raw: [base], reduced: [depokeAll(base).state], direct: new Map() }));
  }
  return f;
}

function rawState(f: Family, level: number): State {
  while (f.raw.length <= level) f.raw.push(step(f.raw[f.raw.length - 1]).state);
  return f.raw[level];
}

function directSteps(f: Family, level: number): WholeStep[] {
  let s = f.direct.get(level);
  if (!s) f.direct.set(level, (s = depokeAll(rawState(f, level)).steps));
  return s;
}

/**
 * A type's level-`level` metatile taken step by step from the full
 * metatile to the one with no removable orbit left. Each iteration's
 * positions refer to the state of the iteration before it (the full
 * metatile for the first).
 */
export function depokeSteps(rule: readonly number[], combo: string, level: number, type: HexType): DepokeIteration[] {
  return directSteps(family(rule, combo), level).map((s) => s.types[type]);
}

/**
 * Every type's level-`level` metatile with no removable orbit left. Built
 * from the level below: the depoked metatiles of level n + 1 are the
 * depoked `step` of the depoked metatiles of level n (DEPOKE.md, T3), so
 * the full metatiles are never made. `chords` here leaves out the tiles of
 * turns given up between children at every level below, so it is less than
 * the `chords` of `depokeSteps`, which counts every tile inside the type.
 */
export function depokedState(rule: readonly number[], combo: string, level: number): State {
  const f = family(rule, combo);
  while (f.reduced.length <= level) f.reduced.push(depokeAll(step(f.reduced[f.reduced.length - 1]).state).state);
  return f.reduced[level];
}

/**
 * The steps from the `step` of the depoked level below to this level's
 * depoked metatiles: what is left to remove once the children are depoked.
 * Empty at level 0.
 */
export function depokedBuild(rule: readonly number[], combo: string, level: number): WholeStep[] {
  return level === 0 ? [] : depokeAll(step(depokedState(rule, combo, level - 1)).state).steps;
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
export function depokedLines(rule: readonly number[], combo: string, level: number, type: HexType): DepokedLines {
  const f = family(rule, combo);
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
