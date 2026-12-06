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

export const RULE = [0, 2, 3, 4, 6, 8];
/** Circuits offered, by the level they close at. */
export const TOP = 6;

export interface Pick { readonly level: number; readonly length: number; readonly passes: [number, number, number][] }

export interface Setup { readonly states: readonly State[]; readonly u: Unfolder; readonly circuits: readonly Pick[] }

export function setup(combo: string, rule: readonly number[] = RULE, top = TOP): Setup {
  const states = run([...rule], [...combo].map(Number), top).states;
  const u = new Unfolder(states);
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
  return { states, u, circuits };
}

export interface TilePass { readonly t: HexType; readonly x: readonly number[]; readonly a: number; readonly b: number; readonly line: number }

/** The circuit's tiles in order, each with the level-n line it lies in. */
export function tilesOf(s: Setup, pick: Pick, n: number, counter: LineCounter): TilePass[] {
  const out: TilePass[] = [];
  const world = { root: 'Delta' as HexType, level: pick.level, startId: '' };
  const down = (level: number, type: HexType, enter: number, path: number[], line: number): void => {
    if (level === 0) {
      const o = offsets(s.states[0][type]);
      const exit = s.states[0][type].mate[enter];
      out.push({ t: type, x: xformInRoot(world, path.join('.')), a: edgeOfPos(o, enter).j, b: edgeOfPos(o, exit).j, line });
      return;
    }
    for (const [slot, e] of s.u.childPasses(level, type, enter)) down(level - 1, childType(type, slot)!, e, [...path, slot], line);
  };
  for (const v of s.u.rawAt(pick.level, 'Delta', pick.passes, n)) {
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

export function analyse(s: Setup, pick: Pick, n: number): Result {
  const counter = new LineCounter(s.u, n);
  const v = counter.circuit(pick.level, 'Delta', pick.passes);
  const vd = verdict(s.states, n, v, s.u);
  const tiles = pick.length <= 30000 ? tilesOf(s, pick, n, counter) : [];
  // walk two levels up on the circuit's own pieces from the first crossing's stand-in
  const raw: RawVisit[] = s.u.rawAt(pick.level, 'Delta', pick.passes, n);
  let up: Result['up'] = null;
  const first = raw.find((r) => {
    const e = edgeOfPos(offsets(s.states[n][r.type]), r.enter);
    return vd.lifts.match.get(r.type, e.j, e.i) !== undefined;
  });
  if (first && n + 2 < s.states.length) {
    const e = edgeOfPos(offsets(s.states[n][first.type]), first.enter);
    const w = walkPieces(s.states, n + 2, new PieceGraph('Delta'), first.path.join('.'), e.j, vd.lifts.match.get(first.type, e.j, e.i)!, 2e6);
    const counts = new Array<number>(v.length).fill(0);
    let length = 0;
    if (w.closed) {
      for (const x of twoDown(s.u, n, w.visits)) counts[counter.index.get(lineKey(x.type, x.enter, x.exit))!]++;
      length = w.visits.reduce((a, x) => a + s.states[n + 2][x.type].chords[x.enter], 0);
    }
    up = { counts, length, closed: w.closed };
  }
  return { verdict: vd, tiles, up };
}
