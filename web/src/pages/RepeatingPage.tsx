/**
 * Repeating metatiles: every hexagon combination on the Classifications page
 * whose nine metatiles settle into a period (`repeating/classify.ts`), read
 * from the sweep's precomputed results (`repeating/data.ts`), under either
 * comparison (same pairings, or the same up to a reflection), each row with links to the
 * Meta Explorer, the Explorer and Strong harmonics on that combination.
 */
import { useEffect, useMemo, useState } from 'react';
import { HEX_TYPES, type HexType } from '../core';
import { backToTiles, digitsByType, loadRepeating, someBack, type RepeatingData, type RepeatingRow, type SettledData } from './repeating/data';
import { explorerComboHref } from './shapes/explorerLink';
import { hexCorners, strandColor } from './strongHarmonics/edgeSummary';
import { Metatile, TypeIcon } from './strongHarmonics/SupertilePicture';
import '../styles/buildup.css';
import '../styles/supertile-picture.css';
import '../styles/repeating.css';

/** The Explorer opens on a rooted patch of this type at this level. */
const EXPLORER_ROOT = 'Delta';
const EXPLORER_LEVEL = 4;

type Cmp = 'same' | 'mirror';
type Only = 'all' | 'some' | 'back';

export function metaHref(base: string, rule: string, combo: string): string {
  return `${base}meta.html?${new URLSearchParams({ rule, combo })}`;
}

export function strongHref(base: string, rule: string, combo: string): string {
  return `${base}strong.html?${new URLSearchParams({ rule, combo })}`;
}

/**
 * A type's hexagon corners for a metatile at any level: the tile's own, so
 * that every level is drawn in the tile's hand and equal pairings look equal
 * (each supertile level is mirrored against the one below).
 */
const cornersCache = new Map<HexType, ReturnType<typeof hexCorners>>();
export function cornersAt(T: HexType, _level: number): ReturnType<typeof hexCorners> {
  let c = cornersCache.get(T);
  if (!c) cornersCache.set(T, (c = hexCorners(T, 0)));
  return c;
}

function readState(): { cmp: Cmp; only: Only } {
  const q = new URLSearchParams(window.location.search);
  return { cmp: q.get('cmp') === 'mirror' ? 'mirror' : 'same', only: q.get('only') === 'back' ? 'back' : q.get('only') === 'some' ? 'some' : 'all' };
}

function Thumbs({ row, v }: { row: RepeatingRow; v: SettledData }): JSX.Element {
  const shown = [...new Set([0, ...Array.from({ length: v.p }, (_, k) => v.from + k)])];
  return (
    <div className="rp-thumbs">
      {shown.map((L) => {
        const lv = row.levels![L];
        return (
          <div key={L} className={`rp-thumbs__level${L === 0 ? ' is-tiles' : ''}`} data-testid="rp-thumb-level" data-level={L}>
            <span className="rp-thumbs__label">L{L}</span>
            {lv.types.map((t, i) => (
              <Metatile
                key={HEX_TYPES[i]}
                T={HEX_TYPES[i]}
                k={L}
                corners={cornersAt(HEX_TYPES[i], L)}
                perEdge={t.perEdge}
                lines={t.lines.map((l, n) => ({ from: { j: l[0], i: l[1] }, to: { j: l[2], i: l[3] }, color: strandColor(n) }))}
              />
            ))}
          </div>
        );
      })}
    </div>
  );
}

function Toggle<T extends string>({ value, options, onChange, testid }: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; testid: string }): JSX.Element {
  return (
    <div className="rp-toggle" role="group" data-testid={testid}>
      {options.map(([v, label]) => (
        <button key={v} type="button" className={v === value ? 'is-on' : ''} aria-pressed={v === value} onClick={() => onChange(v)} data-testid={`${testid}-${v}`}>{label}</button>
      ))}
    </div>
  );
}

