/**
 * How many ways each tile of a circuit is built, over the hierarchies of one
 * height the circuit can sit in.
 *
 * A hierarchy (`breakdowns/starts.ts`) gives every tile of the circuit an
 * address: its parent and slot, the parent's parent and slot, and so on to
 * the top. For each tile and each depth `d`, `ancestriesOf` counts the
 * distinct bottom `d` levels of that address over the hierarchies, and keeps
 * the commonest of them with how many hierarchies give each.
 *
 * At the full height the count is the number of hierarchies for every tile:
 * from one tile's whole address the strand can be walked to every other
 * tile, so no two hierarchies give a tile the same whole address.
 *
 * `findStacks` (`hierarchies/outcomes.ts`) gives each stack as tall as the
 * circuit reads; a stack of height `H` is one of those with levels added on
 * top (`atHeight`), and the added levels are the same for every tile, since
 * the circuit lies inside the shorter stack's top supertile.
 */
import { HEX_TYPES, type HexType, type StrandState } from '../../core';
import type { Walker } from '../breakdowns/lift';
import { codeAbove, placedIn, type Hierarchy } from '../breakdowns/starts';
import { stackText } from '../hierarchies/stacks';

/** One level of an address as one number: the parent's place in `HEX_TYPES` times 8, plus the slot. */
export type Cell = number;
export const cellOf = (parent: HexType, slot: number): Cell => HEX_TYPES.indexOf(parent) * 8 + slot;
/** `Phi·5`. */
export const cellName = (c: Cell): string => `${HEX_TYPES[c >> 3]}·${c & 7}`;

/** The circuit placed in every stack `findStacks` gave. */
export interface Placements {
  /** Per step of the circuit, its tile: steps through one tile twice share it. */
  readonly tileOf: readonly number[];
  readonly tiles: number;
  /** Per stack: its text, and per tile its cells bottom up, `tiles * height` of them. */
  readonly stacks: readonly { readonly text: string; readonly height: number; readonly cells: Uint8Array }[];
}

export function placeAll(walker: Walker, circuit: readonly StrandState[], stacks: readonly Hierarchy[], onStep?: (step: number, of: number) => void): Placements {
  const first = circuit[0];
  let tileOf: number[] = [], tiles = 0;
  const out = stacks.map((stack, k) => {
    onStep?.(k + 1, stacks.length);
    const states = placedIn(walker, { address: { leaf: first.address.leaf, path: [] }, entry: first.entry }, stack, circuit.length + 1).states;
    if (k === 0) {
      const seen = new Map<number, number>();
      tileOf = states.slice(0, circuit.length).map((st) => { const c = codeAbove(st.address, 0); if (!seen.has(c)) seen.set(c, seen.size); return seen.get(c)!; });
      tiles = seen.size;
    }
    const h = stack.length;
    const cells = new Uint8Array(tiles * h);
    states.slice(0, circuit.length).forEach((st, i) => {
      const at = tileOf[i] * h;
      st.address.path.forEach((l, j) => { cells[at + j] = cellOf(l.parent, l.slot); });
    });
    return { text: stackText(stack), height: h, cells };
  });
  return { tileOf, tiles, stacks: out };
}

/** Every hierarchy `height` high: which placement it extends, and its cells above that placement's top. */
export interface Tall {
  readonly height: number;
  readonly count: number;
  /** Per hierarchy, the placement it extends. */
  readonly of: Int32Array;
  /** Per hierarchy, `height` cells: the first tile's whole address (the cells below the placement's top are not used). */
  readonly cells: Uint8Array;
}

/** `texts` are the hierarchies `height` high (`atHeight`), each one of `placements`' stacks with levels added on top. */
export function tallOf(placements: Placements, texts: readonly string[], height: number): Tall {
  const index = new Map(placements.stacks.map((s, i) => [s.text, i]));
  const of = new Int32Array(texts.length);
  const cells = new Uint8Array(texts.length * height);
  texts.forEach((t, h) => {
    let s = -1;
    for (let len = 2; len <= t.length && s < 0; len += 2) s = index.get(t.slice(0, len)) ?? -1;
    if (s < 0) throw new Error(`hierarchy ${t} extends none of the stacks found`);
    of[h] = s;
    for (let j = 0; j < height; j++) cells[h * height + j] = Number(t[2 * j]) * 8 + Number(t[2 * j + 1]);
  });
  return { height, count: texts.length, of, cells };
}

