/**
 * The hierarchies a circuit occurs in, and what one of them gives when
 * layers are removed from the bottom. The walking and the forgetting are
 * `breakdowns/starts.ts`; this adds a walk that reports as it goes, and the
 * strands through what is left.
 *
 * Removing `k` layers drops the bottom `k` cells of every address along the
 * circuit (`forget`): what is left is a ring of level-`k` supertiles, each
 * with the edge the circuit comes into it by and the edge it leaves by.
 * Each of those supertiles is a tile of the tiling `k` levels up, and the
 * combination's strands run through it there: `through` follows every one
 * of them until it closes, leaves the top supertile or passes the cap. A
 * strand that leaves the top supertile is not known at that height: what it
 * does depends on what the top supertile sits in.
 *
 * What a hierarchy gives (`resultsOf`) is read off its stack alone: drop the
 * bottom cells, so the type above them is the tile, and follow the strands
 * through that tile.
 */
import { type Address, type HexType, type StrandState } from '../../core';
import { strandFrom, type Walker } from '../breakdowns/lift';
import { broken, codeAbove, forget, turnsOf, type Hierarchy, type Visit } from '../breakdowns/starts';
import { stackOf } from './stacks';
import { leastRotation, ringForm } from '../repeats/word';
import { initialWorlds, makeWalker, stepAll, type World } from '../walker/possible';
import { patternOf } from '../walker/walk';

/** Strands through the supertiles left are followed this far. */
export const CAP = 20000;
/** The walk stops when it carries more stacks than this. */
export const MOST_STACKS = 400000;

export interface WalkProgress { readonly maxLevel: number; readonly step: number; readonly of: number; readonly stacks: number }

/**
 * `hierarchiesOf` as a walk that can be watched: yields after every tile,
 * and returns the stacks no taller than `maxLevel` the circuit occurs in.
 */
export function* walkStacks(walker: Walker, circuit: readonly StrandState[], maxLevel: number): Generator<WalkProgress, { stacks: Hierarchy[]; cut: number }> {
  const first = circuit[0];
  const wk = makeWalker(patternOf(walker.subset, walker.combo), first.address.leaf, first.entry, maxLevel, false);
  let worlds: readonly World[] = initialWorlds(wk);
  let cut = 0;
  for (let i = 0; i < circuit.length; i++) {
    const next = circuit[i + 1];
    const key = next ? `${next.address.leaf} ${next.entry}` : 'closes';
    const { outcomes } = stepAll(wk, worlds);
    cut += outcomes.find((o) => o.key === 'open')?.worlds.length ?? 0;
    worlds = outcomes.find((o) => o.key === key)?.worlds ?? [];
    if (worlds.length > MOST_STACKS) throw new Error(`more than ${MOST_STACKS.toLocaleString('en-US')} hierarchies ${maxLevel} levels high by tile ${i + 1}`);
    if (!worlds.length) break;
    yield { maxLevel, step: i + 1, of: circuit.length, stacks: worlds.length };
  }
  return { stacks: worlds.map((w) => w.chain), cut };
}

export interface Found {
  /** The lowest height the circuit fits in. */
  readonly lowest: number;
  /** The height looked at: `lowest` at least, `lowest + most` at most. */
  readonly height: number;
  /** The stacks the circuit occurs in that are no taller than `height`, each as tall as the circuit reads and no taller. */
  readonly stacks: Hierarchy[];
}

/** The stacks a circuit occurs in up to `height` levels (the lowest it fits in, for null), which is kept within `most` levels of that lowest. */
export function* findStacks(walker: Walker, circuit: readonly StrandState[], height: number | null, most: number): Generator<WalkProgress, Found> {
  let lowest = 1;
  let at = yield* walkStacks(walker, circuit, lowest);
  while (!at.stacks.length) {
    if (lowest >= 14) throw new Error('the circuit fits in no supertile up to level 14');
    at = yield* walkStacks(walker, circuit, ++lowest);
  }
  const to = Math.max(lowest, Math.min(lowest + most, height ?? lowest));
  if (to > lowest) at = yield* walkStacks(walker, circuit, to);
  return { lowest, height: to, stacks: at.stacks };
}

/** A strand through supertiles of the ring. */
export interface Through {
  readonly end: 'circuit' | 'open' | 'cap';
  /** Tiles, for a circuit; tiles walked, otherwise. */
  readonly length: number;
  /** What tells it from the others: the circuit, by length and a hash of `ringForm`; `open` or `cap` otherwise. */
  readonly key: string;
  /** A supertile of the ring it runs through, as a tile `k` levels up, and the edge it comes in by. */
  readonly start: StrandState;
  /** How many of the ring's supertiles it runs through. */
  readonly on: number;
}

export interface Removed {
  readonly layers: number;
  /** Visits to a supertile before any is cancelled, and the ones left. */
  readonly raw: number;
  readonly visits: readonly Visit[];
  /** The ring's turns from its least rotation: the same for two rings of one shape. */
  readonly ring: string;
  /** Visits that leave by another edge than the combination's pairing gives. */
  readonly broken: number;
  /** The supertiles of the ring, each once. */
  readonly supertiles: number;
  /** The strands through them, the one through most of them first. */
  readonly through: readonly Through[];
  /** False when the budget ran out before every strand was followed. */
  readonly complete: boolean;
}

