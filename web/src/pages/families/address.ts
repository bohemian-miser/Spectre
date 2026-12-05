/** The Families page's address: the view, and in it the combination, family, kind, sort and filters shown. */
import type { Filters, SortKey } from './catalogue';
import type { GroupBy } from './kinds';
import { STATES, type State } from './status';

export type Address =
  | { readonly view: 'combos'; readonly sort: SortKey; readonly desc: boolean; readonly filters: Filters }
  | { readonly view: 'combo'; readonly combo: string; readonly family: number | null }
  | { readonly view: 'kinds'; readonly by: GroupBy; readonly kind: string | null };

const SORTS: readonly SortKey[] = ['combo', 'families', 'chains', 'nuggets', 'known', 'lastNew', 'status', 'weak'];

export const OVERVIEW: Address = { view: 'combos', sort: 'combo', desc: false, filters: { search: '', state: '', weak: false } };

export function readAddress(search: string): Address {
  const q = new URLSearchParams(search);
  const combo = q.get('combo');
  if (combo && /^[0-9a-z]{9}$/.test(combo)) {
    const family = q.get('family');
    return { view: 'combo', combo, family: family && /^\d+$/.test(family) ? Number(family) : null };
  }
  if (q.get('view') === 'kinds') return { view: 'kinds', by: q.get('by') === 'template' ? 'template' : 'shape', kind: q.get('kind') };
  const sort = q.get('sort') as SortKey | null;
  const state = q.get('state') as State | null;
  return {
    view: 'combos',
    sort: sort && SORTS.includes(sort) ? sort : 'combo',
    desc: q.get('desc') === '1',
    filters: { search: (q.get('q') ?? '').replace(/[^0-9a-z]/gi, ''), state: state && STATES.includes(state) ? state : '', weak: q.get('flagged') === '1' },
  };
}

export function writeAddress(a: Address): string {
  const q = new URLSearchParams();
  if (a.view === 'combo') {
    q.set('combo', a.combo);
    if (a.family !== null) q.set('family', String(a.family));
  } else if (a.view === 'kinds') {
    q.set('view', 'kinds');
    if (a.by !== 'shape') q.set('by', a.by);
    if (a.kind !== null) q.set('kind', a.kind);
  } else {
    if (a.sort !== 'combo') q.set('sort', a.sort);
    if (a.desc) q.set('desc', '1');
    if (a.filters.search) q.set('q', a.filters.search);
    if (a.filters.state) q.set('state', a.filters.state);
    if (a.filters.weak) q.set('flagged', '1');
  }
  const s = q.toString();
  return s ? `?${s}` : '';
}
