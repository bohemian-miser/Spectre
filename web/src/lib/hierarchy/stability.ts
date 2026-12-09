/**
 * How many levels a combination's reduced metatiles take to repeat
 * (docs/research/stability).
 *
 * The reduced level L is the combination's stack of levels with depoking
 * and whole corner circles taken off (`DepokedLevels` with `corners:
 * 'circles'`): level L + 1 is the `step` of level L, reduced. Both `step`
 * and the reduction read only the crossings on each edge and the pairing
 * (`perEdge`, `mate`); tile counts are carried along and never decide
 * anything (test). So once level L₀ + p has the crossings and pairing of
 * level L₀ (`sameState`), every later level repeats with period p.
 *
 * `stability` builds levels until one repeats an earlier one, or until a
 * level cap or a crossing cap, and records per level the crossings, the
 * corner circles taken off while building it, the circuits closing there
 * with their tile counts, and what the reduction keeps (FORMAL.md, Gap 3):
 * corner-loops (a poke round a vertex: two of the three metatiles hold the
 * innermost corner arc and the third passes the strand through), circles
 * kept at a configuration whose class has a corner without the arc, and
 * turns facing each other at a pair that is not removable. Once the levels
 * repeat it adds the obligations of FORMAL.md §6 that are computed per
 * combination: the other order of moves and one move at a time give the
 * same levels (6), `verify` of the catalogue (7), and the fates with each
 * edge marked carried or growing (9 to 11).
 *
 * `commutes` checks that the levels built from below are those of the full
 * metatiles reduced directly, as far as the full metatiles can be built.
 */
import { HEX_TYPES } from '../../core';
import { baseState, sameState, step, type State } from '../../pages/period/period';
import { Borders } from './borders';
import { adjacencies } from '../../pages/harmonicProof/adjacency';
import { catalogue as buildCatalogue, verify } from './catalogue';
import { cornerArcs, cornerStep, isCornerStep, vertexAtlas } from './corners';
import { DepokedLevels, depokeStep, reduceAll, type WholeStep } from './depoke';
import { Fates } from './fates';
import { NeighbourDependent, PARTIAL, chordTiles, tilesComposed, tilesThrough, type LineTiles } from './tileCount';

const CIRCLES = { corners: 'circles' } as const;

export type Outcome = 'stable' | 'unstable' | 'undecided';

export interface StabilityOptions {
  /** Build no level above this one. */
  readonly maxLevel: number;
  /** Stop after the first level with more crossings than this. */
  readonly maxCrossings: number;
}

export interface StabilityLevel {
  readonly level: number;
  /** Crossings of the nine reduced metatiles. */
  readonly crossings: number;
  /** Corner-loops in the reduced metatiles: configurations with exactly two of the three innermost corner arcs. */
  readonly cornerLoops: number;
  /** Closed circles round a vertex kept in the reduced metatiles, counted once per configuration and depth. */
  readonly keptCircles: number;
  /** Turns facing each other across an edge, kept: per pair of edges that meet, the pairs where both sides have the turn. */
  readonly facingTurns: number;
  /** Corner circles taken off while building this level, one per configuration. */
  readonly circles: number;
  /** Circuits closing at this level. */
  readonly circuits: number;
  /** Their tile counts, in the library's order; null for one whose count depends on what lies across. */
  readonly tiles: readonly (string | null)[];
}

export interface LineFates {
  readonly always: number;
  readonly never: number;
  readonly depends: number;
  /** Of the `depends` lines, those from which a non-closing path reaches a cycle with a growing edge; the rest close in every regular tiling. */
  readonly dependsGrowing: number;
}

export interface Stability {
  readonly rule: string;
  readonly combo: string;
  readonly outcome: Outcome;
  /** Level L₀ + p has the metatiles of level L₀; null unless stable. */
  readonly start: number | null;
  readonly period: number | null;
  /** What ended the build: a repeat, the level cap or the crossing cap. */
  readonly stop: 'repeat' | 'level' | 'crossings';
  /** Levels 0 to L₀ + p, or to the cap. */
  readonly levels: readonly StabilityLevel[];
  /** Circuits closing at levels 0 to L₀, plus one class per circuit closing over one period after; null unless stable. */
  readonly catalogue: number | null;
  /** Fates of the lines of levels L₀ to L₀ + p − 1; null unless stable. */
  readonly fates: LineFates | null;
  /** Whether the fates graph has a cycle of non-closing edges with a growing edge, and one without hops; null unless stable. */
  readonly cycles: { readonly growing: boolean; readonly hopFree: boolean } | null;
  /** `verify(borders, cat, L₀ + k·p)`: passed, threw `NeighbourDependent`, or differed; null unless stable. */
  readonly verify: 'pass' | 'neighbour' | 'fail' | null;
}