function hash(text: string): string {
  let a = 0x811c9dc5, b = 0x1b873593;
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 0x01000193);
    b = Math.imul(b ^ text.charCodeAt(i), 0x85ebca6b) + (b >>> 13);
  }
  return ((a >>> 0).toString(36) + (b >>> 0).toString(36)).slice(0, 10);
}

/** The key of a circuit with turn word `word`: its length and a hash of the ring, the same read from any tile, either way round, or mirrored. */
export const circuitKey = (word: string): string => `${word.length}.${hash(ringForm(word))}`;

const rotated = (w: string): string => { const at = leastRotation(w); return w.slice(at) + w.slice(0, at); };

/** The key of a ring of visits: its size and turns. */
export const ringKey = (visits: readonly Visit[]): string => (visits.length ? `r${visits.length}.${hash(rotated(turnsOf(visits)))}` : 'r0');

/** A placed circuit with `layers` layers removed. `budget` is the most tiles walked along strands through the ring. */
export function remove(walker: Walker, circuit: readonly StrandState[], layers: number, budget = Infinity): Removed {
  const height = circuit[0].address.path.length;
  if (layers > height) return { layers, raw: 0, visits: [], ring: '', broken: 0, supertiles: 0, through: [], complete: true };
  const f = forget(walker, circuit, layers);
  const tiles = new Map<number, Visit>();
  for (const v of f.visits) { const code = codeAbove(v.address, 0); if (!tiles.has(code)) tiles.set(code, v); }
  const seen = new Set<string>();
  const through: Through[] = [];
  let walked = 0, complete = true;
  for (const [code, v] of tiles) {
    for (let entry = 0; entry < 6; entry++) {
      if (walker.exits[v.address.leaf][entry] < 0 || seen.has(`${code} ${entry}`)) continue;
      if (walked > budget) { complete = false; break; }
      const on = new Set<number>();
      const mark = (states: readonly StrandState[]): void => {
        walked += states.length;
        for (const st of states) {
          const c = codeAbove(st.address, 0);
          if (!tiles.has(c)) continue;
          on.add(c);
          seen.add(`${c} ${st.entry}`).add(`${c} ${walker.exits[st.address.leaf][st.entry]}`);
        }
      };
      const start = { address: v.address, entry };
      const s = strandFrom(walker, start, CAP)!;
      mark(s.states);
      if (s.end !== 'circuit') mark(strandFrom(walker, { address: v.address, entry: walker.exits[v.address.leaf][entry] }, CAP)!.states);
      through.push({ end: s.end, length: s.states.length, key: s.end === 'circuit' ? circuitKey(s.word) : s.end, start, on: on.size });
    }
  }
  through.sort((a, b) => b.on - a.on || b.length - a.length);
  return { layers, raw: f.raw, visits: f.visits, ring: rotated(turnsOf(f.visits)), broken: broken(walker, f.visits), supertiles: tiles.size, through, complete };
}

/** The tiles of one strand through a ring, in order; a strand that does not close is followed both ways from the supertile it was met in, as two runs. */
export function tilesOf(walker: Walker, t: Through): { closed: boolean; states: readonly StrandState[] }[] {
  const s = strandFrom(walker, t.start, CAP)!;
  if (s.end === 'circuit') return [{ closed: true, states: s.states }];
  const back = strandFrom(walker, { address: t.start.address, entry: walker.exits[t.start.address.leaf][t.start.entry] }, CAP)!;
  return [{ closed: false, states: s.states }, { closed: false, states: back.states }];
}

/** One strand a hierarchy gives with `layers` forgotten. */
export interface Result {
  readonly end: Through['end'];
  readonly length: number;
  readonly key: string;
  /** The base tile, and the edge the strand is followed from. */
  readonly start: StrandState;
  /** The highest level of the full stack the strand's tiles spread over: the level whose choice decides it. The top, for a strand that leaves it. */
  readonly reach: number;
}

/** The tile the stack `text` (on a tile of type `leaf`) becomes with its bottom `layers` cells dropped: the level-`layers` type, under the cells left. */
export function baseOf(leaf: HexType, text: string, layers: number): Address | null {
  const stack = stackOf(text);
  if (!stack || layers > stack.length) return null;
  return { leaf: layers ? stack[layers - 1].parent : leaf, path: stack.slice(layers) };
}

/**
 * What a hierarchy gives with `layers` forgotten: the stack shifted down, the
 * level-`layers` type as the tile, and every strand through that tile, one
 * per chord the combination draws in it, each followed until it closes,
 * leaves the top supertile or passes the cap. Two chords on one circuit give
 * it once.
 */
export function resultsOf(walker: Walker, base: Address, layers: number): Result[] {
  const top = base.path.length;
  const out: Result[] = [];
  const exits = walker.exits[base.leaf];
  for (let e = 0; e < 6; e++) {
    if (exits[e] < e) continue; // each chord once, from its lower edge (and none where the edge carries no strand)
    const start = { address: base, entry: e };
    const s = strandFrom(walker, start, CAP)!;
    const key = s.end === 'circuit' ? circuitKey(s.word) : s.end;
    if (out.some((r) => r.key === key && key !== 'open' && key !== 'cap')) continue;
    let reach = top;
    if (s.end === 'circuit') {
      reach = 0;
      for (let k = top; k >= 1; k--) {
        if (new Set(s.states.map((x) => x.address.path.slice(k - 1).map((l) => l.slot).join('.'))).size > 1) { reach = k; break; }
      }
    }
    out.push({ end: s.end, length: s.states.length, key, start, reach: reach + layers });
  }
  return out;
}
