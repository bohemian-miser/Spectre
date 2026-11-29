/**
 * The decisions along one circuit, and a state machine made from them.
 *
 * The strand is walked on every tiling at once (`walker/possible.ts`): the
 * start tile's ancestors are unknown, and each step keeps the ancestor stacks
 * that fit. Most steps land on one tile whatever the stack; those are forced.
 * A decision is a step where the stacks still possible land on different
 * tiles. Following a known circuit, the tile it goes to is taken and the
 * others are left.
 *
 * The machine has a state per kind of decision. Two decisions start in the
 * same state when they offer the same tiles. A state is then split while it
 * breaks the one rule a machine has: from one state, taking one tile leads to
 * one state.
 */
import { HEX_TYPES, addressFromId, childType, buildSystem, flatten, idOf, slotsOfType, walkStrand, type HexType, type MetaNode, type StrandWalk, type TileTypeId } from '../../core';
import { initialWorlds, makeWalker, stepAll, type Seen, type World } from '../walker/possible';
import { matchingByType, type Pattern } from '../walker/walk';

/** A circuit placed in a supertile: the supertile's type and level, and each tile's slot path and edges. */
export interface Circuit {
  readonly root: HexType;
  readonly level: number;
  readonly ids: readonly string[];
  readonly word: readonly Seen[];
}

const circuitOf = (root: HexType, level: number, w: StrandWalk): Circuit => ({
  root,
  level,
  ids: w.states.map((s) => idOf(s.address)),
  word: w.states.map((s, i) => ({ type: s.address.leaf as HexType, entry: s.entry, exit: w.exits[i] })),
});

/** A circuit of `length` tiles closing inside a level-`level` supertile; null if none. */
export function findCircuit(pattern: Pattern, level: number, length: number): Circuit | null {
  const matching: Record<string, number> = Object.fromEntries(matchingByType(pattern));
  for (const root of HEX_TYPES) {
    const seen = new Set<string>();
    for (const inst of flatten(buildSystem('hex', level)[root] as MetaNode)) {
      for (const seam of slotsOfType('hex', inst.type as TileTypeId, pattern.subset)) {
        if (seen.has(`${inst.id} ${seam.edge}`)) continue;
        const w = walkStrand(pattern.subset, matching, { address: addressFromId(root, inst.id), entry: seam.edge }, length + 1);
        for (const s of w.states) seen.add(`${[...s.address.path].reverse().map((l) => l.slot).join('.')} ${s.entry}`);
        if (w.end === 'circuit' && w.states.length === length) return circuitOf(root, level, w);
      }
    }
  }
  return null;
}

/**
 * As `findCircuit`, without listing the supertile's tiles: strands from tiles
 * picked at random (the same ones every run) in a level-`level` supertile of
 * each type in turn, `tries` per type.
 */
export function sampleCircuit(pattern: Pattern, level: number, length: number, tries = 4000, roots: readonly HexType[] = HEX_TYPES): Circuit | null {
  const matching: Record<string, number> = Object.fromEntries(matchingByType(pattern));
  let seed = 12345;
  const rand = (n: number): number => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return Math.floor((seed / 4294967296) * n); };
  for (const root of roots) {
    for (let k = 0; k < tries; k++) {
      const slots: number[] = [];
      let t: HexType = root;
      while (slots.length < level) {
        const s = rand(8);
        const c = childType(t, s);
        if (!c) continue;
        slots.push(s);
        t = c;
      }
      const seams = slotsOfType('hex', t as TileTypeId, pattern.subset);
      if (!seams.length) continue;
      const entry = seams[rand(seams.length)].edge;
      const w = walkStrand(pattern.subset, matching, { address: addressFromId(root, slots.join('.')), entry }, length + 1);
      if (w.end === 'circuit' && w.states.length === length) return circuitOf(root, level, w);
    }
  }
  return null;
}

/** One step where the next tile was not forced. */
export interface Decision {
  /** The tile of the circuit left by this step (0 = the start tile). */
  readonly step: number;
  /** The landings offered, as `Psi 5` or `closes`, sorted. */
  readonly offered: readonly string[];
  readonly taken: string;
  /** Forced tiles walked since the decision before (or since the start). */
  readonly forced: number;
  /** Ancestor stacks still possible before and after the choice. */
  readonly stacks: readonly [number, number];
}

export interface Followed {
  readonly decisions: readonly Decision[];
  /** Forced tiles after the last decision. */
  readonly tail: number;
  /** Whether the walk got to the end of the circuit. */
  readonly closed: boolean;
}

/** The decisions met following `word` from its first tile, with stacks extended up to `maxLevel`. */
export function follow(pattern: Pattern, word: readonly Seen[], maxLevel: number): Followed {
  const wk = makeWalker(pattern, word[0].type, word[0].entry, maxLevel);
  let worlds: readonly World[] = initialWorlds(wk);
  const decisions: Decision[] = [];
  let since = 0;
  for (let n = 0; n < word.length; n++) {
    const { outcomes } = stepAll(wk, worlds);
    const want = n + 1 >= word.length ? 'closes' : `${word[n + 1].type} ${word[n + 1].entry}`;
    const o = outcomes.find((x) => x.key === want);
    if (!o) return { decisions, tail: since, closed: false };
    if (outcomes.length > 1) {
      decisions.push({ step: n, offered: outcomes.map((x) => x.key).sort(), taken: want, forced: since, stacks: [worlds.length, o.worlds.length] });
      since = 0;
    } else since++;
    worlds = o.worlds;
  }
  return { decisions, tail: since, closed: true };
}

export interface Machine {
  /** The state of each decision. */
  readonly state: readonly number[];
  readonly states: number;
  /** State count after each round of splitting; the first is the count by offered tiles alone. */
  readonly rounds: readonly number[];
}

/** The state after the last decision. */
export const END = -1;

/**
 * States by offered tiles, split until taking one tile from one state always
 * leads to one state. When a state's decisions that take the same tile go on
 * to different states, the largest group stays and each other group becomes a
 * new state. `upTo` uses only the first decisions.
 */
export function machineOf(decisions: readonly Decision[], upTo = decisions.length): Machine {
  const n = Math.min(upTo, decisions.length);
  const ids = new Map<string, number>();
  const state: number[] = [];
  for (let i = 0; i < n; i++) {
    const k = decisions[i].offered.join('|');
    if (!ids.has(k)) ids.set(k, ids.size);
    state.push(ids.get(k)!);
  }
  let states = ids.size;
  const rounds = [states];
  for (;;) {
    // per state and tile taken: the decisions, by the state they go on to
    const groups = new Map<string, Map<number, number[]>>();
    for (let i = 0; i < n; i++) {
      const k = `${state[i]} ${decisions[i].taken}`;
      const next = i + 1 < n ? state[i + 1] : END;
      let g = groups.get(k);
      if (!g) groups.set(k, g = new Map());
      const list = g.get(next);
      if (list) list.push(i); else g.set(next, [i]);
    }
    let split = false;
    const touched = new Set<number>();
    for (const g of groups.values()) {
      if (g.size < 2) continue;
      const lists = [...g.values()].sort((a, b) => b.length - a.length || a[0] - b[0]);
      // one split per state per round, so the groups are read against states that have not moved
      if (touched.has(state[lists[0][0]])) continue;
      touched.add(state[lists[0][0]]);
      for (const list of lists.slice(1)) { for (const i of list) state[i] = states; states++; }
      split = true;
    }
    if (!split) break;
    rounds.push(states);
  }
  return { state, states, rounds };
}
