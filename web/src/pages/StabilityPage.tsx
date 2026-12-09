/**
 * Stability: for every hexagon combination, how many levels its reduced
 * metatiles take to repeat, read from the stability sweep
 * (`stability/data.ts`). A sortable, filterable table; opening a row loads
 * its levels from the rule's file.
 */
import { Fragment, useEffect, useMemo, useState } from 'react';
import { DEFAULT_FILTERS, linksFor, loadIndex, loadRule, lookUp, readRows, shownRows, type Filters, type RuleDetail, type SortKey, type StabilityIndex, type StabilityRow } from './stability/data';
import type { Packed } from './stability/packed';
import { comboOptionCounts } from '../core';
import '../styles/buildup.css';
import '../styles/stability.css';

const PAGE = 500;
const nf = (n: number): string => n.toLocaleString('en');

const COLUMNS: readonly { key: SortKey; label: string; title: string }[] = [
  { key: 'rule', label: 'Rule', title: 'Edge classes' },
  { key: 'combo', label: 'Combination', title: 'One digit per tile type' },
  { key: 'outcome', label: 'Outcome', title: 'stable, unstable, or undecided to the level cap' },
  { key: 'L0', label: 'L0', title: 'First level that comes back' },
  { key: 'p', label: 'p', title: 'Levels until it comes back' },
  { key: 'crossings', label: 'Crossings', title: 'Reduced crossings, all nine metatiles, at the last level built' },
  { key: 'cornerLoops', label: 'Corner-loops', title: 'Most corner-loops at any level built' },
  { key: 'loopsAbove0', label: 'Above level 0', title: 'Most corner-loops at a reduced level above 0' },
  { key: 'keptCircles', label: 'Kept circles', title: 'Most circles round a vertex kept at any level built' },
  { key: 'facingTurns', label: 'Facing turns', title: 'Most pairs of turns facing each other kept at any level built' },
  { key: 'catalogue', label: 'Catalogue', title: 'Circuits closing up to L0, plus one class per circuit closing over one period' },
  { key: 'verify', label: 'Counts', title: 'The catalogue\'s counts checked to L0 + k·p, or pending where a count depends on the neighbour' },
  { key: 'always', label: 'Always', title: 'Lines that close on every chain' },
  { key: 'never', label: 'Never', title: 'Lines that close on no chain' },
  { key: 'depends', label: 'Depends', title: 'Lines that close on some chains; in brackets, those that reach a growing cycle' },
  { key: 'infinite', label: 'Infinite strands', title: 'yes: shown; no: none in a regular tiling; open: not decided' },
  { key: 'commute', label: 'Full to', title: 'Last level at which the full metatiles, reduced, were compared with the levels from below; −1 when not' },
];

const VERIFY = { pass: 'checked', neighbour: 'pending', fail: 'differ' } as const;

function readFilters(): Filters {
  const q = new URLSearchParams(window.location.search);
  const sort = COLUMNS.find((c) => c.key === q.get('sort'))?.key ?? DEFAULT_FILTERS.sort;
  const outcome = q.get('outcome');
  return {
    rule: q.get('rule') ?? 'all',
    outcome: outcome === 'stable' || outcome === 'unstable' || outcome === 'undecided' ? outcome : 'all',
    loops: q.get('loops') === '1',
    flagged: q.get('flagged') === '1',
    text: q.get('combo') ?? '',
    sort,
    desc: q.has('sort') ? q.get('desc') === '1' : DEFAULT_FILTERS.desc,
  };
}

function writeFilters(f: Filters): void {
  const q = new URLSearchParams();
  if (f.rule !== 'all') q.set('rule', f.rule);
  if (f.outcome !== 'all') q.set('outcome', f.outcome);
  if (f.loops) q.set('loops', '1');
  if (f.flagged) q.set('flagged', '1');
  if (f.text) q.set('combo', f.text);
  if (f.sort !== DEFAULT_FILTERS.sort || f.desc !== DEFAULT_FILTERS.desc) { q.set('sort', f.sort); q.set('desc', f.desc ? '1' : '0'); }
  const s = q.toString();
  window.history.replaceState(null, '', `${window.location.pathname}${s ? `?${s}` : ''}`);
}

