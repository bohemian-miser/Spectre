/**
 * What the Strong harmonics page computes for a combination, a level n and a
 * circuit: the circuits to choose from, the verdict with its matrix, the
 * circuit's tiles with the line each lies in, and the strand two levels up
 * walked from the stand-in of the circuit's first crossing.
 */
import { childType, type HexType } from '../../core';
import { xformInRoot } from '../../lib/hexBoard';
import { run, type State } from '../period/period';
import { Unfolder, type RawVisit } from '../harmonicProof/unfold';
import { PieceGraph, edgeOfPos, offsets } from '../harmonicProof/simulation';
import { walkPieces, twoDown } from '../harmonicProof/chain';
import { LineCounter, lineKey, verdict, type Verdict } from './lines';
import { repeatingTypes } from './repeat';

export const RULE = [0, 2, 3, 4, 6, 8];
/** Circuits offered, by the level they close at. */
export const TOP = 6;

/**
 * A circuit closing in a level-`level` supertile of `type` (a Delta unless
 * named), as its child passes; or, `open`, the stretch of an open strand
 * that crosses that supertile, as the child passes of the arc.
 */
export interface Pick { readonly level: number; readonly length: number; readonly passes: [number, number, number][]; readonly type?: HexType; readonly open?: boolean }

/**
 * `states` runs to the top level circuits are offered at; `u` one level
 * further, so that pieces one level below a circuit's top can be grown two
 * levels.
 */
export interface Setup { readonly rule: readonly number[]; readonly combo: string; readonly states: readonly State[]; readonly u: Unfolder; readonly circuits: readonly Pick[] }

export function setup(combo: string, rule: readonly number[] = RULE, top = TOP): Setup {
  const all = run([...rule], [...combo].map(Number), top + 1).states;
  const states = all.slice(0, top + 1);
  const u = new Unfolder(all);
  const seen = new Set<string>();
  const circuits: Pick[] = [];
  for (let level = 2; level <= top; level++) {
    for (const c of u.circuits(level, 'Delta')) {
      const length = u.length(level, 'Delta', c);
      const k = `${length}`;
      if (seen.has(k)) continue; // a circuit is its word: keep where it first closes
      seen.add(k);
      circuits.push({ level, length, passes: c });
    }
  }
  return { rule, combo, states, u, circuits };
}

/** The base levels a pick can be tested at: its pieces lie below its top level, and grow two levels within the levels built. */
export function baseLevels(s: Setup, pick: Pick): number[] {
  const top = Math.min(pick.level - 1, s.u.states.length - 3);
  return Array.from({ length: Math.max(0, top + 1) }, (_, k) => k);
}

export interface LevelResult {
  readonly k: number;
  readonly strong: boolean;
  /** distinct level-k lines the pick uses, and how many of them fail */
  readonly used: number;
  readonly failing: number;
  /** types whose level-(k + 2) metatile is their level-k one */
  readonly identity: ReadonlySet<HexType>;
}

/** The test at one base level, settling only the pick's own lines. */
export function testAt(s: Setup, pick: Pick, k: number): LevelResult {
  const counter = new LineCounter(s.u, k);
  const v = counter.circuit(pick.level, pick.type ?? 'Delta', pick.passes);
  const identity = repeatingTypes(s.u.states, s.rule, s.combo, k);
  const vd = verdict(s.u.states, k, v, s.u, undefined, identity, false);
  return { k, strong: vd.strong, used: vd.used, failing: vd.failing.length, identity };
}

export interface TilePass { readonly t: HexType; readonly x: readonly number[]; readonly a: number; readonly b: number; readonly line: number }

/** The circuit's tiles in order, each with the level-n line it lies in. */
export function tilesOf(s: Setup, pick: Pick, n: number, counter: LineCounter): TilePass[] {
  const out: TilePass[] = [];
  const top = pick.type ?? 'Delta';
  const world = { root: top, level: pick.level, startId: '' };
  const down = (level: number, type: HexType, enter: number, path: number[], line: number): void => {
    if (level === 0) {
      const o = offsets(s.states[0][type]);
      const exit = s.states[0][type].mate[enter];
      out.push({ t: type, x: xformInRoot(world, path.join('.')), a: edgeOfPos(o, enter).j, b: edgeOfPos(o, exit).j, line });
      return;
    }
    for (const [slot, e] of s.u.childPasses(level, type, enter)) down(level - 1, childType(type, slot)!, e, [...path, slot], line);
  };
  for (const v of s.u.rawAt(pick.level, top, pick.passes, n)) {
    const line = counter.index.get(lineKey(v.type, v.enter, v.exit))!;
    down(n, v.type, v.enter, [...v.path], line);
  }
  return out;
}

export interface Result {
  readonly verdict: Verdict;
  readonly tiles: readonly TilePass[];
  /** the strand two levels up from the stand-in of the first crossing: its line counts, length, and whether it closed */
  readonly up: { readonly counts: readonly number[]; readonly length: number; readonly closed: boolean } | null;
}

/** Up to this many lines, `analyse` settles every line's crossings and the matrix is shown whole; above, only the circuit's lines are settled and shown as rows. */
export const ALL_LINES = 40;

export function analyse(s: Setup, pick: Pick, n: number): Result {
  const counter = new LineCounter(s.u, n);
  const top = pick.type ?? 'Delta';
  const v = counter.circuit(pick.level, top, pick.passes);
  // every line's crossings are settled only while the matrix is small enough to show whole; else just the circuit's
  const vd = verdict(s.u.states, n, v, s.u, undefined, repeatingTypes(s.u.states, s.rule, s.combo, n), counter.lines.length <= ALL_LINES);
  const tiles = pick.length <= 30000 ? tilesOf(s, pick, n, counter) : [];
  // walk two levels up on the circuit's own pieces from the first crossing's stand-in
  const raw: RawVisit[] = s.u.rawAt(pick.level, top, pick.passes, n);
  let up: Result['up'] = null;
  // an open strand has no circuit to walk two levels up
  if (pick.open) return { verdict: vd, tiles, up };
  const first = raw.find((r) => {
    const e = edgeOfPos(offsets(s.u.states[n][r.type]), r.enter);
    return vd.lifts.match.get(r.type, e.j, e.i) !== undefined;
  });
  if (first && n + 2 < s.u.states.length) {
    const e = edgeOfPos(offsets(s.u.states[n][first.type]), first.enter);
    const w = walkPieces(s.u.states, n + 2, new PieceGraph(top), first.path.join('.'), e.j, vd.lifts.match.get(first.type, e.j, e.i)!, 2e6);
    const counts = new Array<number>(v.length).fill(0);
    let length = 0;
    if (w.closed) {
      for (const x of twoDown(s.u, n, w.visits)) counts[counter.index.get(lineKey(x.type, x.enter, x.exit))!]++;
      length = w.visits.reduce((a, x) => a + s.u.states[n + 2][x.type].chords[x.enter], 0);
    }
    up = { counts, length, closed: w.closed };
  }
  return { verdict: vd, tiles, up };
}
