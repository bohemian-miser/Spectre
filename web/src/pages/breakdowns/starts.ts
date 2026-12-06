/**
 * Where a circuit can sit, where a strand can be started under it, and what
 * is left of a strand when the bottom of every address is forgotten.
 *
 * `hierarchiesOf` walks the circuit on every tiling at once with the Circuit
 * walker's `stepAll` (`walker/possible.ts`), keeping at each step the stacks
 * of ancestors where the strand lands on the circuit's next tile. What is
 * left when it closes is every stack the circuit occurs in, each as tall as
 * the strand reads and no taller. The number grows without end with the
 * height allowed, since a circuit can lie across a boundary of any level.
 *
 * `startsOver` puts `levels` levels under every tile of a placed circuit and
 * follows the strand from every (tile, slots under it, crossing edge), each
 * strand once (as `strandsOver` in `lift.ts` does), and keeps which strand
 * every choice leads to.
 *
 * `forget` goes the other way: it drops the bottom `levels` cells of every
 * address along a strand. What is left is the level-`levels` supertiles the
 * strand runs through, each with the edge it is entered and left by, with a
 * visit to a neighbour and straight back cancelled as the Harmonics page's
 * readings cancel it (`harmonics/readings.ts`). The supertiles have
 * addresses of their own, so the result can be set against a strand tile by
 * tile (`sameRound`), checked against the combination's pairing (`broken`)
 * and read as a ring of turns.
 */
import { locateChildEdge, neighbourOf, typeAt, type Address, type Link, type StrandState } from '../../core';
import { cancelBacktracksAt } from '../harmonics/readings';
import { backwards, leastRotation, mirrored } from '../repeats/word';
import { initialWorlds, makeWalker, stepAll, type World } from '../walker/possible';
import { patternOf } from '../walker/walk';
import { childOf, strandFrom, surrounded, turn, type Strand, type Walker } from './lift';

/** The ancestors of a circuit's first tile, bottom up: one stack the circuit occurs in. */
export type Hierarchy = readonly Link[];

export interface Hierarchies {
  /** Every stack up to `maxLevel` levels in which the strand runs the circuit's tiles in order and closes. */
  readonly stacks: readonly Hierarchy[];
  /** Stacks dropped because the strand left them at `maxLevel`: placements across a higher boundary. */
  readonly cut: number;
}

/** The stacks of ancestors a circuit occurs in, none taller than `maxLevel`. The circuit is given as one placement of it. */
export function hierarchiesOf(walker: Walker, circuit: readonly StrandState[], maxLevel: number): Hierarchies {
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
  }
  return { stacks: worlds.map((w) => w.chain), cut };
}

/**
 * The stacks a circuit occurs in at the lowest height it fits in and one
 * level above, shortest first. `from` is where to start looking for that
 * lowest height.
 */
export function lowStacks(walker: Walker, circuit: readonly StrandState[], from = 1): Hierarchies {
  let low = Math.max(1, from);
  while (low < 14 && !hierarchiesOf(walker, circuit, low).stacks.length) low++;
  const all = hierarchiesOf(walker, circuit, low + 1);
  return { stacks: [...all.stacks].sort((a, b) => a.length - b.length), cut: all.cut };
}

/**
 * The tiles of a circuit that a search fixing its first tile finds it from:
 * the first tile, and every other tile from which the strand reads the same
 * tile types entered by the same edges, either way round. Each placement of
 * the circuit is found once from each of them, so a count of the stacks the
 * first tile can have (`hierarchiesOf`) is this many times the placements.
 */
export function startTiles(walker: Walker, circuit: readonly StrandState[]): number {
  const n = circuit.length;
  const at = (i: number): StrandState => circuit[((i % n) + n) % n];
  const exit = (st: StrandState): number => walker.exits[st.address.leaf][st.entry];
  let k = 0;
  for (let s = 0; s < n; s++) {
    let ahead = true, back = true;
    for (let i = 0; i < n && (ahead || back); i++) {
      const a = at(i), f = at(s + i), b = at(s - i);
      ahead &&= f.address.leaf === a.address.leaf && f.entry === a.entry;
      back &&= b.address.leaf === a.address.leaf && exit(b) === a.entry;
    }
    k += Number(ahead) + Number(back);
  }
  return k;
}

/** A placed circuit set off the boundary of its root (`surrounded`), by as many rounds as leave room for `levels` more under it in `startsOver`. */
export function rooted(states: readonly StrandState[], levels: number): StrandState[] {
  for (const rounds of [2, 1]) {
    const out = surrounded(states, rounds);
    if (out[0].address.path.length + levels <= 17) return out;
  }
  return [...states];
}

