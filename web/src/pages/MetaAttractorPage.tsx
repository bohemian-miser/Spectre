/**
 * Meta attractor: one of the 13 attractors (`attractors/data.ts`), the nine
 * metatiles of each of its states, one opened large as the Meta (depoke)
 * page opens a cell, and the Meta Explorer's canvas, depoked with the
 * corner circles off, on a combination that reaches it.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { HEX_TYPES, type HexType } from '../core';
import { loadIndex, loadInventory, stateOfKey, type AttractorIndex, type Inventory } from './attractors/data';
import { drawnOf } from './depoke/model';
import { EdgeInspector } from './depoke/EdgeInspector';
import { SideMark, TileSvg, sideAt } from './depoke/TileSvg';
import { TypeIcon } from './strongHarmonics/SupertilePicture';
import { MetaCanvas, ZoomToggles } from './metaExplorer/MetaCanvas';
import type { MetaView } from './metaExplorer/view/metaView';
import type { State } from './period/period';
import '../styles/levelGrid.css';
import '../styles/climb.css';
import '../styles/depoke.css';
import '../styles/metaAttractor.css';

/** The two attractors ATTRACTORS.md names. */
const NAMES: Readonly<Record<number, string>> = { 0: 'A', 1: 'B' };
const nf = (n: number): string => n.toLocaleString('en');
const nameOf = (n: number): string => `#${n}${NAMES[n] ? ` ${NAMES[n]}` : ''}`;

interface Pick { readonly a: number; readonly rule: string | null }

function readUrl(search: string): Pick & { plain: boolean; straight: boolean } {
  const q = new URLSearchParams(search);
  const a = Number(q.get('a') ?? '0');
  return { a: Number.isInteger(a) && a >= 0 ? a : 0, rule: q.get('rule'), plain: q.get('zoom') === 'plain', straight: q.get('lines') === 'straight' };
}

