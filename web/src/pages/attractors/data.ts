/**
 * The attractor sweep's results for the Attractors page:
 * `data/attractors/index.json` and `inventory.json`
 * (`circuit-classes/attractor-index.ts`, `attractor-inventory.ts`), and the
 * packed per-combination records of a large rule.
 */
import { HEX_TYPES, type HexType } from '../../core';
import type { Border, State } from '../period/period';
import { chunkOf, unpackBytes } from '../stability/packed';

export interface RuleTally {
  readonly n: number;
  /** Combinations by the phase they reach the cycle in. */
  readonly phase: readonly number[];
  /** By L0: combinations. */
  readonly L0: Readonly<Record<string, number>>;
  readonly first: string;
}

export interface AttractorState { readonly hash: string; readonly crossings: number; readonly key: string }

export interface Attractor {
  readonly n: number;
  readonly id: string;
  readonly p: number;
  readonly total: number;
  readonly states: readonly AttractorState[];
  readonly rules: Readonly<Record<string, RuleTally>>;
}

export interface RuleSummary {
  readonly rule: string;
  readonly total: number;
  readonly swept: number;
  readonly packed: boolean;
  readonly counts: readonly number[];
  /** By attractor number: combinations. */
  readonly attractors: Readonly<Record<string, number>>;
  readonly stops: Readonly<Record<string, { readonly n: number; readonly combos: readonly string[] }>>;
}

export interface AttractorIndex {
  readonly rules: readonly RuleSummary[];
  readonly attractors: readonly Attractor[];
  /** Small rules: per combination [attractor, L0, phase]. */
  readonly combos: Readonly<Record<string, Readonly<Record<string, readonly [number | null, number | null, number | null]>>>>;
}

export type Kind = 'inside' | 'joins' | 'turns' | 'corners';
export type FateKind = 'always' | 'never' | 'depends';

export interface CircuitClassRow { readonly step: number; readonly kind: Kind; readonly type: HexType; readonly where: string }

export interface Line {
  readonly state: number;
  readonly type: HexType;
  readonly from: readonly [number, number];
  readonly to: readonly [number, number];
  readonly fate: FateKind;
  readonly within?: number;
  readonly growing?: boolean;
}

export interface Rep {
  readonly rule: string;
  readonly combo: string;
  readonly L0: number;
  readonly phase: number;
  /** Per class (in `classes` order): counts at j = 0 to 5, as decimal strings. */
  readonly counts: readonly (readonly string[])[];
  /** Per class: count at j = 13 over count at j = 12. */
  readonly ratio: readonly (number | null)[];
  readonly recurrence: readonly string[] | null;
  readonly verify: 'pass' | 'fail' | 'neighbour';
}

export interface Inventory {
  readonly n: number;
  readonly id: string;
  readonly classes: readonly CircuitClassRow[];
  readonly lines: readonly Line[];
  readonly cycles: { readonly growing: boolean; readonly hopFree: boolean };
  readonly infinite: 'yes' | 'no' | 'open';
  readonly reps: readonly Rep[];
}

const dataDir = (base: string): string => `${base.endsWith('/') ? base : `${base}/`}data/attractors/`;

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`${url.split('/').pop()}: the server answered ${res.status}`);
  return (await res.json()) as T;
}

export const loadIndex = (base: string, signal?: AbortSignal): Promise<AttractorIndex> => getJson(`${dataDir(base)}index.json`, signal);
export const loadInventory = (base: string, signal?: AbortSignal): Promise<Inventory[]> => getJson(`${dataDir(base)}inventory.json`, signal);

const chunks = new Map<string, Promise<DataView>>();

/** A combination's [attractor, L0, phase], from its rule's list or packed chunk. */
export async function lookUp(base: string, index: AttractorIndex, rule: string, combo: string): Promise<readonly [number | null, number | null, number | null]> {
  const r = index.rules.find((x) => x.rule === rule);
  if (!r) throw new Error(`no rule ${rule}`);
  if (!r.packed) {
    const x = index.combos[rule]?.[combo];
    if (!x) throw new Error(`${rule} has no combination ${combo}`);
    return x;
  }
  const { chunk, at } = chunkOf(combo, r.counts);
  const key = `${rule}/${chunk}`;
  let v = chunks.get(key);
  if (!v) {
    v = fetch(`${dataDir(base)}${rule}/${chunk}.bin.gz`).then((res) => {
      if (!res.ok) throw new Error(`${chunk}.bin.gz: the server answered ${res.status}`);
      return res.arrayBuffer();
    }).then(unpackBytes).then((b) => new DataView(b));
    v.catch(() => chunks.delete(key));
    chunks.set(key, v);
  }
  const d = await v;
  const id = d.getUint16(4 * at, true), L0 = d.getUint8(4 * at + 2);
  return id === 65535 ? [null, null, null] : [id, L0, d.getUint8(4 * at + 3)];
}

/** A state key (`lib/hierarchy/attractor.ts`) read back into borders. */
export function stateOfKey(key: string): State {
  const out = {} as Record<HexType, Border>;
  key.split(';').forEach((part, i) => {
    const [pe, m] = part.split('/');
    const mate = Int32Array.from(m ? m.split(',').map(Number) : []);
    out[HEX_TYPES[i]] = { perEdge: pe.split(',').map(Number), mate, chords: new Float64Array(mate.length) };
  });
  return out;
}

/** A border's lines for `drawMetatile`: (side, crossing, side, crossing) per line, each line once, by its lower end. */
export function linesOf(b: { readonly perEdge: readonly number[]; readonly mate: ArrayLike<number> }): number[] {
  const o = [0];
  for (const m of b.perEdge) o.push(o[o.length - 1] + m);
  const end = (q: number): [number, number] => { let j = 0; while (q >= o[j + 1]) j++; return [j, q - o[j]]; };
  const out: number[] = [];
  for (let q = 0; q < b.mate.length; q++) if (b.mate[q] > q) out.push(...end(q), ...end(b.mate[q]));
  return out;
}

/** "023468·000100000", "023468 000100000" or "023468.000100000": the rule and combination, or null. */
export function parseQuery(text: string): { rule: string; combo: string } | null {
  const m = /^\s*([0-8]+)\s*[·.\s,/-]\s*([0-9]+)\s*$/.exec(text);
  return m ? { rule: m[1], combo: m[2] } : null;
}

/** Circuit classes that close on the same step, of the same kind, with the same counts in this representative: one row. */
export interface ClassGroup { readonly step: number; readonly kind: Kind; readonly counts: readonly string[]; readonly ratio: number | null; readonly members: readonly CircuitClassRow[] }

export function groupClasses(inv: Inventory, rep: Rep | undefined): ClassGroup[] {
  const by = new Map<string, { step: number; kind: Kind; counts: readonly string[]; ratio: number | null; members: CircuitClassRow[] }>();
  inv.classes.forEach((c, i) => {
    const counts = rep?.counts[i] ?? [];
    const key = `${c.step}|${c.kind}|${counts.join(',')}`;
    let g = by.get(key);
    if (!g) by.set(key, (g = { step: c.step, kind: c.kind, counts, ratio: rep?.ratio[i] ?? null, members: [] }));
    g.members.push(c);
  });
  return [...by.values()];
}
