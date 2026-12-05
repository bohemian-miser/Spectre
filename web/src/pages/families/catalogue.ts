/**
 * The Families page's rows: one per combination from
 * `public/data/foundations/hex-<rule>/families.json` (the family count of
 * every combination, exact to the levels built), and one per family from a
 * combination's Foundations file (`foundations/pageData.ts`).
 *
 * Pure: no React, no DOM.
 */
import { chainOf, type PageCombo } from '../foundations/pageData';
import { comboStatus, statusRank, type State, type StatusFile } from './status';

/** A combination's row of `families.json`. */
export interface CountRow {
  readonly combo: string;
  readonly floor: number;
  /** Families: chains and nuggets. */
  readonly families: number;
  readonly chains: number;
  readonly nuggets: number;
  /** The highest level a family first closes at. */
  readonly lastNew: number;
  /** The highest level classified, and the level built above it. */
  readonly classified: number;
  readonly built: number;
  /** The share of chords on known families by the level built, exact. */
  readonly knownByBuilt: number;
  readonly tailsBuilt: number;
  /** The forecast share on known families in the limit. */
  readonly limit: number;
  /** Why the count is less sure than the rest, in words; none for most. */
  readonly weak: readonly string[];
}

export interface CountsFile {
  readonly rule: string;
  readonly rows: readonly CountRow[];
}

export type SortKey = 'combo' | 'families' | 'chains' | 'nuggets' | 'known' | 'lastNew' | 'status' | 'weak';

export interface Filters {
  readonly search: string;
  /** Only combinations of this state; '' any. */
  readonly state: State | '';
  /** Only combinations with a flag. */
  readonly weak: boolean;
}

export const NO_FILTERS: Filters = { search: '', state: '', weak: false };

export function filterRows(rows: readonly CountRow[], f: Filters, status: StatusFile): CountRow[] {
  const digits = f.search.replace(/[^0-9a-z]/gi, '').toLowerCase();
  return rows.filter((r) => r.combo.startsWith(digits) && (!f.state || comboStatus(status, r.combo).state === f.state) && (!f.weak || r.weak.length > 0));
}

const value = (r: CountRow, k: Exclude<SortKey, 'combo' | 'status'>): number =>
  k === 'known' ? r.knownByBuilt : k === 'weak' ? r.weak.length : r[k];

export function sortRows(rows: readonly CountRow[], sort: { key: SortKey; desc: boolean }, status: StatusFile): CountRow[] {
  const k = sort.key;
  return [...rows].sort((a, b) => {
    const d =
      k === 'combo' ? a.combo.localeCompare(b.combo) : k === 'status' ? statusRank(comboStatus(status, a.combo)) - statusRank(comboStatus(status, b.combo)) : value(a, k) - value(b, k);
    return (sort.desc ? -d : d) || a.combo.localeCompare(b.combo);
  });
}

/** A member of a family: the level it first closes at, its tiles, and whether it is built or only predicted above the build. */
export interface Member {
  readonly level: number;
  readonly tiles: number;
  readonly predicted: boolean;
}

export interface FamilyInfo {
  /** The Foundations id of its foundational circuit. */
  readonly id: number;
  readonly level: number;
  readonly tiles: number;
  readonly nugget: boolean;
  /** Places it closes in at its first level. */
  readonly places: number;
  /** Its harmonics, by level: those built and those predicted above the build. */
  readonly members: readonly Member[];
  /** The share of chords closing on it, every member, by the level built. */
  readonly share: number;
}

/** A combination's families, in the order of its `found`. */
export function familiesIn(p: PageCombo): FamilyInfo[] {
  const share = new Map<number, number>();
  for (const [root, , , values] of p.shares) share.set(root, (share.get(root) ?? 0) + values.reduce((a, b) => a + b, 0));
  return p.found.map(([id, level, tiles, , , , , , places, nugget]) => ({
    id,
    level,
    tiles,
    nugget: nugget === 1,
    places,
    members: chainOf(p, id).flatMap((st) =>
      st.members.filter((m) => m.mark !== 'other').map((m) => ({ level: st.level, tiles: m.length, predicted: m.id === null })),
    ),
    share: share.get(id) ?? 0,
  }));
}
