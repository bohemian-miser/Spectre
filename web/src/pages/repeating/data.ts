/**
 * The precomputed sweep behind `repeating.html`
 * (circuit-classes/repeating-sweep.ts): every hexagon combination on the
 * Classifications page, classified by `classify`.
 */

export interface PeriodLevel {
  readonly level: number;
  /** One per type, in `HEX_TYPES` order: crossings per edge, and each strand's ends as edge, crossing, edge, crossing. */
  readonly types: readonly { readonly perEdge: readonly number[]; readonly lines: readonly (readonly number[])[] }[];
}

export interface SettledData {
  readonly p: number;
  readonly s: number;
  /** Per type, in `HEX_TYPES` order: the earliest level from which its metatile matches the one p levels up. */
  readonly entry: readonly number[];
  /** Per type: the first level of the repeating part that matches its level-0 tile; null if none. */
  readonly back: readonly (number | null)[];
}

export interface RepeatingRow {
  readonly combo: string;
  readonly checked: number;
  /** Most crossings on one type's border at the deepest level checked. */
  readonly crossings: number;
  /** Same hand, same segments (proved once it holds). */
  readonly same: SettledData | null;
  /** Same segments after a reflection, or as they are (checked up to `checked`). */
  readonly mirror: SettledData | null;
  /** Under `same`: the first level from which the Meta Explorer's clusters, children included, match p levels down. */
  readonly clusterS: number | null;
  /** The metatiles of levels 0 to the last level of the first period. */
  levels?: readonly PeriodLevel[];
}

/** Every type's level-0 tile comes back in the repeating levels. */
export const backToTiles = (x: SettledData | null): boolean => !!x && x.back.every((b) => b !== null);
/** Some type's level-0 tile comes back in the repeating levels. */
export const someBack = (x: SettledData | null): boolean => !!x && x.back.some((b) => b !== null);

export interface RepeatingRule {
  readonly rule: string;
  readonly total: number;
  readonly rows: readonly RepeatingRow[];
}

export interface RepeatingData {
  /** Every combination is checked to at least this level, and to s + spans·p for one that repeats. */
  readonly minDepth: number;
  /** A combination with no period by this level is reported as not repeating. */
  readonly maxDepth: number;
  readonly spans: number;
  readonly rules: readonly RepeatingRule[];
}

export const dataUrl = (base: string): string => `${base.endsWith('/') ? base : `${base}/`}data/repeating/repeating.json`;

export async function loadRepeating(base: string, signal?: AbortSignal): Promise<RepeatingData> {
  const res = await fetch(dataUrl(base), { signal });
  if (!res.ok) throw new Error(`repeating.json: the server answered ${res.status}`);
  return (await res.json()) as RepeatingData;
}
