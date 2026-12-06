/**
 * The hierarchies of one circuit as a list: their order, the choices a level
 * has given the levels below it, and the page's address.
 *
 * A hierarchy is the ancestors of the circuit's first tile, bottom up
 * (`breakdowns/starts.ts`). As text it is two digits per level, the parent's
 * place in `HEX_TYPES` and the slot: `8381` is slot 3 of a Psi, itself slot 1
 * of a Psi. The page lists the hierarchies of one height, so every text in
 * a list has the same length (`atHeight`), sorted, which puts the
 * hierarchies that share their lowest levels together.
 */
import { HEX_TYPES, childType, type HexType, type Link } from '../../core';

export type Stack = readonly Link[];

export const stackText = (s: Stack): string => s.map((l) => `${HEX_TYPES.indexOf(l.parent)}${l.slot}`).join('');

/** The stack a text names; null when it is not one. */
export function stackOf(text: string): Stack | null {
  if (!/^([0-8][0-7])*$/.test(text)) return null;
  const out: Link[] = [];
  for (let i = 0; i < text.length; i += 2) out.push({ parent: HEX_TYPES[Number(text[i])], slot: Number(text[i + 1]) });
  return out;
}

/** The stacks as texts, in the page's order, each once. */
export const ordered = (stacks: readonly Stack[]): string[] => [...new Set(stacks.map(stackText))].sort();

let homes: Map<HexType, string[]> | null = null;
/** Per tile type, the cells (parent and slot) a supertile of that type can sit in. */
function homesOf(type: HexType): readonly string[] {
  if (!homes) {
    homes = new Map(HEX_TYPES.map((t) => [t, []]));
    HEX_TYPES.forEach((parent, p) => { for (let slot = 0; slot < 8; slot++) { const c = childType(parent, slot); if (c) homes!.get(c as HexType)!.push(`${p}${slot}`); } });
  }
  return homes.get(type)!;
}

/**
 * Every stack exactly `height` levels high that one of `texts` sits in. A
 * circuit that fits in a stack lies inside its top supertile, so it fits the
 * same way in whatever that supertile is put in: a shorter stack stands for
 * all the ways of going on above it. Texts taller than `height` are left out.
 */
export function atHeight(texts: readonly string[], height: number): string[] {
  const out = new Set<string>();
  const grow = (text: string): void => {
    if (text.length === 2 * height) { out.add(text); return; }
    for (const cell of homesOf(HEX_TYPES[Number(text[text.length - 2])])) grow(text + cell);
  };
  for (const t of texts) if (t.length >= 2 && t.length <= 2 * height) grow(t);
  return [...out].sort();
}

/** The place of the first text at or after `prefix` in a sorted list. */
function lowerBound(texts: readonly string[], prefix: string): number {
  let lo = 0, hi = texts.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (texts[mid] < prefix) lo = mid + 1; else hi = mid; }
  return lo;
}

/** The places `[from, to)` of the texts that start with `prefix`, in a sorted list. */
export function span(texts: readonly string[], prefix: string): [from: number, to: number] {
  return [lowerBound(texts, prefix), lowerBound(texts, `${prefix}￿`)];
}

/** One choice at a level: the ancestor there, and the stacks that have it. */
export interface Option { readonly cell: string; readonly parent: HexType; readonly slot: number; readonly count: number }

/**
 * The ancestors level `level` (1 = the parent) can have, given the levels
 * below it in stack `text`, in the list's order. `texts` is sorted.
 */
export function optionsAt(texts: readonly string[], text: string, level: number): Option[] {
  const below = text.slice(0, 2 * (level - 1));
  const [from, to] = span(texts, below);
  const out: Option[] = [];
  for (let at = from; at < to;) {
    const cell = texts[at].slice(below.length, below.length + 2);
    const [, next] = span(texts, below + cell);
    out.push({ cell, parent: HEX_TYPES[Number(cell[0])], slot: Number(cell[1]), count: next - at });
    at = next;
  }
  return out;
}

/**
 * The stack to show when level `level` of stack `text` is changed to `cell`:
 * the levels below kept, and each level above kept where a stack still has
 * it, otherwise the first ancestor the list has there. `texts` is sorted;
 * `text` comes back when no stack has `cell` at that level.
 */
export function withCell(texts: readonly string[], text: string, level: number, cell: string): string {
  let head = text.slice(0, 2 * (level - 1)) + cell;
  if (span(texts, head)[0] === span(texts, head)[1]) return text;
  while (head.length < text.length) {
    const same = head + text.slice(head.length, head.length + 2);
    const [from, to] = span(texts, same);
    head = from < to ? same : texts[span(texts, head)[0]].slice(0, head.length + 2);
  }
  return head;
}

/**
 * The place of the hierarchy to show for one with type `want.get(k)` at each
 * level `k` asked (1 = the parent): of the texts that have them, the one
 * that shares most levels from the bottom with the text at `at`, the nearest
 * after it in the list on a tie. Only places in `prefer` are taken when one
 * of them has the types. -1 when none has.
 */
