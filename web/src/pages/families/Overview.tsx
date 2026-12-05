/** Every combination in one table: its families, the share of chords they take by the level built, the last level a new one appears at, and what is known; sortable, filtered, flagged ones marked. */
import { useMemo } from 'react';
import { nf, pct } from '../foundations/data';
import { filterRows, sortRows, type CountRow, type Filters, type SortKey } from './catalogue';
import { comboStatus, STATES, statusText, statusTitle, type StatusFile } from './status';

const COLUMNS: readonly { key: SortKey; label: string; title: string }[] = [
  { key: 'combo', label: 'Combination', title: 'combination digits' },
  { key: 'families', label: 'Found', title: 'families found by the level-9 sweep: chains and nuggets' },
  { key: 'chains', label: 'Chains', title: 'families with harmonics' },
  { key: 'nuggets', label: 'Nuggets', title: 'families with no harmonic' },
  { key: 'known', label: 'Known', title: 'share of chords on these families by the level built, exact' },
  { key: 'lastNew', label: 'Last new', title: 'highest level a family first closes at' },
  { key: 'status', label: 'Status', title: 'what is known' },
  { key: 'weak', label: 'Flags', title: 'reasons the count is less sure' },
];

/** Where a column's sort starts: digits and the share known ascending, counts largest first. */
const firstDesc = (k: SortKey): boolean => k !== 'combo' && k !== 'known' && k !== 'status';

export function Overview(props: {
  rows: readonly CountRow[];
  status: StatusFile;
  sort: { key: SortKey; desc: boolean };
  filters: Filters;
  onSort: (s: { key: SortKey; desc: boolean }) => void;
  onFilters: (f: Filters) => void;
  onOpen: (combo: string) => void;
}): JSX.Element {
  const { rows, status, sort, filters } = props;
  const shown = useMemo(() => sortRows(filterRows(rows, filters, status), sort, status), [rows, filters, sort, status]);
  const flagged = useMemo(() => filterRows(rows, { ...filters, weak: true }, status).length, [rows, filters, status]);
  const states = useMemo(() => STATES.filter((s) => rows.some((r) => comboStatus(status, r.combo).state === s)), [rows, status]);
  const set = (patch: Partial<Filters>): void => props.onFilters({ ...filters, ...patch });
  return (
    <div className="fm-overview">
      <div className="fd-filters fm-filters">
        <input type="search" placeholder="Combination digits" value={filters.search} onChange={(e) => set({ search: e.target.value.replace(/[^0-9a-z]/gi, '') })} aria-label="Search by combination digits" data-testid="fm-search" />
        <label>
          Status
          <select value={filters.state} onChange={(e) => set({ state: e.target.value as Filters['state'] })} data-testid="fm-state">
            <option value="">any</option>
            {states.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="fm-toggle" aria-pressed={filters.weak} onClick={() => set({ weak: !filters.weak })} data-testid="fm-flagged">
          <i className="fd-dot fm-flag" /> flagged <span className="fd-mark-n">{flagged}</span>
        </button>
      </div>
      <div className="fd-rows fm-rows" role="table" aria-label="Combinations" data-testid="fm-rows">
        <div className="fd-row fd-head fm-row" role="row">
          {COLUMNS.map((c) => (
            <button
              key={c.key}
              type="button"
              role="columnheader"
              title={`Sort by ${c.title}`}
              className={sort.key === c.key ? 'fd-sorted' : undefined}
              onClick={() => props.onSort({ key: c.key, desc: sort.key === c.key ? !sort.desc : firstDesc(c.key) })}
              data-testid={`fm-sort-${c.key}`}
            >
              {c.label}
              {sort.key === c.key ? (sort.desc ? ' ↓' : ' ↑') : ''}
            </button>
          ))}
        </div>
        {shown.map((r) => {
          const s = comboStatus(status, r.combo);
          return (
            <a
              key={r.combo}
              role="row"
              className={`fd-row fm-row${r.weak.length ? ' fm-weak' : ''}`}
              href={`?combo=${r.combo}`}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                e.preventDefault();
                props.onOpen(r.combo);
              }}
              data-testid="fm-row"
              data-combo={r.combo}
              data-families={r.families}
              data-chains={r.chains}
              data-nuggets={r.nuggets}
              data-known={r.knownByBuilt}
            >
              <span className="fd-digits">{r.combo}</span>
              <span title={s.missedWords === undefined ? 'found by the level-9 sweep; words it missed not yet counted' : `found by the level-9 sweep; ${s.missedWords} words it missed`}>
                {r.families}
                {s.missedWords ? <small className="fm-missed" data-testid="fm-missed"> +{s.missedWords}?</small> : null}
              </span>
              <span>{r.chains}</span>
              <span>{r.nuggets}</span>
              <span className="fm-known" title={`${pct(r.knownByBuilt)} of chords on these families by level ${r.built}`}>
                <i style={{ width: `${100 * r.knownByBuilt}%` }} />
                <b>{pct(r.knownByBuilt)}</b>
              </span>
              <span>{r.lastNew}</span>
              <span className={`fm-state fm-state-${s.state}`} title={statusTitle(s)}>
                {statusText(s).replace(' to level ', ' to ')}
              </span>
              <span title={r.weak.join('\n')} data-testid="fm-flags">
                {r.weak.length ? (
                  <>
                    <i className="fd-dot fm-flag" /> {r.weak.length}
                  </>
                ) : null}
              </span>
            </a>
          );
        })}
      </div>
      <p className="fd-count" data-testid="fm-count">
        {shown.length === rows.length ? `${nf(rows.length)} combinations` : `${nf(shown.length)} of ${nf(rows.length)}`}
      </p>
    </div>
  );
}