/** The circuit as it lies in one stack: its tiles in order from the first, each with its address under the stack's top. */
export function placedIn(walker: Walker, first: StrandState, stack: Hierarchy, cap: number): Strand {
  return strandFrom(walker, { address: { leaf: first.address.leaf, path: stack }, entry: first.entry }, cap)!;
}

/** A tile's slots from the root down to `drop` levels above it, as one number: the same for two tiles of one root exactly when they share that ancestor. */
export function codeAbove(a: Address, drop: number): number {
  let code = 0;
  for (let i = a.path.length - 1; i >= drop; i--) code = code * 8 + a.path[i].slot;
  return code;
}

export interface StartStrand {
  /** The first choice drawn that led to the strand. */
  readonly start: StrandState;
  readonly end: Strand['end'];
  /** Tiles from `start` to where the strand ended. */
  readonly length: number;
  /** The word of a circuit; empty for a strand that did not close. */
  readonly word: string;
  /** How many of the choices drawn lead to it, and how many of those per slot path under the tile (the slot nearest the tile counted in eights). */
  readonly drawn: number;
  readonly bySlots: readonly number[];
  /** Every choice that lies on the part of it walked. */
  readonly starts: number;
  /** How many of the circuit's tiles it has a tile under. */
  readonly tiles: number;
  /** How many of its own tiles are under tiles of the circuit. */
  readonly inside: number;
}

export interface Starts {
  readonly strands: readonly StartStrand[];
  /** The circuit's tiles: fewer than its length when it passes through a tile twice. */
  readonly tiles: number;
  /** The choices there are: (tile of the circuit, slots under it, edge a strand crosses). */
  readonly choices: number;
  /** The choices drawn, in an order shuffled from `seed`: all of them when `complete`. */
  readonly drawn: number;
  readonly bySlots: readonly number[];
  readonly complete: boolean;
}

export interface StartOptions {
  /** Levels put under the circuit's tiles. */
  readonly levels: number;
  /** Strands are followed this far. */
  readonly cap: number;
  /** No new strand is started once this many tiles have been walked; the choices drawn until then are a uniform sample. */
  readonly budget: number;
  readonly seed?: number;
}

/**
 * Every strand that can be started under a placed circuit: `levels` levels
 * are put under each of its tiles, and the strand through each crossing of
 * each tile down there is followed until it closes, leaves the root or
 * passes `cap` tiles (both ways from the choice, when it does not close).
 * The choices are taken in a shuffled order, so that when the budget stops
 * the walk the ones taken are a sample.
 */
export function startsOver(walker: Walker, circuit: readonly StrandState[], options: StartOptions): Starts {
  const { levels, cap } = options;
  if (circuit[0].address.path.length + levels > 17) throw new Error('a stack of more than 17 levels does not fit one number');
  const tiles: Address[] = [];
  const tileOf = new Map<number, number>();
  for (const st of circuit) {
    const code = codeAbove(st.address, 0);
    if (!tileOf.has(code)) { tileOf.set(code, tiles.length); tiles.push(st.address); }
  }
  const under = 8 ** levels;
  // per (tile, slots, edge): the strand it lies on, -1 before it is met, -2 where there is no choice
  const owner = new Int32Array(tiles.length * under * 6).fill(-2);
  const below = (a: Address, k: number, code: number, tile: number): void => {
    if (k === 0) {
      for (let e = 0; e < 6; e++) if (walker.exits[a.leaf][e] >= 0) owner[(tile * under + code) * 6 + e] = -1;
      return;
    }
    for (let slot = 0; slot < 8; slot++) { const c = childOf(a, slot); if (c) below(c, k - 1, code * 8 + slot, tile); }
  };
  tiles.forEach((a, i) => below(a, levels, 0, i));
  const order: number[] = [];
  owner.forEach((v, i) => { if (v === -1) order.push(i); });
  let seed = (options.seed ?? 1) >>> 0;
  const rand = (n: number): number => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor((seed / 4294967296) * n); };
  for (let i = order.length - 1; i > 0; i--) { const j = rand(i + 1); [order[i], order[j]] = [order[j], order[i]]; }

  const addressOf = (choice: number): Address => {
    let a = tiles[Math.floor(choice / 6 / under)];
    const code = Math.floor(choice / 6) % under;
    for (let k = levels - 1; k >= 0; k--) a = childOf(a, Math.floor(code / 8 ** k) % 8)!;
    return a;
  };
  interface Mut { start: StrandState; end: Strand['end']; length: number; word: string; drawn: number; bySlots: number[]; starts: number; on: Set<number>; inside: number }
  const strands: Mut[] = [];
  const bySlots = new Array<number>(under).fill(0);
  let walked = 0, drawn = 0, complete = true;
  for (const choice of order) {
    if (owner[choice] === -1) {
      if (walked > options.budget) { complete = false; break; }
      const start = { address: addressOf(choice), entry: choice % 6 };
      const strand = strandFrom(walker, start, cap)!;
      const s: Mut = { start, end: strand.end, length: strand.states.length, word: strand.end === 'circuit' ? strand.word : '', drawn: 0, bySlots: new Array<number>(under).fill(0), starts: 0, on: new Set(), inside: 0 };
      const mark = (walk: Strand): void => {
        walked += walk.states.length;
        for (const st of walk.states) {
          const tile = tileOf.get(codeAbove(st.address, levels));
          if (tile === undefined) continue;
          s.on.add(tile);
          s.inside++;
          let code = 0;
          for (let k = levels - 1; k >= 0; k--) code = code * 8 + st.address.path[k].slot;
          const at = (tile * under + code) * 6;
          for (const e of [st.entry, walker.exits[st.address.leaf][st.entry]]) {
            if (owner[at + e] === -1) { owner[at + e] = strands.length; s.starts++; }
          }
        }
      };
      mark(strand);
      if (strand.end !== 'circuit') mark(strandFrom(walker, { address: start.address, entry: walker.exits[start.address.leaf][start.entry] }, cap)!);
      strands.push(s);
    }
    const s = strands[owner[choice]];
    const code = Math.floor(choice / 6) % under;
    s.drawn++; s.bySlots[code]++;
    drawn++; bySlots[code]++;
  }
  return {
    strands: strands.map(({ on, ...s }) => ({ ...s, tiles: on.size })),
    tiles: tiles.length, choices: order.length, drawn, bySlots, complete,
  };
}

