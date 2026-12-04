/**
 * What the Pieces page asks of its worker: circuits realised tile by tile
 * (`repeats/circuit.ts`), and their turn words cut into one dictionary by
 * one of three methods, with what the page draws of it (`views.ts`), its
 * sizes (`sizes.ts`) and its hexturtle and hexmachine programs.
 */
import type { HexType } from '../../core';
import { circuitAt, circuitThrough } from '../repeats/circuit';
import { hexmachineHref, machineHref, machinesOf, type RowCount } from '../repeats/machine';
import { hexturtleHref, write } from '../repeats/program';
import { drawingOf, type Drawn } from '../repeats/repeatsJob';
import { oddOf, slicesOf, type Odd } from '../repeats/structure';
import { cutApart, gather, type Grammar } from './grammar';
import { exhaustive, optimal } from './optimal';
import { rePair } from './repair';
import { sizes, type Size } from './sizes';
import { cutTogether } from './together';
import { viewsOf, type Views } from './views';

/** A circuit to realise: its supertile and the tile it enters first, as the Harmonics engine names them. */
export interface Asked {
  readonly level: number;
  readonly length: number;
  readonly root: string;
  /** The slots from the supertile down to the tile. */
  readonly id: string;
}

/** Circuits of more tiles are not realised. */
export const TILE_CAP = 30000;
/** The least-cost method is not run on more tiles than this in all. */
export const COST_CAP = 6000;
/** The least cost by trying every dictionary is worked out up to this many tiles in all, over this many dictionaries at most. */
export const EXHAUSTIVE_CAP = 64;
const EXHAUSTIVE_BUDGET = 400000;

export type Method = 'longest' | 'pairs' | 'cost';
export const METHODS: readonly { id: Method; name: string }[] = [
  { id: 'longest', name: 'longest repeat first' },
  { id: 'pairs', name: 'commonest pair first' },
  { id: 'cost', name: 'least cost' },
];

export interface Realised {
  readonly drawn: Drawn | null;
  /** Why it is not drawn. */
  readonly error: string | null;
}

export interface Cut {
  readonly method: Method;
  readonly together: boolean;
  readonly views: Views;
  /** Per circuit: its slice that differs from the others, if it has one. */
  readonly odd: readonly (Odd | null)[];
  readonly sizes: readonly Size[];
  /** hexturtle addresses: one per circuit, and one drawing them all from one dictionary. */
  readonly links: readonly string[];
  readonly all: string;
  /**
   * hexmachine addresses, null for one too long to be an address. Circuits cut together are one table of rows
   * under a tape each, and `rows` counts what each uses of it; cut alone, each is its own machine.
   */
  readonly machines: readonly (string | null)[];
  readonly machineAll: string | null;
  readonly rows: readonly RowCount[] | null;
  readonly seconds: number;
}

/** The least cost found by trying dictionaries one by one (`exhaustive`); `complete` when none that could cost less was left out. */
export interface Least { readonly symbols: number; readonly pieces: number; readonly bits: number; readonly complete: boolean }

export function leastOf(words: readonly string[]): Least {
  const e = exhaustive(words, EXHAUSTIVE_BUDGET);
  return { symbols: e.symbols, pieces: e.pieces, bits: e.bits, complete: e.complete };
}

export type Request =
  | { readonly type: 'realise'; readonly subset: readonly number[]; readonly combo: string; readonly asked: readonly Asked[] }
  | { readonly type: 'cut'; readonly words: readonly string[]; readonly method: Method; readonly together: boolean; readonly spans: readonly number[] }
  | { readonly type: 'least'; readonly words: readonly string[] };

export type Reply =
  | { readonly type: 'realised'; readonly members: readonly Realised[] }
  | { readonly type: 'cut'; readonly cut: Cut }
  | { readonly type: 'least'; readonly least: Least }
  | { readonly type: 'error'; readonly error: string };

export function realise(subset: readonly number[], combo: string, a: Asked): Realised {
  if (a.length > TILE_CAP) return { drawn: null, error: `${a.length.toLocaleString('en-US')} tiles: over ${TILE_CAP.toLocaleString('en-US')}, not followed tile by tile` };
  const hit = circuitThrough(subset, combo, a.root as HexType, a.level, a.id, a.length);
  if (!hit) return { drawn: null, error: `no strand through its first tile closes at ${a.length.toLocaleString('en-US')} tiles` };
  return { drawn: drawingOf({ subset, combo, level: a.level }, circuitAt(subset, combo, hit)), error: null };
}

/** The words in one dictionary by a method, cut together or each alone. */
export function grammarOf(words: readonly string[], method: Method, together: boolean): Grammar {
  if (method === 'cost') {
    const tiles = words.reduce((s, w) => s + w.length, 0);
    if ((together ? tiles : Math.max(...words.map((w) => w.length))) > COST_CAP) throw new Error(`least cost is not run on more than ${COST_CAP.toLocaleString('en-US')} tiles`);
    return together ? optimal(words).grammar : gather(words.map((w) => optimal([w]).grammar));
  }
  if (method === 'pairs') return rePair(words, together);
  return together ? cutTogether(words) : cutApart(words);
}

/** `spans[i]`: how far across circuit i is, in hexagons, to set the next one clear of it. */
export function cutOf(words: readonly string[], method: Method, together: boolean, spans: readonly number[]): Cut {
  const t0 = Date.now();
  const g = grammarOf(words, method, together);
  const { views, nameOf } = viewsOf(g);
  const labels = words.map((w, i) => `c${w.length}${words.findIndex((x) => x.length === w.length) === i ? '' : `_${i + 1}`}`);
  const members = words.map((_, m) => m);
  const alone = members.map((m) => write(g, [m], nameOf).text);
  const all = write(g, members, nameOf, labels, spans.map((s, i) => Math.ceil(s + (spans[i + 1] ?? 0)))).text;
  const shared = together ? (members.length > 1 ? machinesOf(all, labels) : machinesOf(alone[0], ['main'])) : null;
  return {
    method,
    together,
    views,
    odd: words.map((w) => oddOf(w, slicesOf(w))),
    sizes: sizes(g),
    links: alone.map(hexturtleHref),
    all: hexturtleHref(all),
    machines: shared ? shared.programs.map(machineHref) : alone.map(hexmachineHref),
    machineAll: hexmachineHref(all),
    rows: shared ? shared.counts : null,
    seconds: (Date.now() - t0) / 1000,
  };
}

/** Runs one request in a worker of its own; `cancel` stops it. */
export function run(req: Request, onReply: (r: Reply) => void): { cancel(): void } {
  const worker = new Worker(new URL('./pieces.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e: MessageEvent<Reply>) => { onReply(e.data); worker.terminate(); };
  worker.onerror = (e) => { onReply({ type: 'error', error: e.message }); worker.terminate(); };
  worker.postMessage(req);
  return { cancel: () => worker.terminate() };
}