/** The cells of tile `tile`'s address `level` levels up (0 = its parent) in hierarchy `h`. */
export function cellAt(p: Placements, tall: Tall, h: number, tile: number, level: number): Cell {
  const s = p.stacks[tall.of[h]];
  return level < s.height ? s.cells[tile * s.height + level] : tall.cells[h * tall.height + level];
}

/** One short address and the hierarchies that give it. */
export interface Short { readonly cells: readonly Cell[]; readonly hierarchies: number }

/** One tile at one depth. */
export interface Depth {
  /** Distinct addresses `d` levels deep. */
  readonly count: number;
  /** The commonest, most first. */
  readonly top: readonly Short[];
  /** The hierarchies that give one of the rest. */
  readonly rest: number;
}

/** Per tile, per depth 1 to the height: what `ancestriesOf` found. */
export type Ancestries = readonly (readonly Depth[])[];

/**
 * The distinct short addresses of `tile` at every depth, over the
 * hierarchies `which` (all of them when null). Each depth's addresses are
 * numbered as they are met: an address `d` deep is the number of the one
 * `d - 1` deep below it and one more cell, so the numbers stay below the
 * number of hierarchies whatever the height.
 */
export function tileAncestries(p: Placements, tall: Tall, tile: number, which: Int32Array | null, keep = 8): Depth[] {
  const n = which ? which.length : tall.count;
  const id = new Int32Array(n);
  const out: Depth[] = [];
  // per depth: each address's number below it and its last cell, to spell the commonest
  const parents: Int32Array[] = [], lasts: Uint8Array[] = [];
  for (let d = 1; d <= tall.height; d++) {
    const ids = new Map<number, number>();
    const weight: number[] = [], parent: number[] = [], last: number[] = [];
    for (let k = 0; k < n; k++) {
      const h = which ? which[k] : k;
      const c = cellAt(p, tall, h, tile, d - 1);
      const key = id[k] * 72 + c;
      let x = ids.get(key);
      if (x === undefined) { x = weight.length; ids.set(key, x); weight.push(0); parent.push(id[k]); last.push(c); }
      weight[x]++;
      id[k] = x;
    }
    parents.push(Int32Array.from(parent));
    lasts.push(Uint8Array.from(last));
    const order = weight.map((_, i) => i).sort((a, b) => weight[b] - weight[a] || a - b).slice(0, keep);
    const top = order.map((x): Short => {
      const cells: Cell[] = [];
      for (let k = d - 1, y = x; k >= 0; k--) { cells.unshift(lasts[k][y]); y = parents[k][y]; }
      return { cells, hierarchies: weight[x] };
    });
    out.push({ count: weight.length, top, rest: n - top.reduce((a, s) => a + s.hierarchies, 0) });
  }
  return out;
}

/**
 * How many of a circuit's steps it can be started from and read the same:
 * the cyclic shifts that keep every step's tile type and entry edge. A
 * k-fold circuit is found k times over in one place, once with its first
 * tile on each of k tiles, so its hierarchies are k times its placements.
 */
export function startsAlike(circuit: readonly StrandState[]): number {
  const n = circuit.length;
  const key = (i: number): string => `${circuit[i % n].address.leaf} ${circuit[i % n].entry}`;
  let k = 0;
  for (let s = 0; s < n; s++) if (circuit.every((_, i) => key(i) === key(i + s))) k++;
  return k;
}

/** How many steps the circuit read backwards from is the circuit read forwards: each would find a placement once more, walked the other way. */
export function backwardsAlike(walker: Walker, circuit: readonly StrandState[]): number {
  const n = circuit.length;
  const key = (i: number): string => `${circuit[i % n].address.leaf} ${circuit[i % n].entry}`;
  const back = (i: number): string => { const st = circuit[(((-i) % n) + n) % n]; return `${st.address.leaf} ${walker.exits[st.address.leaf][st.entry]}`; };
  let k = 0;
  for (let s = 0; s < n; s++) if (circuit.every((_, i) => key(i) === back(i + s))) k++;
  return k;
}

/** The median of some numbers. */
export function median(xs: readonly number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Min, median and max of the tiles' counts at depth `d` (1-based). */
export function summaryAt(a: Ancestries, d: number): { min: number; median: number; max: number } {
  const xs = a.map((t) => t[d - 1].count);
  return { min: Math.min(...xs), median: median(xs), max: Math.max(...xs) };
}
