/**
 * The stability sweep's results (`circuit-classes/stability-index.ts`),
 * read for the Stability page: `index.json` with one row per listed
 * combination, and `<rule>.json` with each listed combination's levels,
 * loaded when a row is opened.
 */
import { RECORD, chunkOf, unpackBytes, unpackRecord, type Packed } from './packed';

export type Outcome = 'stable' | 'unstable' | 'undecided';

export interface StabilityRuleSummary {
  readonly rule: string;
  readonly total: number;
  readonly swept: number;
  readonly listed: number;
  /** The sweep's caps: level K, reduced crossings, full crossings for the commutation check, and every how many combinations it was checked. */
  readonly level: number;
  readonly crossings: number;
  readonly full: number;
  readonly commuteEvery: number;
  readonly outcomes: Readonly<Record<Outcome, number>>;
  /** By "L0,p": how many combinations. */
  readonly periods: Readonly<Record<string, number>>;
  /** Combinations with a corner-loop at some level built, at some level above 0 (in the reduced levels), at level 0 only, and in the repeating levels. */
  readonly cornerLoops: number;
  readonly cornerLoopsAbove0: number;
  readonly cornerLoopsOnly0: number;
  readonly cornerLoopsInCycle: number;
  /** Every combination is in packed chunks (`packed.ts`), so any can be looked up. */
  readonly packed: boolean;
  readonly commuteChecked: number;
  readonly commuteFailed: number;
  /** Combinations where another order of moves gave different levels. */
  readonly orderDiffers: number;
  /** Stable combinations by the catalogue's `verify`. */
  readonly verify: Readonly<Record<Verify, number>>;
  readonly infinite: Readonly<Record<Infinite, number>>;
}

export type Verify = 'pass' | 'neighbour' | 'fail';
/** Infinite strands: shown, shown to be none in a regular tiling, or open. */
export type Infinite = 'yes' | 'no' | 'open';

export interface StabilityIndex {
  readonly columns: readonly string[];
  readonly rules: readonly StabilityRuleSummary[];
  readonly rows: readonly (readonly (string | number | null)[])[];
}

export interface StabilityRow {
  readonly rule: string;
  readonly combo: string;
  readonly outcome: Outcome;
  readonly L0: number | null;
  readonly p: number | null;
  /** Reduced crossings at the last level built. */
  readonly crossings: number;
  /** Most corner-loops, kept circles and facing turns at any level built. */
  readonly cornerLoops: number;
  /** Most corner-loops at a level above 0. */
  readonly loopsAbove0: number;
  readonly keptCircles: number;
  readonly facingTurns: number;
  readonly catalogue: number | null;
  readonly verify: Verify | null;
  readonly always: number | null;
  readonly never: number | null;
  readonly depends: number | null;
  /** Of the depends lines, those that reach a cycle with a growing edge. */
  readonly dependsGrowing: number | null;
  readonly infinite: Infinite | null;
  /** Last level at which the full metatiles reduced were compared with the levels from below; −1 when not checked. */
  readonly commute: number;
  /** Last level rebuilt in the other order of moves and one move at a time. */
  readonly guardsTo: number;
  /** What failed among the checks run, or ''. */
  readonly checks: string;
  /** Levels built. */
  readonly levels: number;
}

/** A level: [crossings, corner-loops, kept circles, facing turns, corner circles taken off, circuits, {tile count: circuits}]. */
export type StabilityLevel = readonly [number, number, number, number, number, number, Readonly<Record<string, number>>];

export type RuleDetail = Readonly<Record<string, { readonly stop: string; readonly levels: readonly StabilityLevel[] }>>;

export function readRows(index: StabilityIndex): StabilityRow[] {
  const at = (name: string): number => {
    const k = index.columns.indexOf(name);
    if (k < 0) throw new Error(`index.json has no column ${name}`);
    return k;
  };
  const names = ['rule', 'combo', 'outcome', 'L0', 'p', 'crossings', 'cornerLoops', 'loopsAbove0', 'keptCircles', 'facingTurns', 'catalogue', 'verify', 'always', 'never', 'depends', 'dependsGrowing', 'infinite', 'commute', 'guardsTo', 'checks', 'levels'] as const;
  const cols = names.map(at);
  return index.rows.map((r) => Object.fromEntries(names.map((n, i) => [n, r[cols[i]]])) as unknown as StabilityRow);
}

