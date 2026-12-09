/**
 * Families: every combination of 023468 with its families (chains and
 * nuggets, `docs/FOUNDATIONS.md`), what is known of each, and the kinds of
 * circuit across all combinations. Reads the family count of every
 * combination (`foundations/hex-<rule>/families.json`), what is known
 * (`families/hex-<rule>-status.json`, `families/status.ts`), each family's
 * kind (`families/hex-<rule>-kinds.json`, `circuit-classes/families-kinds.ts`)
 * and, for a combination opened, its Foundations file. The address holds the
 * view and what is open in it.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ComboPicker } from './shapes/ComboPicker';
import { createDrawClient } from './foundations/drawings';
import { foundationsDir, loadCombo, nf, RULE } from './foundations/data';
import type { PageCombo } from './foundations/pageData';
import { OVERVIEW, readAddress, writeAddress, type Address } from './families/address';
import type { CountsFile } from './families/catalogue';
import { ComboFamilies } from './families/ComboFamilies';
import { combosPerKind, groupKinds, type KindsData } from './families/kinds';
import { Kinds } from './families/Kinds';
import { Overview } from './families/Overview';
import { comboStatus, readStatus, statusText, type StatusFile } from './families/status';
import '../styles/shapes.css';
import '../styles/foundations.css';
import '../styles/families.css';

const dataDir = (base: string): string => `${base.endsWith('/') ? base : `${base}/`}data/families/`;

async function getJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal, cache: 'no-cache' });
  if (!res.ok) throw new Error(`${url}: the server answered ${res.status}`);
  return (await res.json()) as T;
}

const here = (): string => (typeof location === 'undefined' ? '' : location.search);

export default function FamiliesPage(props: { forceSync?: boolean }): JSX.Element {
  const base = import.meta.env.BASE_URL;
  const [address, setAddress] = useState<Address>(() => readAddress(here()));
  const [counts, setCounts] = useState<CountsFile | null>(null);
  const [status, setStatus] = useState<StatusFile | null>(null);
  const [kinds, setKinds] = useState<KindsData | null>(null);
  const [combo, setCombo] = useState<PageCombo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [otherRule, setOtherRule] = useState<string | null>(null);
  const [comboError, setComboError] = useState<{ combo: string; text: string } | null>(null);
  const client = useRef(createDrawClient({ forceSync: props.forceSync }));
  useEffect(() => () => client.current.dispose(), []);

  useEffect(() => {
    const ac = new AbortController();
    const fail = (e: unknown): void => {
      if (!ac.signal.aborted) setError(e instanceof Error ? e.message : String(e));
    };
    getJson<CountsFile>(`${foundationsDir(base)}families.json`, ac.signal).then(setCounts, fail);
    getJson<unknown>(`${dataDir(base)}hex-${RULE}-status.json`, ac.signal).then((x) => setStatus(readStatus(x)), fail);
    getJson<KindsData>(`${dataDir(base)}hex-${RULE}-kinds.json`, ac.signal).then(setKinds, fail);
    return () => ac.abort();
  }, [base]);

  // the address follows what is shown; going to another view is a step back can undo
  const go = useCallback((a: Address, push = true) => {
    setAddress(a);
    const url = `${location.pathname}${writeAddress(a)}`;
    if (push) history.pushState(null, '', url);
    else history.replaceState(null, '', url);
  }, []);
  useEffect(() => {
    const back = (): void => setAddress(readAddress(here()));
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);

  const opened = address.view === 'combo' ? address.combo : null;
  useEffect(() => {
    if (!opened) return;
    const ac = new AbortController();
    loadCombo(base, opened, ac.signal)
      .then(setCombo)
      .catch((e: unknown) => !ac.signal.aborted && setComboError({ combo: opened, text: `No families for ${opened}: ${e instanceof Error ? e.message : String(e)}` }));
    return () => ac.abort();
  }, [base, opened]);

  const perKind = useMemo(() => (kinds ? combosPerKind(kinds) : new Map<number, number>()), [kinds]);
  const rows = counts?.rows ?? [];
  const totals = useMemo(() => {
    const sum = (k: 'families' | 'chains' | 'nuggets'): number => rows.reduce((a, r) => a + r[k], 0);
    return { families: sum('families'), chains: sum('chains'), nuggets: sum('nuggets'), flagged: rows.filter((r) => r.weak.length).length };
  }, [rows]);
  const states = useMemo(() => {
    if (!status) return [];
    const n = new Map<string, number>();
    for (const r of rows) {
      const t = statusText(comboStatus(status, r.combo));
      n.set(t, (n.get(t) ?? 0) + 1);
    }
    return [...n].sort((a, b) => b[1] - a[1]);
  }, [rows, status]);

  const openKind = (kind: number): void => {
    if (!kinds) return;
    const key = String(kind);
    go({ view: 'kinds', by: 'shape', kind: groupKinds(kinds, 'shape').some((g) => g.key === key) ? key : null });
  };
  const shown = combo && opened === combo.combo ? combo : null;
  const openError = opened && comboError?.combo === opened ? comboError.text : null;
  const pickerCombo = opened ?? '140000001';

  return (
    <div className="fd-page fm-page" data-testid="families-page">
      <header className="fd-intro">
        <h1>Families</h1>
        <a href={`${base}circuits-gallery.html`} data-testid="fm-gallery">Circuits gallery</a>
        <ComboPicker
          key={pickerCombo}
          busy={false}
          levels="none"
          verb="Open"
          count={false}
          initialRule={RULE}
          initialCombo={pickerCombo}
          onAdd={(c) => {
            setOtherRule(c.subset.join('') === RULE ? null : c.subset.join(''));
            if (c.subset.join('') === RULE) go({ view: 'combo', combo: c.combo, family: null });
          }}
        />
        {otherRule ? (
          <p className="fd-muted" data-testid="fm-other-rule">
            Rule {otherRule} has no families here; only {RULE}.
          </p>
        ) : null}
        {counts ? (
          <dl className="fd-keys fm-totals" data-testid="fm-totals">
            <div>
              <dt>Combinations</dt>
              <dd>{nf(rows.length)}</dd>
            </div>
            <div>
              <dt title="two circuit words closing in one place are read as one, so these are floors">Families found by the level-9 sweep</dt>
              <dd data-testid="fm-total-families">{nf(totals.families)}</dd>
            </div>
            <div>
              <dt>Chains / nuggets</dt>
              <dd>
                {nf(totals.chains)} / {nf(totals.nuggets)}
              </dd>
            </div>
            <div>
              <dt>Rings</dt>
              <dd data-testid="fm-total-rings">{kinds ? nf(kinds.kinds.length) : '…'}</dd>
            </div>
            <div>
              <dt>Flagged</dt>
              <dd>{totals.flagged}</dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd className="fm-states">
                {states.map(([t, n]) => (
                  <span key={t} className={`fm-state fm-state-${t.split(' ')[0]}`}>
                    {t} ×{n}
                  </span>
                ))}
              </dd>
            </div>
          </dl>
        ) : null}
        <div className="fd-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={address.view === 'combos'} onClick={() => go(OVERVIEW)} data-testid="fm-tab-combos">
            Combinations
          </button>
          {opened ? (
            <button type="button" role="tab" aria-selected className="fd-digits" data-testid="fm-tab-combo">
              {opened}
            </button>
          ) : null}
          <button type="button" role="tab" aria-selected={address.view === 'kinds'} onClick={() => go({ view: 'kinds', by: 'shape', kind: null })} data-testid="fm-tab-kinds">
            Across combinations
          </button>
        </div>
      </header>
      {error || openError ? (
        <p className="fd-muted fm-error" data-testid="fm-error">
          {error ?? openError}
        </p>
      ) : null}
      {!counts || !status ? (
        error ? null : <p className="fd-muted">Loading…</p>
      ) : address.view === 'combos' ? (
        <Overview
          rows={rows}
          status={status}
          sort={{ key: address.sort, desc: address.desc }}
          filters={address.filters}
          onSort={(s) => go({ ...address, sort: s.key, desc: s.desc }, false)}
          onFilters={(f) => go({ ...address, filters: f }, false)}
          onOpen={(c) => go({ view: 'combo', combo: c, family: null })}
        />
      ) : address.view === 'combo' ? (
        shown ? (
          <ComboFamilies
            data={shown}
            row={rows.find((r) => r.combo === shown.combo)}
            kinds={kinds}
            combosOfKind={perKind}
            status={status}
            client={client.current}
            family={address.family}
            onFamily={(id) => go({ ...address, family: id }, false)}
            onKind={openKind}
          />
        ) : openError ? null : (
          <p className="fd-muted">Loading {opened}…</p>
        )
      ) : kinds ? (
        <Kinds
          data={kinds}
          rows={rows}
          by={address.by}
          open={address.kind}
          status={status}
          onBy={(by) => go({ view: 'kinds', by, kind: null }, false)}
          onOpen={(key) => go({ ...address, kind: key }, false)}
          onFamily={(c, id) => go({ view: 'combo', combo: c, family: id })}
        />
      ) : (
        <p className="fd-muted">Loading…</p>
      )}
    </div>
  );
}