function Levels({ row, base }: { row: StabilityRow; base: string }): JSX.Element {
  const [detail, setDetail] = useState<RuleDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { loadRule(base, row.rule).then(setDetail, (e: unknown) => setError(e instanceof Error ? e.message : String(e))); }, [base, row.rule]);
  if (error) return <p className="bu-error">{error}</p>;
  if (!detail) return <p>Loading…</p>;
  const d = detail[row.combo];
  if (!d) return <p>No levels saved for this combination.</p>;
  return (
    <table className="st-levels" data-testid="st-levels" data-count={d.levels.length}>
      <thead>
        <tr><th>Level</th><th>Crossings</th><th>Corner-loops</th><th>Kept circles</th><th>Facing turns</th><th>Circles taken off</th><th>Circuits closing</th><th>Tiles per circuit (× circuits)</th></tr>
      </thead>
      <tbody>
        {d.levels.map((l, L) => {
          const tiles = Object.entries(l[6]).sort((a, b) => (a[0] === 'null' ? 1 : b[0] === 'null' ? -1 : Number(BigInt(a[0]) - BigInt(b[0])) || 0));
          const inCycle = row.L0 !== null && L >= row.L0;
          return (
            <tr key={L} className={inCycle ? 'is-cycle' : ''} data-testid="st-level">
              <td>{L}{row.L0 !== null && L === row.L0 + row.p! ? ` = ${row.L0}` : ''}</td>
              <td>{nf(l[0])}</td>
              <td className={l[1] ? 'is-loop' : ''}>{l[1]}</td>
              <td>{l[2]}</td>
              <td>{l[3]}</td>
              <td>{l[4]}</td>
              <td>{l[5]}</td>
              <td className="st-tiles">{tiles.map(([t, n]) => `${t === 'null' ? 'depends on the neighbour' : t}${n > 1 ? ` ×${n}` : ''}`).join(', ')}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Any combination of a rule too large to list, read from its packed chunk. */
function LookUp({ rule, base }: { rule: string; base: string }): JSX.Element {
  const counts = useMemo(() => comboOptionCounts('hex', [...rule].map(Number)).map((c) => Math.max(1, c)), [rule]);
  const [text, setText] = useState('');
  const [found, setFound] = useState<{ combo: string; x: Packed } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ready = text.length === counts.length && [...text].every((d, i) => Number(d) < counts[i]);
  useEffect(() => {
    if (!ready) { setFound(null); setError(null); return; }
    let live = true;
    lookUp(base, rule, text, counts).then((x) => { if (live) { setFound({ combo: text, x }); setError(null); } }, (e: unknown) => { if (live) setError(e instanceof Error ? e.message : String(e)); });
    return () => { live = false; };
  }, [base, rule, text, ready, counts]);
  const x = found?.combo === text ? found.x : null, l = linksFor(base, rule, text);
  return (
    <div className="st-lookup" data-testid="st-lookup" data-rule={rule}>
      <label>Any combination of {rule}{' '}
        <input type="search" value={text} onChange={(e) => setText(e.target.value.replace(/[^0-9]/g, '').slice(0, counts.length))} placeholder={'0'.repeat(counts.length)} size={11} data-testid="st-lookup-combo" />
      </label>
      {text && !ready && <span className="bu-muted">{counts.length} digits{counts.every((c) => c === counts[0]) ? `, each 0 to ${counts[0] - 1}` : `, at most ${counts.map((c) => c - 1).join('')} digit by digit`}</span>}
      {error && <span className="bu-error">{error}</span>}
      {x && (
        <span className="st-lookup__found" data-testid="st-lookup-found" data-l0={x.L0 ?? ''} data-p={x.p ?? ''}>
          {x.L0 === null ? 'undecided' : `stable, L0 ${x.L0}, p ${x.p}`} · {x.crossings} crossings · corner-loops at levels {x.loopLevels.length ? x.loopLevels.join(', ') : 'none'} · catalogue {x.catalogue ?? '·'}, counts {x.verify === 'pass' ? 'checked' : x.verify === 'neighbour' ? 'pending' : x.verify ?? '·'} · lines always {x.always ?? '·'}, never {x.never ?? '·'}, depends {x.depends ?? '·'} ({x.dependsGrowing ?? '·'}) · infinite strands {x.infinite ?? '·'} · full to {x.commute}{x.failed ? ' · a check failed' : ''}
          {' '}<a href={l.depoke}>Depoke</a> <a href={l.climb}>Climb</a> <a href={l.buildup}>Build-up</a>
        </span>
      )}
    </div>
  );
}

export default function StabilityPage(): JSX.Element {
  const base = import.meta.env.BASE_URL;
  const [index, setIndex] = useState<StabilityIndex | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [f, setF] = useState<Filters>(readFilters);
  const [open, setOpen] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  useEffect(() => {
    const ac = new AbortController();
    loadIndex(base, ac.signal).then(setIndex, (e: unknown) => { if (!ac.signal.aborted) setError(e instanceof Error ? e.message : String(e)); });
    return () => ac.abort();
  }, [base]);
  useEffect(() => { writeFilters(f); setLimit(PAGE); }, [f]);
  const all = useMemo(() => (index ? readRows(index) : []), [index]);
  const rows = useMemo(() => shownRows(all, f), [all, f]);
  const set = (g: Partial<Filters>): void => setF((x) => ({ ...x, ...g }));
  const sortBy = (key: SortKey): void => setF((x) => (x.sort === key ? { ...x, desc: !x.desc } : { ...x, sort: key, desc: key === 'L0' || key === 'p' }));

  const sums = index?.rules.reduce((a, r) => ({ total: a.total + r.total, swept: a.swept + r.swept, stable: a.stable + r.outcomes.stable, unstable: a.unstable + r.outcomes.unstable, undecided: a.undecided + r.outcomes.undecided, loops: a.loops + r.cornerLoops, above: a.above + r.cornerLoopsAbove0 }), { total: 0, swept: 0, stable: 0, unstable: 0, undecided: 0, loops: 0, above: 0 });

  return (
    <div className="bu-page st-page">
      <header className="bu-head">
        <h1>Stability</h1>
      </header>
      {error && <p className="bu-error">{error}</p>}
      {!index && !error && <p>Loading…</p>}
      {index && sums && (
        <>
          <p className="st-total" data-testid="st-total" data-total={sums.total} data-swept={sums.swept} data-stable={sums.stable} data-unstable={sums.unstable} data-undecided={sums.undecided}>
            {nf(sums.swept)} of {nf(sums.total)} combinations swept: {nf(sums.stable)} stable, {nf(sums.unstable)} unstable, {nf(sums.undecided)} undecided. {nf(sums.loops)} have a corner-loop, {nf(sums.above)} of them above level 0.
          </p>
          <div className="st-table-box">
            <table className="st-rules" data-testid="st-rules">
              <thead>
                <tr><th>Rule</th><th>Combinations</th><th>Stable</th><th>Unstable</th><th>Undecided</th><th>(L0, p): combinations</th><th>Corner-loops: any level / above level 0 / in the repeating levels</th><th>Counts checked / pending</th><th>Infinite strands yes / no / open</th><th>Full checked</th><th>Checks failed</th><th>Rows listed</th></tr>
              </thead>
              <tbody>
                {index.rules.map((r) => (
                  <tr key={r.rule} data-testid="st-rule" data-rule={r.rule}>
                    <td className="mono"><button type="button" className="st-link" onClick={() => set({ rule: r.rule })}>{r.rule}</button></td>
                    <td>{nf(r.total)}{r.swept < r.total ? ` (${nf(r.swept)} swept)` : ''}</td>
                    <td>{nf(r.outcomes.stable)}</td>
                    <td className={r.outcomes.unstable ? 'is-flag' : ''}>{nf(r.outcomes.unstable)}</td>
                    <td className={r.outcomes.undecided ? 'is-flag' : ''}>{nf(r.outcomes.undecided)}{r.outcomes.undecided ? ` to level ${r.level}` : ''}</td>
                    <td className="st-periods">{Object.entries(r.periods).sort((a, b) => { const [x0, x1] = a[0].split(',').map(Number), [y0, y1] = b[0].split(',').map(Number); return x0 - y0 || x1 - y1; }).map(([k, n]) => `(${k.replace(',', ', ')}): ${nf(n)}`).join('  ')}</td>
                    <td data-testid="st-rule-loops" data-above={r.cornerLoopsAbove0}>{nf(r.cornerLoops)} / {nf(r.cornerLoopsAbove0)} / {nf(r.cornerLoopsInCycle)}</td>
                    <td>{nf(r.verify.pass)} / {nf(r.verify.neighbour)}</td>
                    <td>{nf(r.infinite.yes)} / {nf(r.infinite.no)} / {nf(r.infinite.open)}</td>
                    <td>{nf(r.commuteChecked)}{r.commuteEvery > 1 ? ` (every ${nf(r.commuteEvery)}th)` : ''}</td>
                    <td className={r.commuteFailed + r.orderDiffers + r.verify.fail ? 'is-flag' : ''}>{r.commuteFailed + r.orderDiffers + r.verify.fail}</td>
                    <td>{nf(r.listed)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <dl className="st-key">
            <dt>Reduced level</dt>
            <dd>The level&rsquo;s nine metatiles with pokes moved across edges (depoked) and whole corner circles taken off, until neither changes anything. Corner-loops are left in. Each level is built from the reduced level below.</dd>
            <dt>Stable (L0, p)</dt>
            <dd>Level L0 + p has the same crossings and pairing as level L0, so every level from L0 on repeats with period p. The next level is built from the crossings and pairing alone, so this holds for every later level.</dd>
            <dt>Undecided</dt>
            <dd>No level repeated up to the level cap, or a level passed the crossing cap. A row would be unstable only with a proof that the crossings grow without bound, and no such proof is checked yet.</dd>
            <dt>Corner-loop</dt>
            <dd>A poke that wraps round a vertex: two of the three metatiles there have the innermost corner arc and the third passes the strand through. Counted per configuration and level, never taken off. Level 0 is the tiles themselves; above it they are in the reduced metatiles, and in the repeating levels they come back for ever.</dd>
            <dt>Kept circles, facing turns</dt>
            <dd>Whole circuits the reduction leaves in because its condition fails elsewhere in the class: a circle round a vertex, or two turns facing each other across an edge. Counted beside the catalogue, not in it.</dd>
            <dt>Catalogue</dt>
            <dd>Circuits closing at levels 0 to L0, plus one class for each circuit closing over one period after it. Counts: checked means the tile counts were compared with those built level by level up to L0 + k·p, which proves them for every level; pending means some count depends on which neighbour lies across, so the classes stand and their counts wait.</dd>
            <dt>Always, never, depends</dt>
            <dd>Lines of the repeating levels that close on every chain of supertiles above, on none, or on some. In brackets: the depends lines that can reach a cycle with a growing step; the rest close in every regular tiling.</dd>
            <dt>Infinite strands</dt>
            <dd>yes: a line closes on no chain, or a cycle with a growing step and no hops exists. no: no cycle has a growing step, so every strand is a circuit in a regular tiling. open: the growing cycles all hop to a neighbour. Strands that cross the singular boundary are not covered.</dd>
            <dt>Full to</dt>
            <dd>The full metatiles of each level up to this one, reduced directly, equal the reduced levels built from below; −1 when not checked. Rule 01234568 is checked on a sample.</dd>
            <dt>Shown</dt>
            <dd>The proof obligations the row meets: repeat (level L0 + p equals level L0), orders (each level rebuilt in the other order of moves and one move at a time gives the same metatiles; full when the full metatiles were compared up to L0 + p), counts, strands. Grey ones are not met.</dd>
          </dl>
          {index.rules.filter((r) => r.packed).map((r) => <LookUp key={r.rule} rule={r.rule} base={base} />)}
          <div className="st-controls">
            <label>Rule{' '}
              <select value={f.rule} onChange={(e) => set({ rule: e.target.value })} data-testid="st-filter-rule">
                <option value="all">all</option>
                {index.rules.map((r) => <option key={r.rule} value={r.rule}>{r.rule}</option>)}
              </select>
            </label>
            <label>Outcome{' '}
              <select value={f.outcome} onChange={(e) => set({ outcome: e.target.value as Filters['outcome'] })} data-testid="st-filter-outcome">
                <option value="all">all</option>
                <option value="stable">stable</option>
                <option value="unstable">unstable</option>
                <option value="undecided">undecided</option>
              </select>
            </label>
            <label><input type="checkbox" checked={f.loops} onChange={(e) => set({ loops: e.target.checked })} data-testid="st-filter-loops" /> with corner-loops</label>
            <label><input type="checkbox" checked={f.flagged} onChange={(e) => set({ flagged: e.target.checked })} data-testid="st-filter-flagged" /> a check failed</label>
            <label>Combination{' '}
              <input type="search" value={f.text} onChange={(e) => set({ text: e.target.value.replace(/[^0-9]/g, '') })} placeholder="digits" size={10} data-testid="st-filter-combo" />
            </label>
            <span data-testid="st-shown" data-count={rows.length}>{nf(rows.length)} rows</span>
          </div>
          <div className="st-table-box">
            <table className="st-table" data-testid="st-table" data-sort={f.sort} data-desc={f.desc}>
              <thead>
                <tr>
                  {COLUMNS.map((c) => (
                    <th key={c.key} scope="col" title={c.title} aria-sort={f.sort === c.key ? (f.desc ? 'descending' : 'ascending') : 'none'}>
                      <button type="button" onClick={() => sortBy(c.key)} data-testid={`st-sort-${c.key}`}>{c.label}{f.sort === c.key ? (f.desc ? ' ▾' : ' ▴') : ''}</button>
                    </th>
                  ))}
                  <th scope="col" title="Which proof obligations of FORMAL.md §6 the row meets">Shown</th>
                  <th scope="col">Open in</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, limit).map((r) => {
                  const key = `${r.rule}.${r.combo}`, l = linksFor(base, r.rule, r.combo);
                  return (
                    <Fragment key={key}>
                      <tr className={`st-row is-${r.outcome}${r.checks ? ' is-failed' : ''}`} data-testid="st-row" data-rule={r.rule} data-combo={r.combo} data-outcome={r.outcome} data-l0={r.L0 ?? ''} data-p={r.p ?? ''}>
                        <td className="mono">{r.rule}</td>
                        <td className="mono"><button type="button" className="st-link" onClick={() => setOpen(open === key ? null : key)} aria-expanded={open === key} data-testid="st-open">{r.combo}</button></td>
                        <td>{r.outcome}{r.outcome === 'undecided' ? ` to ${r.levels - 1}` : ''}{r.checks && <span className="st-badge" data-testid="st-checks">{r.checks}</span>}</td>
                        <td>{r.L0 ?? '·'}</td>
                        <td>{r.p ?? '·'}</td>
                        <td>{nf(r.crossings)}</td>
                        <td className={r.cornerLoops ? 'is-loop' : ''}>{r.cornerLoops}</td>
                        <td className={r.loopsAbove0 ? 'is-loop' : ''}>{r.loopsAbove0}</td>
                        <td>{r.keptCircles}</td>
                        <td>{r.facingTurns}</td>
                        <td>{r.catalogue ?? '·'}</td>
                        <td className={r.verify === 'fail' ? 'is-bad' : ''}>{r.verify ? VERIFY[r.verify] : '·'}</td>
                        <td>{r.always ?? '·'}</td>
                        <td>{r.never ?? '·'}</td>
                        <td>{r.depends ?? '·'}{r.depends ? ` (${r.dependsGrowing})` : ''}</td>
                        <td>{r.infinite ?? '·'}</td>
                        <td>{r.commute}</td>
                        <td className="st-obl" data-testid="st-obligations">
                          <span className={r.outcome === 'stable' ? 'is-met' : 'is-open'} title="5: level L0 + p equals level L0">repeat</span>
                          <span className={r.checks ? 'is-bad' : 'is-met'} title={`6: rebuilt in other orders to level ${r.guardsTo}; full metatiles reduced to level ${r.commute}`}>orders{r.L0 !== null && r.commute >= r.L0 + r.p! ? ', full' : ''}</span>
                          <span className={r.verify === 'pass' ? 'is-met' : 'is-open'} title="7: catalogue counts checked">counts</span>
                          <span className={r.infinite && r.infinite !== 'open' ? 'is-met' : 'is-open'} title="9 to 11: fates with carried and growing edges">strands</span>
                        </td>
                        <td className="st-links">
                          <a href={l.depoke} data-testid="st-link-depoke">Depoke</a>
                          <a href={l.climb} data-testid="st-link-climb">Climb</a>
                          <a href={l.buildup} data-testid="st-link-buildup">Build-up</a>
                        </td>
                      </tr>
                      {open === key && (
                        <tr className="st-detail"><td colSpan={COLUMNS.length + 1}><Levels row={r} base={base} /></td></tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          {rows.length > limit && <button type="button" className="st-more" onClick={() => setLimit((n) => n + PAGE)} data-testid="st-more">Show {nf(Math.min(PAGE, rows.length - limit))} more of {nf(rows.length - limit)}</button>}
        </>
      )}
    </div>
  );
}