export default function RepeatingPage(): JSX.Element {
  const base = import.meta.env.BASE_URL;
  const [data, setData] = useState<RepeatingData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [{ cmp, only }, setView] = useState(readState);
  useEffect(() => {
    const ac = new AbortController();
    loadRepeating(base, ac.signal).then(setData, (e: unknown) => { if (!ac.signal.aborted) setError(e instanceof Error ? e.message : String(e)); });
    return () => ac.abort();
  }, [base]);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (cmp === 'mirror') q.set('cmp', 'mirror'); else q.delete('cmp');
    if (only !== 'all') q.set('only', only); else q.delete('only');
    const s = q.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${s ? `?${s}` : ''}`);
  }, [cmp, only]);

  const all = useMemo(() => data?.rules.flatMap((r) => r.rows.map((x) => ({ rule: r.rule, ...x }))) ?? [], [data]);
  const count = (f: (x: RepeatingRow) => boolean) => all.filter(f).length;
  const rows = all.filter((x) => x[cmp] && (only === 'all' || (only === 'back' ? backToTiles(x[cmp]) : someBack(x[cmp]))));

  return (
    <div className="bu-page rp-page">
      <header className="bu-head">
        <h1>Repeating metatiles</h1>
      </header>
      {error && <p className="bu-error">{error}</p>}
      {!data && !error && <p>Loading…</p>}
      {data && (
        <>
          <dl className="rp-counts" data-testid="rp-count" data-total={all.length} data-same={count((x) => !!x.same)} data-same-back={count((x) => backToTiles(x.same))} data-same-some={count((x) => someBack(x.same))} data-mirror={count((x) => !!x.mirror)} data-mirror-back={count((x) => backToTiles(x.mirror))} data-mirror-some={count((x) => someBack(x.mirror))} data-mirror-only={count((x) => !!x.mirror && !x.same)} data-mirror-shorter={count((x) => !!x.mirror && !!x.same && x.mirror.p < x.same.p)}>
            <dt>Same pairings</dt>
            <dd>{count((x) => !!x.same)} of {all.length} combinations settle · {count((x) => someBack(x.same))} with some types back to their tiles · {count((x) => backToTiles(x.same))} with all nine</dd>
            <dt>Up to reflection</dt>
            <dd>{count((x) => !!x.mirror)} settle · {count((x) => someBack(x.mirror))} with some types back to their tiles · {count((x) => backToTiles(x.mirror))} with all nine · {count((x) => !!x.mirror && !x.same)} only up to reflection · {count((x) => !!x.mirror && !!x.same && x.mirror.p < x.same.p)} with a shorter period up to reflection</dd>
          </dl>
          <ul className="rp-rules">
            {data.rules.map((r) => (
              <li key={r.rule} data-testid={`rp-rule-${r.rule}`} data-same={r.rows.filter((x) => x.same).length} data-mirror={r.rows.filter((x) => x.mirror).length} data-total={r.total}>
                <span className="mono">{r.rule}</span>: {r.rows.filter((x) => x.same).length} same, {r.rows.filter((x) => x.mirror).length} up to reflection, of {r.total}
              </li>
            ))}
          </ul>
          <ul className="rp-key">
            <li>Period p, periodic from n: at every level from n on, each type&rsquo;s metatile matches the one p levels up. Checked to: the deepest level built, at least n + {data.spans}p.</li>
            <li>Same pairings: the same number of crossings on each edge, joined in the same pairs.</li>
            <li>Up to reflection: the same lines after one of the hexagon&rsquo;s six reflections, or as they are.</li>
            <li>Proved: the borders of all nine types at level n equal those at level n + p. Each level is built from the one below alone, so every later level repeats. Otherwise the period is only checked to the level shown.</li>
            <li>Entry: per type, the first level from which its metatile matches the one p levels up. The largest Entry is n.</li>
            <li>Back to tile: per type, 0 if its tile is part of the cycle (Entry 0); otherwise the first level from n to n + p − 1 whose metatile matches its tile; · if none does. All nine: every type comes back.</li>
            <li>Metatiles are drawn in the tile&rsquo;s hand at every level, though each supertile level is the mirror image of the one below. The digits of a combination are labelled with the type each one sets.</li>
          </ul>
          <div className="rp-controls">
            <Toggle value={cmp} onChange={(v) => setView((s) => ({ ...s, cmp: v }))} testid="rp-cmp" options={[['same', 'Same pairings'], ['mirror', 'Up to reflection']]} />
            <Toggle value={only} onChange={(v) => setView((s) => ({ ...s, only: v }))} testid="rp-only" options={[['all', 'All'], ['some', 'Some types back to tiles'], ['back', 'All nine back to tiles']]} />
            <span data-testid="rp-shown" data-count={rows.length}>{rows.length} rows</span>
          </div>
          <div className="rp-table-box">
            <table className="rp-table" data-testid="rp-table" data-cmp={cmp} data-only={only}>
              <thead>
                <tr>
                  <th scope="col">Rule</th>
                  <th scope="col">Combination</th>
                  <th scope="col">p</th>
                  <th scope="col">Periodic from</th>
                  <th scope="col">Checked to</th>
                  <th scope="col">Proved</th>
                  <th scope="col">
                    Entry
                    <span className="rp-strip rp-strip--head">{HEX_TYPES.map((T) => <TypeIcon key={T} type={T} size={14} />)}</span>
                  </th>
                  <th scope="col">
                    Back to tile
                    <span className="rp-strip rp-strip--head">{HEX_TYPES.map((T) => <TypeIcon key={T} type={T} size={14} />)}</span>
                  </th>
                  <th scope="col" className="rp-thumb-head">
                    Metatiles: L0, then levels n to n + p − 1
                    <span className="rp-thumb-types">{HEX_TYPES.map((T) => <TypeIcon key={T} type={T} size={14} />)}</span>
                  </th>
                  <th scope="col">Open in</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((x) => {
                  const v = x[cmp]!;
                  const back = backToTiles(v);
                  return (
                    <tr key={`${x.rule}.${x.combo}`} data-testid="rp-row" data-rule={x.rule} data-combo={x.combo} data-p={v.p} data-from={v.from} data-proved={v.proved} data-back={back} data-mirror-only={cmp === 'mirror' && !x.same}>
                      <td className="mono">{x.rule}</td>
                      <td className="mono">
                        <span className="rp-digits" data-testid="rp-digits" aria-label={x.combo}>
                          {digitsByType(x.combo).map((d) => (
                            <span key={d.type} className="rp-digit" title={`${d.type}: option ${d.digit}`} data-type={d.type}>
                              <TypeIcon type={d.type as HexType} size={12} />
                              <span>{d.digit}</span>
                            </span>
                          ))}
                        </span>
                        {cmp === 'mirror' && !x.same && <span className="rp-badge is-mirror">only up to reflection</span>}
                      </td>
                      <td>{v.p}</td>
                      <td>{v.from}</td>
                      <td>{x.checked}</td>
                      <td data-testid="rp-proved">{v.proved ? 'yes' : `no: holds to level ${x.checked}`}</td>
                      <td>
                        <span className="rp-strip" data-testid="rp-entry" data-entry={v.entry.join(',')}>
                          {v.entry.map((e, i) => <span key={HEX_TYPES[i]} className={e === 0 ? 'is-zero' : ''} title={`${HEX_TYPES[i]}: L${e}`}>{e}</span>)}
                        </span>
                      </td>
                      <td>
                        <span className="rp-strip" data-testid="rp-back-strip" data-back={v.back.map((b) => b ?? '').join(',')}>
                          {v.back.map((b, i) => <span key={HEX_TYPES[i]} className={b === null ? 'is-none' : 'is-zero'} title={b === null ? `${HEX_TYPES[i]}: never` : `${HEX_TYPES[i]}: L${b}`}>{b ?? '·'}</span>)}
                        </span>
                        {back && <span className="rp-badge is-back" data-testid="rp-back">all nine</span>}
                      </td>
                      <td>{x.levels && <Thumbs row={x} v={v} />}</td>
                      <td className="rp-links">
                        <a href={metaHref(base, x.rule, x.combo)} data-testid="rp-link-meta">Meta Explorer</a>
                        <a href={explorerComboHref(base, { family: 'hex', subset: [...x.rule].map(Number), combo: x.combo, root: EXPLORER_ROOT, level: EXPLORER_LEVEL })} data-testid="rp-link-explorer">Explorer</a>
                        <a href={strongHref(base, x.rule, x.combo)} data-testid="rp-link-strong">Strong harmonics</a>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