const crossingsOf = (s: State): number => HEX_TYPES.reduce((a, T) => a + s[T].mate.length, 0);

/** Whether corner c of a metatile has its innermost arc: the last crossing of edge c joined to the first of edge c + 1. */
function innermost(s: State, T: (typeof HEX_TYPES)[number], c: number): boolean {
  const b = s[T], c1 = (c + 1) % 6;
  if (!b.perEdge[c] || !b.perEdge[c1]) return false;
  let end = 0;
  for (let j = 0; j <= c; j++) end += b.perEdge[j];
  let start = 0;
  for (let j = 0; j < c1; j++) start += b.perEdge[j];
  return b.mate[end - 1] === start;
}

/** Configurations with exactly two of the three innermost arcs (FORMAL.md, Gap 3). */
export const cornerLoopsAt = (s: State): number => vertexAtlas().filter((g) => g.filter((c) => innermost(s, c.type, c.corner)).length === 2).length;

/** Closed circles round a vertex: per configuration, arcs of the three metatiles whose depths match all the way round. */
export function keptCirclesAt(s: State): number {
  let n = 0;
  for (const g of vertexAtlas()) {
    const arcs = g.map((x) => cornerArcs(s[x.type], x.corner));
    for (const a of arcs[0]) {
      const b = arcs[1].find((x) => x.depth[0] === a.depth[1]);
      if (b && arcs[2].some((x) => x.depth[0] === b.depth[1] && x.depth[1] === a.depth[0])) n++;
    }
  }
  return n;
}

let edgePairs: { T: (typeof HEX_TYPES)[number]; j: number; U: (typeof HEX_TYPES)[number]; jj: number }[] | null = null;

/** Turns facing each other: per pair of edges that can meet (each pair once), the pairs where both have a turn. */
export function facingTurnsAt(s: State): number {
  edgePairs ??= adjacencies().filter((a) => `${a.T}.${a.j}` <= `${a.U}.${a.jj}`);
  let n = 0;
  for (const { T, j, U, jj } of edgePairs) {
    const a = s[T], b = s[U], m = a.perEdge[j];
    let oa = 0, ob = 0;
    for (let k = 0; k < j; k++) oa += a.perEdge[k];
    for (let k = 0; k < jj; k++) ob += b.perEdge[k];
    for (let i = 0; i + 1 < m; i++) if (a.mate[oa + i] === oa + i + 1 && b.mate[ob + m - 2 - i] === ob + m - 1 - i) n++;
  }
  return n;
}

const circlesIn = (steps: readonly WholeStep[]): number => steps.filter(isCornerStep).reduce((a, s) => a + s.circles.length, 0);

const show = (x: bigint | null): string | null => (x === null ? null : String(x));