/** One supertile a strand runs through: its address, the edges of it the strand comes in and goes out by, and the strand's tiles inside. */
export interface Visit {
  readonly address: Address;
  readonly entry: number;
  readonly exit: number;
  readonly tiles: number;
}

/** The edge of the supertile `levels` above a tile that an edge of the tile lies on; -1 when it is inside the supertile. */
export function edgeAbove(a: Address, edge: number, levels: number): number {
  let e = edge;
  for (let k = 0; k < levels; k++) {
    const loc = locateChildEdge(a.path[k].parent, a.path[k].slot, e);
    if (loc.kind === 'inside') return -1;
    e = loc.j;
  }
  return e;
}

export interface Forgotten {
  /** Visits to a supertile before any is cancelled. */
  readonly raw: number;
  /** The visits left, in order round the strand. A circuit inside one supertile leaves none. */
  readonly visits: readonly Visit[];
}

/**
 * A closed strand with the bottom `levels` cells of every address dropped:
 * the supertiles it runs through, a visit to a neighbour and straight back
 * cancelled (`cancelBacktracksAt`). A visit that is left runs from the edge
 * the strand first came in by to the edge it last went out by.
 */
export function forget(walker: Walker, circuit: readonly StrandState[], levels: number): Forgotten {
  const n = circuit.length;
  const enters = (i: number): number => edgeAbove(circuit[i].address, circuit[i].entry, levels);
  let first = 0;
  while (first < n && enters(first) < 0) first++;
  if (first === n) return { raw: 0, visits: [] };
  const raw: Visit[] = [];
  const ids: number[] = [];
  let run = 0, entry = -1, at = circuit[first].address;
  for (let q = 0; q < n; q++) {
    const st = circuit[(first + q) % n];
    if (run === 0) { entry = enters((first + q) % n); at = st.address; }
    run++;
    const exit = edgeAbove(st.address, walker.exits[st.address.leaf][st.entry], levels);
    if (exit < 0) continue;
    raw.push({ address: { leaf: typeAt(at, levels), path: at.path.slice(levels) }, entry, exit, tiles: run });
    ids.push(codeAbove(at, levels));
    run = 0;
  }
  const { keep, tiles } = cancelBacktracksAt(ids, raw.map((v) => v.tiles));
  const visits = Array.from(keep, (i, q): Visit => {
    const last = raw[(keep[(q + 1) % keep.length] - 1 + raw.length) % raw.length];
    return { address: raw[i].address, entry: raw[i].entry, exit: last.exit, tiles: tiles[q] };
  });
  return { raw: raw.length, visits };
}

/** How many visits leave their supertile by another edge than the combination's pairing sends a strand that came in as they did: none, for the tiles of a strand. */
export const broken = (walker: Walker, visits: readonly Visit[]): number => visits.filter((v) => walker.exits[v.address.leaf][v.entry] !== v.exit).length;

