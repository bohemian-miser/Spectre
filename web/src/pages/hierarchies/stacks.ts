/**
 * The hierarchies of one circuit as a list: their order, the choices a level
 * still has given the levels below it, and the page's address.
 *
 * A hierarchy is the ancestors of the circuit's first tile, bottom up
 * (`breakdowns/starts.ts`). As text it is two digits per level, the parent's
 * place in `HEX_TYPES` and the slot: `8381` is slot 3 of a Psi, itself slot 1
 * of a Psi. The list is sorted by that text read level by level, so the
 * hierarchies that share their lowest levels lie together and a hierarchy
 * that stops comes before the ones that go on above it.
 */
import { HEX_TYPES, type HexType, type Link } from '../../core';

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

/** How many stacks there are of each height. */
export function heightsOf(texts: readonly string[]): Map<number, number> {
  const out = new Map<number, number>();
  for (const t of texts) out.set(t.length / 2, (out.get(t.length / 2) ?? 0) + 1);
  return new Map([...out].sort((a, b) => a[0] - b[0]));
}

/** One choice at a level: the ancestor there (`''` for a stack that stops below the level), and the stacks that have it. */
export interface Option { readonly cell: string; readonly parent: HexType | null; readonly slot: number; readonly count: number }

/**
 * The ancestors level `level` (1 = the parent) can have, given the levels
 * below it in stack `text`, in the list's order.
 */
export function optionsAt(texts: readonly string[], text: string, level: number): Option[] {
  const below = text.slice(0, 2 * (level - 1));
  const counts = new Map<string, number>();
  for (const t of texts) {
    if (!t.startsWith(below)) continue;
    const cell = t.slice(below.length, below.length + 2);
    counts.set(cell, (counts.get(cell) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([cell, count]) => ({ cell, parent: cell ? HEX_TYPES[Number(cell[0])] : null, slot: cell ? Number(cell[1]) : -1, count }));
}

/**
 * The stack to show when level `level` of stack `text` is changed to `cell`:
 * the levels below kept, and above it the same ancestors as before where a
 * stack has them, otherwise the first that goes on from the new cell.
 */
export function withCell(texts: readonly string[], text: string, level: number, cell: string): string {
  const head = text.slice(0, 2 * (level - 1)) + cell;
  const same = head + (cell ? text.slice(2 * level) : '');
  if (texts.includes(same)) return same;
  return texts.find((t) => (cell ? t.startsWith(head) : t === head)) ?? text;
}

/**
 * Every index below `n` once, spread: any first part of the order is close to
 * evenly spaced over the list, so outcomes worked out in this order are a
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

/** What one hierarchy gives with `k` layers removed, as the page files it: the ring's key and the keys of the strands through it. */
export interface Filed { readonly ring: string; readonly things: readonly string[] }

/** A filter on the list: hierarchies whose result with `layers` removed has the ring or strand `key`. */
export interface Filter { readonly layers: 1 | 2; readonly key: string }

/** The indices of the hierarchies that pass the filter, in order. One with no result worked out does not pass. */
export function passing(count: number, filed: (at: number, layers: 1 | 2) => Filed | undefined, filter: Filter | null): number[] {
  const out: number[] = [];
  for (let at = 0; at < count; at++) {
    if (!filter) { out.push(at); continue; }
    const f = filed(at, filter.layers);
    if (f && (f.ring === filter.key || f.things.includes(filter.key))) out.push(at);
  }
  return out;
}

/** What the page shows of one hierarchy: its place in the list and the layers removed in the large picture. */
export interface View { readonly at: number; readonly layers: 1 | 2 }

/**
 * The view after a thing is picked among the outcomes: the picture turns to
 * the layers the thing came out at, and to the first hierarchy that gives
 * it when the one shown does not. `list` is what the filter passes.
 */
export function afterPick(view: View, filter: Filter | null, list: readonly number[]): View {
  if (!filter) return view;
  return { layers: filter.layers, at: list.length && !list.includes(view.at) ? list[0] : view.at };
}

/** The index `by` places on from `at` in `list` (a sorted list of indices), wrapping; from the nearest place when `at` is not in it. */
export function stepIn(list: readonly number[], at: number, by: number): number {
  if (!list.length) return at;
  let i = list.findIndex((x) => x >= at);
  if (i < 0) i = by > 0 ? list.length - 1 : list.length;
  else if (list[i] !== at && by > 0) i--;
  return list[(((i + by) % list.length) + list.length) % list.length];
}

export type Chooser = 'picker' | 'stack' | 'scroller';
export const CHOOSERS: readonly Chooser[] = ['picker', 'stack', 'scroller'];

/** What the page's address holds. */
export interface PageState {
  readonly rule: string;
  readonly combo: string;
  readonly level: number;
  /** The circuit's tiles. */
  readonly tiles: number;
  /** Levels above the lowest height the circuit fits in that hierarchies are looked for in. */
  readonly above: number;
  /** The hierarchy shown, as `stackText`; empty for the first. */
  readonly stack: string;
  /** The layers removed in the large picture. */
  readonly layers: 1 | 2;
  readonly chooser: Chooser;
  readonly filter: Filter | null;
}

/** The most levels above the lowest that the page looks in. */
export const MOST_ABOVE = 3;

export const DEFAULT_STATE: PageState = { rule: '023468', combo: '140000001', level: 5, tiles: 57, above: 1, stack: '', layers: 1, chooser: 'picker', filter: null };

/** The state a query string names (`?rule=023468&combo=140000001&level=5&tiles=57&above=1&h=8381&layers=2&by=scroller&only=2:57.1a2b`). */
export function readState(search: string): PageState {
  const q = new URLSearchParams(search);
  const num = (k: string, d: number, lo: number, hi: number): number => { const v = Number(q.get(k)); return q.has(k) && Number.isInteger(v) && v >= lo && v <= hi ? v : d; };
  const rule = q.get('rule') ?? '', combo = q.get('combo') ?? '';
  const named = /^[0-8]+$/.test(rule) && /^[0-9a-z]{9}$/.test(combo);
  const by = q.get('by') as Chooser | null;
  const only = /^([12]):(.+)$/.exec(q.get('only') ?? '');
  const h = q.get('h') ?? '';
  return {
    rule: named ? rule : DEFAULT_STATE.rule,
    combo: named ? combo : DEFAULT_STATE.combo,
    level: num('level', DEFAULT_STATE.level, 1, 7),
    tiles: num('tiles', DEFAULT_STATE.tiles, 1, 1e7),
    above: num('above', DEFAULT_STATE.above, 0, MOST_ABOVE),
    stack: stackOf(h) ? h : '',
    layers: num('layers', 1, 1, 2) as 1 | 2,
    chooser: by && CHOOSERS.includes(by) ? by : DEFAULT_STATE.chooser,
    filter: only ? { layers: Number(only[1]) as 1 | 2, key: only[2] } : null,
  };
}

export function writeState(s: PageState): string {
  const q = new URLSearchParams({ rule: s.rule, combo: s.combo, level: String(s.level), tiles: String(s.tiles), above: String(s.above) });
  if (s.stack) q.set('h', s.stack);
  q.set('layers', String(s.layers));
  if (s.chooser !== DEFAULT_STATE.chooser) q.set('by', s.chooser);
  if (s.filter) q.set('only', `${s.filter.layers}:${s.filter.key}`);
  return q.toString();
}