export type SortKey = 'rule' | 'combo' | 'outcome' | 'L0' | 'p' | 'crossings' | 'cornerLoops' | 'loopsAbove0' | 'keptCircles' | 'facingTurns' | 'catalogue' | 'verify' | 'always' | 'never' | 'depends' | 'infinite' | 'commute';

export interface Filters {
  readonly rule: string;
  readonly outcome: Outcome | 'all';
  /** Only combinations with a corner-loop. */
  readonly loops: boolean;
  /** Only combinations with a failed check. */
  readonly flagged: boolean;
  /** Part of the combination. */
  readonly text: string;
  readonly sort: SortKey;
  readonly desc: boolean;
}

export const DEFAULT_FILTERS: Filters = { rule: 'all', outcome: 'all', loops: false, flagged: false, text: '', sort: 'L0', desc: true };

/** Rows the filters keep, sorted; rows with no value for the sort key go last either way. */
export function shownRows(rows: readonly StabilityRow[], f: Filters): StabilityRow[] {
  const kept = rows.filter((r) => (f.rule === 'all' || r.rule === f.rule) && (f.outcome === 'all' || r.outcome === f.outcome) && (!f.loops || r.cornerLoops > 0) && (!f.flagged || r.checks !== '') && (!f.text || r.combo.includes(f.text.trim())));
  const sign = f.desc ? -1 : 1;
  return kept.sort((a, b) => {
    const x = a[f.sort], y = b[f.sort];
    if (x === y) return a.rule === b.rule ? (a.combo < b.combo ? -1 : 1) : a.rule.length - b.rule.length || (a.rule < b.rule ? -1 : 1);
    if (x === null) return 1;
    if (y === null) return -1;
    return sign * (typeof x === 'number' && typeof y === 'number' ? x - y : String(x) < String(y) ? -1 : 1);
  });
}

export function linksFor(base: string, rule: string, combo: string): { depoke: string; climb: string; buildup: string } {
  const b = base.endsWith('/') ? base : `${base}/`;
  return {
    depoke: `${b}depoke.html?${new URLSearchParams({ rule, combo, corners: '1' })}`,
    climb: `${b}climb.html?${new URLSearchParams({ rule, combo, depoke: '1', corners: '1' })}`,
    buildup: `${b}buildup.html?${new URLSearchParams({ rule, combo, depoke: '1', corners: '1' })}`,
  };
}

const dataDir = (base: string): string => `${base.endsWith('/') ? base : `${base}/`}data/stability/`;

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`${url.split('/').pop()}: the server answered ${res.status}`);
  return (await res.json()) as T;
}

export const loadIndex = (base: string, signal?: AbortSignal): Promise<StabilityIndex> => getJson(`${dataDir(base)}index.json`, signal);

const chunks = new Map<string, Promise<DataView>>();

/** Any combination of a packed rule, from the chunk of its first two digits. */
export async function lookUp(base: string, rule: string, combo: string, counts: readonly number[]): Promise<Packed> {
  const { chunk, at } = chunkOf(combo, counts);
  const key = `${rule}/${chunk}`;
  let v = chunks.get(key);
  if (!v) {
    v = getBytes(`${dataDir(base)}${rule}/${chunk}.bin.gz`).then((b) => unpackBytes(b)).then((b) => new DataView(b));
    v.catch(() => chunks.delete(key));
    chunks.set(key, v);
  }
  return unpackRecord(await v, at * RECORD);
}

async function getBytes(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url.split('/').pop()}: the server answered ${res.status}`);
  return res.arrayBuffer();
}

const details = new Map<string, Promise<RuleDetail>>();
export function loadRule(base: string, rule: string): Promise<RuleDetail> {
  let d = details.get(rule);
  if (!d) {
    d = getJson<RuleDetail>(`${dataDir(base)}${rule}.json`);
    d.catch(() => details.delete(rule));
    details.set(rule, d);
  }
  return d;
}