/** The turn at each visit, as a word (`turn` in `lift.ts`). */
export const turnsOf = (visits: readonly Visit[]): string => visits.map((v) => turn(v.entry, v.exit)).join('');

const TURN: Record<string, number> = { L: 2, l: 1, S: 0, r: -1, R: -2 };
const least = (w: string): string => { const at = leastRotation(w); return w.slice(at) + w.slice(0, at); };

/**
 * A ring's spelling that tells it from its mirror image: the word read the
 * way round that turns left overall, from its least rotation. `ringForm` is
 * the same for a ring and its mirror image; this is not, unless the ring has
 * a mirror axis.
 */
export function handedForm(word: string): string {
  let total = 0;
  for (const c of word) total += TURN[c] ?? 0;
  return least(total < 0 ? backwards(word) : word);
}

/** `handedForm` of the mirror image. */
export const mirrorForm = (word: string): string => handedForm(mirrored(word));

/**
 * How many times visits `a` go round visits `b`: the same supertiles by
 * address, in the same order, entered by the same edges, read either way
 * round. 0 when they are not that.
 */
export function sameRound(a: readonly Visit[], b: readonly Visit[]): number {
  const n = b.length;
  if (!n || !a.length || a.length % n || a[0].address.path.length !== b[0].address.path.length) return 0;
  const key = (v: Visit, back: boolean): string => `${codeAbove(v.address, 0)} ${back ? v.exit : v.entry}`;
  for (const back of [false, true]) {
    const keys = b.map((v) => key(v, back));
    if (back) keys.reverse();
    const first = key(a[0], false);
    for (let from = keys.indexOf(first); from >= 0; from = keys.indexOf(first, from + 1)) {
      if (a.every((v, i) => key(v, false) === keys[(from + i) % n])) return a.length / n;
    }
  }
  return 0;
}

/** A strand's tiles as visits, one each: what `forget` gives with no level dropped. */
export const visitsOf = (walker: Walker, states: readonly StrandState[]): Visit[] =>
  states.map((st) => ({ address: st.address, entry: st.entry, exit: walker.exits[st.address.leaf][st.entry], tiles: 1 }));

/** The supertiles `levels` above a strand's tiles, each once, by `codeAbove`. */
export function supertilesOf(states: readonly StrandState[], levels: number): Map<number, Address> {
  const out = new Map<number, Address>();
  for (const { address: a } of states) {
    const code = codeAbove(a, levels);
    if (!out.has(code)) out.set(code, levels ? { leaf: typeAt(a, levels), path: a.path.slice(levels) } : a);
  }
  return out;
}

export interface Reach {
  /** Per distance 0, 1, ... `max`, then further: how many tiles of the first set have their nearest tile of the second set that far off. */
  readonly there: readonly number[];
  /** The same for the tiles of the second set, from the first. */
  readonly back: readonly number[];
}

/**
 * How far two sets of tiles of one tiling lie from each other, in steps
 * across an edge. `a` is the smaller set: the tiles round it are found from
 * it, out to `max` steps.
 */
export function reach(a: ReadonlyMap<number, Address>, b: ReadonlyMap<number, Address>, max = 2): Reach {
  const near = new Map<number, number>();
  let rim: Address[] = [];
  for (const [code, address] of a) { near.set(code, 0); rim.push(address); }
  const round = (from: readonly Address[], seen: Map<number, number>, d: number): Address[] => {
    const next: Address[] = [];
    for (const address of from) {
      for (let e = 0; e < 6; e++) {
        const nb = neighbourOf(address, e);
        if (!nb.ok) continue;
        const code = codeAbove(nb.address, 0);
        if (!seen.has(code)) { seen.set(code, d); next.push(nb.address); }
      }
    }
    return next;
  };
  for (let d = 1; d <= max; d++) rim = round(rim, near, d);
  const back = new Array<number>(max + 2).fill(0);
  for (const code of b.keys()) back[near.get(code) ?? max + 1]++;
  const there = new Array<number>(max + 2).fill(0);
  for (const [code, address] of a) {
    let d = b.has(code) ? 0 : max + 1;
    const seen = new Map([[code, 0]]);
    let from = [address];
    for (let r = 1; r <= max && d > max; r++) {
      from = round(from, seen, r);
      if (from.some((x) => b.has(codeAbove(x, 0)))) d = r;
    }
    there[d]++;
  }
  return { there, back };
}

/** The most steps from a tile of either set to the nearest of the other; one more than the `max` they were counted to when some tile is further. */
export const apart = (r: Reach): number => Math.max(r.there.findLastIndex((n) => n > 0), r.back.findLastIndex((n) => n > 0));