export default function MetaAttractorPage(): JSX.Element {
  const base = import.meta.env.BASE_URL;
  const first = useMemo(() => readUrl(window.location.search), []);
  const [index, setIndex] = useState<AttractorIndex | null>(null);
  const [inventory, setInventory] = useState<Inventory[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pick, setPick] = useState<Pick>({ a: first.a, rule: first.rule });
  const [plain, setPlain] = useState(first.plain);
  const [straight, setStraight] = useState(first.straight);
  const [follow, setFollow] = useState(false);
  const [focus, setFocus] = useState<{ type: HexType; k: number } | null>(null);
  const [side, setSide] = useState<number | null>(null);
  const [level, setLevel] = useState(0);
  const viewRef = useRef<MetaView | null>(null);

  useEffect(() => {
    const ac = new AbortController();
    const fail = (e: unknown): void => { if (!ac.signal.aborted) setError(e instanceof Error ? e.message : String(e)); };
    loadIndex(base, ac.signal).then(setIndex, fail);
    loadInventory(base, ac.signal).then(setInventory, fail);
    return () => ac.abort();
  }, [base]);

  // back and forward restore the attractor and rule picked
  useEffect(() => {
    const back = (): void => { const u = readUrl(window.location.search); setPick({ a: u.a, rule: u.rule }); };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);

  const attractor = index?.attractors[Math.min(pick.a, index.attractors.length - 1)] ?? null;
  const inv = attractor ? inventory?.find((x) => x.n === attractor.n) : undefined;
  const rep = inv ? inv.reps.find((r) => r.rule === pick.rule) ?? inv.reps[0] : undefined;
  const states = useMemo<readonly State[]>(() => attractor?.states.map((s) => stateOfKey(s.key)) ?? [], [attractor]);

  /** A new attractor or rule: a new history entry. */
  const go = (next: Pick): void => {
    setPick(next);
    const q = new URLSearchParams(window.location.search);
    q.set('a', String(next.a));
    if (next.rule) q.set('rule', next.rule); else q.delete('rule');
    window.history.pushState(null, '', `${window.location.pathname}?${q}`);
  };
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (attractor) q.set('a', String(attractor.n));
    if (rep) q.set('rule', rep.rule);
    if (plain) q.set('zoom', 'plain'); else q.delete('zoom');
    if (straight) q.set('lines', 'straight'); else q.delete('lines');
    window.history.replaceState(null, '', `${window.location.pathname}?${q}`);
  }, [attractor, rep, plain, straight]);
  useEffect(() => { setFocus(null); setSide(null); }, [attractor]);

  // the level in view, for the state it is in
  useEffect(() => {
    const id = window.setInterval(() => { const v = viewRef.current; if (v) setLevel(Math.max(0, Math.floor(v.shownLevel + 1e-7))); }, 250);
    return () => window.clearInterval(id);
  }, []);

  const p = attractor?.p ?? 1;
  const stateAtLevel = rep && level >= rep.L0 ? (level + rep.phase) % p : null;
  const focusState = focus ? states[focus.k] : undefined;

  return (
    <div className="cl-page ma-page">
      <div className="cl-top">
        <h1>Meta attractor</h1>
        {attractor ? <span className="cl-now" data-testid="ma-now">{nameOf(attractor.n)}{rep ? ` · ${rep.rule}·${rep.combo}` : ''}</span> : null}
      </div>
      {error ? <p className="cl-note is-warn" data-testid="ma-error">{error}</p> : null}
      {!index && !error ? <p className="cl-note">Loading…</p> : null}

      {index ? (
        <div className="ma-picks" role="group" aria-label="Attractor" data-testid="ma-picks">
          {index.attractors.map((a) => (
            <button key={a.n} type="button" className="ma-pick" data-testid="ma-pick" data-n={a.n} aria-pressed={attractor?.n === a.n} onClick={() => go({ a: a.n, rule: null })}>
              <b>{nameOf(a.n)}</b>
              <span>p {a.p}</span>
              <span>{a.states.map((s) => s.crossings).join(' ↔ ')} crossings</span>
              <span>{nf(a.total)} combinations</span>
            </button>
          ))}
        </div>
      ) : null}

      {attractor ? (
        <section className="ma-tiles" data-testid="ma-tiles" data-n={attractor.n} data-p={attractor.p}>
          <h2>{nameOf(attractor.n)}: metatiles</h2>
          {states.map((st, k) => (
            <div key={`${attractor.n}-${k}`} className="ma-state" data-testid="ma-state" data-k={k} data-crossings={attractor.states[k].crossings}>
              <span className="ma-state__head">state {k}<small>{attractor.states[k].crossings} crossings</small></span>
              <div className="ma-row">
                {HEX_TYPES.map((T) => {
                  const d = drawnOf(st[T]);
                  const on = focus?.type === T && focus.k === k;
                  return (
                    <button key={T} type="button" className="ma-tile" data-testid="ma-tile" data-type={T} data-k={k} data-lines={d.lows.length} aria-pressed={on} onClick={() => { setFocus(on ? null : { type: T, k }); setSide(null); }}>
                      <TileSvg tile={d} label={`${T}, state ${k}`} />
                      <span className="ma-tile__name"><TypeIcon type={T} size={12} />{T}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </section>
      ) : null}

      {attractor && focus && focusState ? (
        <section className="dp-focus" data-testid="ma-focus" data-type={focus.type} data-k={focus.k} data-lines={drawnOf(focusState[focus.type]).lows.length}>
          <div className="dp-focus__head">
            <b><TypeIcon type={focus.type} size={16} /> {focus.type}, state {focus.k} of {nameOf(attractor.n)}</b>
            <span className="cl-note" data-testid="ma-focus-count">{nf(drawnOf(focusState[focus.type]).lows.length)} lines</span>
            <button type="button" className="dp-close" data-testid="ma-focus-close" onClick={() => setFocus(null)}>Close</button>
          </div>
          <div className="dp-big ma-big">
            <TileSvg tile={drawnOf(focusState[focus.type])} label={`${focus.type}, state ${focus.k}`} onClick={(x, y) => { const j = sideAt(x, y); if (j !== null) setSide(j); }}>
              {side !== null ? <SideMark j={side} /> : null}
            </TileSvg>
          </div>
          <div className="cl-pathpick dp-sides" role="group" aria-label="Side to inspect">
            <span>Side</span>
            {[0, 1, 2, 3, 4, 5].map((j) => <button key={j} type="button" data-testid={`dp-side-${j}`} aria-pressed={side === j} onClick={() => setSide(side === j ? null : j)}>{j}</button>)}
          </div>
          {side !== null ? <EdgeInspector state={focusState} type={focus.type} side={side} /> : null}
        </section>
      ) : null}

      {attractor && inv && rep ? (
        <section className="dp-board ma-board" data-testid="ma-board" data-rule={rep.rule} data-combo={rep.combo} data-l0={rep.L0} data-phase={rep.phase}>
          <div className="cl-controls">
            <h2>Explorer</h2>
            <span className="cl-pair" role="group" aria-label="Rule">
              {inv.reps.map((r) => <button key={r.rule} type="button" data-testid="ma-rule" data-rule={r.rule} aria-pressed={r.rule === rep.rule} onClick={() => go({ a: attractor.n, rule: r.rule })}>{r.rule}</button>)}
            </span>
            <ZoomToggles plain={plain} straight={straight} onPlain={setPlain} onStraight={setStraight} />
            <button type="button" data-testid="ma-board-reset" onClick={() => viewRef.current?.reset()}>Reset view</button>
          </div>
          <div className="cl-controls">
            <span className="cl-note" data-testid="ma-combo">{rep.rule}·{rep.combo}</span>
            <span className="cl-note" data-testid="ma-from">in the cycle from level {rep.L0}</span>
            <span className="cl-note" data-testid="ma-level" data-level={level} data-state={stateAtLevel ?? ''}>level {level}: {stateAtLevel === null ? 'not in the cycle yet' : `state ${stateAtLevel}`}</span>
          </div>
          <MetaCanvas rule={rep.rule} combo={rep.combo} depoke corners plain={plain} straight={straight} follow={follow} onFollow={setFollow} viewRef={viewRef} className="dp-meta" />
        </section>
      ) : null}
    </div>
  );
}