export function through(texts: readonly string[], at: number, want: ReadonlyMap<number, HexType>, prefer?: ReadonlySet<number>): number {
  const text = texts[at] ?? '';
  const asked = [...want].filter(([k]) => k > 0).map(([k, t]) => [2 * (k - 1), String(HEX_TYPES.indexOf(t))] as const);
  let best = -1, bestShared = -1, bestGap = Infinity, preferred = false;
  texts.forEach((t, i) => {
    if (!asked.every(([p, d]) => t[p] === d)) return;
    const mine = !!prefer?.has(i);
    if (preferred && !mine) return;
    let shared = 0;
    while (shared < t.length && t.slice(shared, shared + 2) === text.slice(shared, shared + 2)) shared += 2;
    const gap = (i - at + texts.length) % texts.length;
    if ((mine && !preferred) || shared > bestShared || (shared === bestShared && gap < bestGap)) { best = i; bestShared = shared; bestGap = gap; preferred = mine; }
  });
  return best;
}

/**
 * Every index below `n` once, spread: any first part of the order is close to
 * evenly spaced over the list, so results worked out in this order are a
 * sample of it wherever they stop.
 */
export function spread(n: number): number[] {
  const out: number[] = [];
  const seen = new Uint8Array(n);
  for (let step = 1; step < 2 * n; step *= 2) {
    for (let i = 0; i < step; i++) {
      const at = Math.floor(((2 * i + 1) * n) / (2 * step));
      if (at < n && !seen[at]) { seen[at] = 1; out.push(at); }
    }
  }
  for (let at = 0; at < n; at++) if (!seen[at]) out.push(at);
  return out;
}

/** The index `by` places on from `at` in `list` (a sorted list of indices), wrapping; from the nearest place when `at` is not in it. */
export function stepIn(list: readonly number[], at: number, by: number): number {
  if (!list.length) return at;
  let i = list.findIndex((x) => x >= at);
  if (i < 0) i = by > 0 ? list.length - 1 : list.length;
  else if (list[i] !== at && by > 0) i--;
  return list[(((i + by) % list.length) + list.length) % list.length];
}

export type Chooser = 'levels' | 'nested';
export const CHOOSERS: readonly Chooser[] = ['nested', 'levels'];

/** What the page's address holds. */
export interface PageState {
  readonly rule: string;
  readonly combo: string;
  readonly level: number;
  /** The circuit's tiles. */
  readonly tiles: number;
  /** The height of the hierarchies listed; null for the lowest the circuit fits in. */
  readonly height: number | null;
  /** The hierarchy shown, as `stackText`; empty for the first. */
  readonly stack: string;
  /** The layers forgotten. */
  readonly layers: 1 | 2;
  readonly chooser: Chooser;
  /** The key of the outcome picked; null for none. */
  readonly pick: string | null;
  /** Whether circuits and tile types are drawn in their colours, and whether the ancestor stacks show every hierarchy. */
  readonly colour: boolean;
  readonly all: boolean;
}

/** The most levels above the lowest that the page lists. */
export const MOST_ABOVE = 2;

export const DEFAULT_STATE: PageState = { rule: '023468', combo: '140000001', level: 5, tiles: 57, height: null, stack: '', layers: 1, chooser: 'nested', pick: null, colour: false, all: false };

/** The state a query string names (`?rule=023468&combo=140000001&level=5&tiles=57&height=6&h=8381…&layers=2&by=nested&only=57.1a2b`). */
export function readState(search: string): PageState {
  const q = new URLSearchParams(search);
  const num = (k: string, d: number, lo: number, hi: number): number => { const v = Number(q.get(k)); return q.has(k) && Number.isInteger(v) && v >= lo && v <= hi ? v : d; };
  const rule = q.get('rule') ?? '', combo = q.get('combo') ?? '';
  const named = /^[0-8]+$/.test(rule) && /^[0-9a-z]{9}$/.test(combo);
  const by = q.get('by') as Chooser | null;
  const only = q.get('only') ?? '';
  const h = q.get('h') ?? '';
  const height = num('height', 0, 1, 16);
  return {
    rule: named ? rule : DEFAULT_STATE.rule,
    combo: named ? combo : DEFAULT_STATE.combo,
    level: num('level', DEFAULT_STATE.level, 1, 7),
    tiles: num('tiles', DEFAULT_STATE.tiles, 1, 1e7),
    height: height || null,
    stack: stackOf(h) ? h : '',
    layers: num('layers', 1, 1, 2) as 1 | 2,
    chooser: by && CHOOSERS.includes(by) ? by : DEFAULT_STATE.chooser,
    pick: /^[a-z0-9.]{1,40}$/.test(only) ? only : null,
    colour: q.get('colour') === '1',
    all: q.get('all') === '1',
  };
}

export function writeState(s: PageState): string {
  const q = new URLSearchParams({ rule: s.rule, combo: s.combo, level: String(s.level), tiles: String(s.tiles) });
  if (s.height !== null) q.set('height', String(s.height));
  if (s.stack) q.set('h', s.stack);
  q.set('layers', String(s.layers));
  if (s.chooser !== DEFAULT_STATE.chooser) q.set('by', s.chooser);
  if (s.pick) q.set('only', s.pick);
  if (s.colour) q.set('colour', '1');
  if (s.all) q.set('all', '1');
  return q.toString();
}