export function stability(rule: string, combo: string, opts: StabilityOptions): Stability {
  const r = [...rule].map(Number);
  const stack = new DepokedLevels(r, combo, CIRCLES);
  const base = baseState(r, [...combo].map(Number));
  const baseSteps = reduceAll(base, CIRCLES).steps;
  const levels: StabilityLevel[] = [];
  let tiles: LineTiles<bigint | null> | null = null;
  let stop: Stability['stop'] = 'level';
  for (let level = 0; level <= opts.maxLevel; level++) {
    const s = stack.state(level);
    let circuits: { tiles: bigint | null }[];
    if (level === 0) {
      const t = tilesThrough<bigint | null>(base, chordTiles(base), baseSteps, PARTIAL);
      tiles = t.tiles;
      circuits = t.circuits;
    } else {
      const below: LineTiles<bigint | null> = tiles!;
      const c: ReturnType<typeof tilesComposed<bigint | null>> = tilesComposed<bigint | null>(stack.state(level - 1), below, PARTIAL);
      const t: ReturnType<typeof tilesThrough<bigint | null>> = tilesThrough<bigint | null>(c.state, c.tiles, stack.build(level), PARTIAL);
      tiles = t.tiles;
      circuits = [...c.circuits, ...t.circuits];
    }
    levels.push({
      level,
      crossings: crossingsOf(s),
      cornerLoops: cornerLoopsAt(s),
      keptCircles: keptCirclesAt(s),
      facingTurns: facingTurnsAt(s),
      circles: circlesIn(level ? stack.build(level) : baseSteps),
      circuits: circuits.length,
      tiles: circuits.map((c) => show(c.tiles)),
    });
    if (stack.repeat()) { stop = 'repeat'; break; }
    if (crossingsOf(s) > opts.maxCrossings) { stop = 'crossings'; break; }
  }
  const rep = stack.repeat();
  if (!rep) return { rule, combo, outcome: 'undecided', start: null, period: null, stop, levels, catalogue: null, fates: null, cycles: null, verify: null };
  const { start, length: period } = rep;
  const catalogue = levels.slice(0, start + period + 1).reduce((a, l) => a + l.circuits, 0);
  const borders = new Borders(r, combo, { depoked: true, ...CIRCLES, stack });
  const fates = Fates.of(borders)!;
  const count = { always: 0, never: 0, depends: 0, dependsGrowing: 0 };
  for (let l = start; l < start + period; l++) for (const T of HEX_TYPES) {
    const m = stack.state(l)[T].mate;
    for (let p = 0; p < m.length; p++) if (m[p] > p) {
      const f = fates.fate(l, T, p);
      count[f.kind]++;
      if (f.kind === 'depends' && f.growing) count.dependsGrowing++;
    }
  }
  let checked: Stability['verify'];
  try {
    const cat = buildCatalogue(borders)!;
    checked = verify(borders, cat, start + cat.recurrence.length * period) === null ? 'pass' : 'fail';
  } catch (e) {
    if (!(e instanceof NeighbourDependent)) throw e;
    checked = 'neighbour';
  }
  return { rule, combo, outcome: 'stable', start, period, stop, levels, catalogue, fates: count, cycles: fates.cycles(), verify: checked };
}

/**
 * Depoking and corner steps one move at a time until neither has a move
 * left: each step takes off one orbit or one corner layer. With
 * `circlesFirst` a corner step is taken whenever there is one.
 */
export function reduceOneByOne(state: State, circlesFirst: boolean): State {
  for (;;) {
    const a = circlesFirst ? cornerStep(state, { limit: 1 }) : depokeStep(state, { limit: 1 });
    if (a) { state = a.state; continue; }
    const b = circlesFirst ? depokeStep(state, { limit: 1 }) : cornerStep(state, { limit: 1 });
    if (!b) return state;
    state = b.state;
  }
}

/**
 * The guards of FORMAL.md §6, item 6, on the levels built from below: each
 * level from 1 to `top` rebuilt from the level below with the moves in the
 * other order along each class (`order`), one move at a time depoking
 * first (`single`), and one at a time corner circles first
 * (`circlesFirst`). Each is the first level that differs, or null.
 */
export function guards(rule: string, combo: string, top: number): { order: number | null; single: number | null; circlesFirst: number | null } {
  const stack = new DepokedLevels([...rule].map(Number), combo, CIRCLES);
  const out: { order: number | null; single: number | null; circlesFirst: number | null } = { order: null, single: null, circlesFirst: null };
  for (let level = 1; level <= top; level++) {
    const up = step(stack.state(level - 1)).state, want = stack.state(level);
    if (out.order === null && !sameState(reduceAll(up, { ...CIRCLES, order: 'down' }).state, want)) out.order = level;
    if (out.single === null && !sameState(reduceOneByOne(up, false), want)) out.single = level;
    if (out.circlesFirst === null && !sameState(reduceOneByOne(up, true), want)) out.circlesFirst = level;
  }
  return out;
}

/**
 * Reduce each level's full metatiles directly and compare with the level
 * built from below, from level 0 up to `top` or the last level whose full
 * metatiles have at most `maxCrossings` crossings. `to` is the last level
 * compared (−1 for none), `failed` the first that differs.
 */
export function commutes(rule: string, combo: string, top: number, maxCrossings: number): { to: number; failed: number | null } {
  const r = [...rule].map(Number);
  const stack = new DepokedLevels(r, combo, CIRCLES);
  let full = baseState(r, [...combo].map(Number));
  let to = -1;
  for (let level = 0; level <= top; level++) {
    if (level) full = step(full).state;
    if (crossingsOf(full) > maxCrossings) break;
    if (!sameState(reduceAll(full, CIRCLES).state, stack.state(level))) return { to, failed: level };
    to = level;
  }
  return { to, failed: null };
}
