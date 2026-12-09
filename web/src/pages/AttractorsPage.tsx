/**
 * Attractors: the cycles that the reduced metatiles of every hexagon
 * combination fall into (`circuit-classes/attractor-index.ts`), each with
 * its metatiles, the combinations that reach it, its circuits and the
 * fates of its lines (`attractor-inventory.ts`). A combination typed in is
 * looked up and its levels up to the cycle are built here.
 */
import { useEffect, useMemo, useState } from 'react';
import { HEX_TYPES } from '../core';
import { LevelGrid, type GridMarks, type GridTile } from '../components/hierarchy/LevelGrid';
import { attractorOf, stateKey } from '../lib/hierarchy/attractor';
import { DepokedLevels } from '../lib/hierarchy/depoke';
import { groupClasses, linesOf, loadIndex, loadInventory, lookUp, parseQuery, stateOfKey, type Attractor, type AttractorIndex, type FateKind, type Inventory, type Kind } from './attractors/data';
import '../styles/buildup.css';
import '../styles/stability.css';
import '../styles/attractors.css';

const nf = (n: number): string => n.toLocaleString('en');
const KIND: Readonly<Record<Kind, string>> = { inside: 'inside a supertile', joins: 'closed by joins', turns: 'turns across an edge', corners: 'corner circle' };
const FATE: Readonly<Record<FateKind, string>> = { always: 'closes on every chain', never: 'closes on no chain', depends: 'depends on the chain' };

/** Per-level growth from the ratio over one period. */
const perLevel = (ratio: number | null, p: number): string => (ratio === null ? '·' : (ratio ** (1 / p)).toFixed(4));

function tileOf(key: string): (type: string) => GridTile {
  const s = stateOfKey(key);
  return (T) => {
    const b = s[T as (typeof HEX_TYPES)[number]];
    return { perEdge: b.perEdge, lines: linesOf(b) };
  };
}

function Card({ a, inv, rules, open }: { a: Attractor; inv: Inventory | undefined; rules: readonly string[]; open: boolean }): JSX.Element {
  const [byFate, setByFate] = useState(false);
  const [repAt, setRepAt] = useState(0);
  const [showLines, setShowLines] = useState(false);
  const tiles = useMemo(() => a.states.map((s) => tileOf(s.key)), [a]);
  const rep = inv?.reps[repAt];
  const groups = useMemo(() => (inv ? groupClasses(inv, rep) : []), [inv, rep]);
  /** By state and type: line indices with each fate. */
  const fates = useMemo(() => {
    const m = new Map<string, Map<FateKind, Set<number>>>();
    const at = new Map<string, number>();
    for (const l of inv?.lines ?? []) {
      const k = `${l.state}|${l.type}`, i = at.get(k) ?? 0;
      at.set(k, i + 1);
      let f = m.get(k);
      if (!f) m.set(k, (f = new Map()));
      let set = f.get(l.fate);
      if (!set) f.set(l.fate, (set = new Set()));
      set.add(i);
    }
    return m;
  }, [inv]);
  const marks = (T: string, k: number): GridMarks | undefined => {
    if (!byFate) return undefined;
    const f = fates.get(`${k}|${T}`);
    return { lit: f?.get('always') ?? new Set(), below: f?.get('never') ?? new Set() };
  };
  const fateCount = (k: number, f: FateKind): number => inv?.lines.filter((l) => l.state === k && l.fate === f).length ?? 0;
  const L0s = (rule: string): string => Object.entries(a.rules[rule]?.L0 ?? {}).sort((x, y) => Number(x[0]) - Number(y[0])).map(([l, n]) => `${l}: ${nf(n)}`).join(', ');
  return (
    <details className="at-card" id={`a${a.n}`} open={open} data-testid="at-card" data-n={a.n} data-p={a.p} data-total={a.total}>
      <summary>
        <h2>#{a.n}</h2>
        <span className="mono bu-muted">{a.id}</span>
        <span>p {a.p}</span>
        <span>crossings {a.states.map((s) => s.crossings).join(' ↔ ')}</span>
        <span>{nf(a.total)} combinations</span>
      </summary>
      <div className="at-body">
        <div className="at-controls">
          <label><input type="checkbox" checked={byFate} onChange={(e) => setByFate(e.target.checked)} data-testid="at-by-fate" /> colour lines by fate</label>
          {byFate && <span className="at-legend"><span className="at-key is-always">closes on every chain</span> <span className="at-key is-never">closes on no chain</span> <span className="at-key">depends</span></span>}
          {inv && inv.classes.length > 0 && <a href={`${import.meta.env.BASE_URL}circuits-gallery.html#a${a.n}`} data-testid="at-gallery">Its {inv.classes.length} circuits drawn</a>}
        </div>
        <LevelGrid
          testid="at-grid"
          types={HEX_TYPES}
          levels={a.states.map((_, k) => k)}
          tile={(T, k) => tiles[k](T)}
          marks={marks}
          head={(k) => <span>state {k}<small>{a.states[k].crossings} crossings</small></span>}
          rowLabel={(T) => T}
          size={a.states.some((s) => s.crossings > 70) ? 150 : 120}
        />
        <div className="st-table-box">
          <table className="st-rules" data-testid="at-rules">
            <thead><tr><th>Rule</th><th>Combinations</th><th>By phase (state 0 at even levels / odd)</th><th>L0: combinations</th><th>First</th></tr></thead>
            <tbody>
              {rules.filter((r) => a.rules[r]).map((r) => {
                const t = a.rules[r];
                return (
                  <tr key={r} data-testid="at-rule" data-rule={r} data-count={t.n}>
                    <td className="mono">{r}</td>
                    <td>{nf(t.n)}</td>
                    <td>{a.p === 1 ? '·' : t.phase.map(nf).join(' / ')}</td>
                    <td className="st-periods">{L0s(r)}</td>
                    <td className="mono">{t.first}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {inv && (
          <>
            <h3>Circuits over one period: {inv.classes.length}</h3>
            {inv.classes.length > 0 && (
              <>
                <label className="at-rep">Counts in{' '}
                  <select value={repAt} onChange={(e) => setRepAt(Number(e.target.value))} data-testid="at-rep">
                    {inv.reps.map((r, i) => <option key={i} value={i}>{r.rule}·{r.combo} (L0 {r.L0})</option>)}
                  </select>
                  {rep && <span className="bu-muted"> counts {rep.verify === 'pass' ? 'checked against the levels built' : rep.verify}</span>}
                </label>
                <div className="st-table-box">
                  <table className="st-levels" data-testid="at-circuits" data-rep={rep ? `${rep.rule}.${rep.combo}` : ''}>
                    <thead><tr><th>Closes</th><th>Kind</th><th>Classes</th><th>Tiles, one period apart</th><th>Growth per level</th><th>Where</th></tr></thead>
                    <tbody>
                      {groups.map((g, i) => (
                        <tr key={i} data-testid="at-circuit" data-first={g.counts[0] ?? ''}>
                          <td className="at-nowrap">state {g.step} → {(g.step + 1) % a.p}</td>
                          <td>{KIND[g.kind]}</td>
                          <td>{g.members.length}</td>
                          <td className="st-tiles at-nowrap">{g.counts.slice(0, 4).join(', ')}, …</td>
                          <td>{perLevel(g.ratio, a.p)}</td>
                          <td className="st-tiles at-where">{[...new Set(g.members.map((m) => m.where || m.type))].join('; ')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
            <h3>Lines: {inv.lines.length} · infinite strands {inv.infinite}</h3>
            <div className="st-table-box">
            <table className="st-rules" data-testid="at-fates">
              <thead><tr><th>State</th><th>Close on every chain</th><th>On no chain</th><th>Depend on the chain</th><th>Of those, reach a growing cycle</th></tr></thead>
              <tbody>
                {a.states.map((_, k) => (
                  <tr key={k}>
                    <td>{k}</td>
                    <td>{fateCount(k, 'always')}</td>
                    <td>{fateCount(k, 'never')}</td>
                    <td>{fateCount(k, 'depends')}</td>
                    <td>{inv.lines.filter((l) => l.state === k && l.growing).length}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
            {inv.lines.length > 0 && <button type="button" className="st-more" onClick={() => setShowLines((x) => !x)} aria-expanded={showLines} data-testid="at-show-lines">{showLines ? 'Hide' : 'List'} the {inv.lines.length} lines</button>}
            {showLines && (
              <div className="st-table-box">
                <table className="st-levels" data-testid="at-lines" data-count={inv.lines.length}>
                  <thead><tr><th>State</th><th>Type</th><th>From side.crossing</th><th>To</th><th>Fate</th></tr></thead>
                  <tbody>
                    {inv.lines.map((l, i) => (
                      <tr key={i}>
                        <td>{l.state}</td>
                        <td>{l.type}</td>
                        <td className="mono">{l.from.join('.')}</td>
                        <td className="mono">{l.to.join('.')}</td>
                        <td>{FATE[l.fate]}{l.fate === 'always' ? ` within ${l.within}` : ''}{l.fate === 'depends' && l.growing ? ', reaches a growing cycle' : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </details>
  );
}

interface Found { readonly rule: string; readonly combo: string; readonly n: number | null; readonly L0: number | null; readonly phase: number | null }

function Transient({ found, a }: { found: Found; a: Attractor }): JSX.Element {
  const built = useMemo(() => {
    const stack = new DepokedLevels([...found.rule].map(Number), found.combo, { corners: 'circles' });
    for (let l = 0; !stack.repeat() && l <= 40; l++) stack.state(l);
    const at = attractorOf(stack);
    const top = at ? at.L0 + at.p : stack.built() - 1;
    const levels = Array.from({ length: top + 1 }, (_, l) => l);
    const keys = levels.map((l) => stateKey(stack.state(l)));
    return { at, levels, keys, tiles: keys.map(tileOf) };
  }, [found, a]);
  const which = (key: string): number => a.states.findIndex((s) => s.key === key);
  const crossings = (l: number): number => HEX_TYPES.reduce((s, T) => s + stateOfKey(built.keys[l])[T].mate.length, 0);
  return (
    <LevelGrid
      testid="at-transient"
      types={HEX_TYPES}
      levels={built.levels}
      tile={(T, l) => built.tiles[l](T)}
      head={(l) => {
        const k = which(built.keys[l]);
        return <span data-testid="at-transient-level" data-state={k}>level {l}<small>{crossings(l)} crossings{k >= 0 ? ` · state ${k}` : ''}</small></span>;
      }}
      marks={(_, l) => (which(built.keys[l]) >= 0 ? { ring: 'var(--accent)' } : undefined)}
      rowLabel={(T) => T}
      size={90}
    />
  );
}

function LookUpBox({ base, index, onShow }: { base: string; index: AttractorIndex; onShow: (n: number) => void }): JSX.Element {
  const [text, setText] = useState(() => new URLSearchParams(window.location.search).get('q') ?? '');
  const [found, setFound] = useState<Found | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const q = parseQuery(text);
    const url = new URL(window.location.href);
    if (text) url.searchParams.set('q', text); else url.searchParams.delete('q');
    window.history.replaceState(null, '', url);
    if (!q) { setFound(null); setError(text ? 'type a rule and a combination, as 023468·000100000' : null); return; }
    const r = index.rules.find((x) => x.rule === q.rule);
    if (!r) { setFound(null); setError(`rules: ${index.rules.map((x) => x.rule).join(', ')}`); return; }
    if (q.combo.length !== r.counts.length || [...q.combo].some((d, i) => !(Number(d) < r.counts[i]))) { setFound(null); setError(`${r.counts.length} digits, at most ${r.counts.map((c) => c - 1).join('')} digit by digit`); return; }
    let live = true;
    lookUp(base, index, q.rule, q.combo).then(([n, L0, phase]) => { if (live) { setFound({ ...q, n, L0, phase }); setError(null); } }, (e: unknown) => { if (live) setError(e instanceof Error ? e.message : String(e)); });
    return () => { live = false; };
  }, [base, index, text]);
  const a = found && found.n !== null ? index.attractors[found.n] : null;
  return (
    <section className="at-lookup" data-testid="at-lookup">
      <label>Rule·combination{' '}
        <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="023468·000100000" size={22} data-testid="at-lookup-input" />
      </label>
      {error && <span className="bu-muted" data-testid="at-lookup-error">{error}</span>}
      {found && (
        <p className="at-found" data-testid="at-found" data-n={found.n ?? ''} data-l0={found.L0 ?? ''} data-phase={found.phase ?? ''}>
          {a ? (
            <>
              <button type="button" className="st-link" onClick={() => onShow(a.n)} data-testid="at-found-link">#{a.n}</button>
              {' '}· p {a.p} · L0 {found.L0} · {a.p > 1 ? `state ${(found.phase ?? 0) % a.p} at even levels` : 'fixed'} · <a href={`${base}stability.html?${new URLSearchParams({ rule: found.rule, combo: found.combo })}`}>Stability</a>
            </>
          ) : 'its levels did not repeat'}
        </p>
      )}
      {found && a && <Transient found={found} a={a} />}
    </section>
  );
}

export default function AttractorsPage(): JSX.Element {
  const base = import.meta.env.BASE_URL;
  const [index, setIndex] = useState<AttractorIndex | null>(null);
  const [inventory, setInventory] = useState<Inventory[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(() => { const m = /^#a(\d+)$/.exec(window.location.hash); return m ? Number(m[1]) : null; });
  useEffect(() => {
    const ac = new AbortController();
    const fail = (e: unknown): void => { if (!ac.signal.aborted) setError(e instanceof Error ? e.message : String(e)); };
    loadIndex(base, ac.signal).then(setIndex, fail);
    loadInventory(base, ac.signal).then(setInventory, fail);
    return () => ac.abort();
  }, [base]);
  const show = (n: number): void => {
    setOpen(n);
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#a${n}`);
    requestAnimationFrame(() => document.getElementById(`a${n}`)?.scrollIntoView({ block: 'start' }));
  };
  const rules = index?.rules.map((r) => r.rule) ?? [];
  const total = index?.rules.reduce((s, r) => s + r.swept, 0) ?? 0;
  const inv = (n: number): Inventory | undefined => inventory?.find((x) => x.n === n);
  return (
    <div className="bu-page at-page">
      <header className="bu-head">
        <h1>Attractors</h1>
        <a href={`${base}stability.html`}>Stability</a>
        <a href={`${base}circuits-gallery.html`}>Circuits gallery</a>
      </header>
      {error && <p className="bu-error">{error}</p>}
      {!index && !error && <p>Loading…</p>}
      {index && (
        <>
          <p className="st-total" data-testid="at-total" data-attractors={index.attractors.length} data-combos={total}>
            {nf(total)} combinations, {index.attractors.length} attractors. The reduced metatiles of every combination repeat; the cycle they repeat is one of these, compared exactly (crossings per edge and pairing of all nine types).
          </p>
          <LookUpBox base={base} index={index} onShow={show} />
          <div className="st-table-box">
            <table className="st-rules" data-testid="at-summary">
              <thead>
                <tr><th>#</th><th>p</th><th>Crossings</th>{rules.map((r) => <th key={r} className="mono">{r}</th>)}<th>Circuits per period</th><th>Lines</th><th>Infinite strands</th><th>Growth per level</th></tr>
              </thead>
              <tbody>
                {index.attractors.map((a) => {
                  const x = inv(a.n);
                  const ratios = x?.reps[0]?.ratio.filter((r): r is number => r !== null) ?? [];
                  return (
                    <tr key={a.n} data-testid="at-row" data-n={a.n}>
                      <td><button type="button" className="st-link" onClick={() => show(a.n)} data-testid="at-open">#{a.n}</button></td>
                      <td>{a.p}</td>
                      <td>{a.states.map((s) => s.crossings).join(' ↔ ')}</td>
                      {rules.map((r) => <td key={r}>{a.rules[r] ? nf(a.rules[r].n) : ''}</td>)}
                      <td>{x?.classes.length ?? '·'}</td>
                      <td>{x?.lines.length ?? '·'}</td>
                      <td>{x?.infinite ?? '·'}</td>
                      <td>{ratios.length ? perLevel(Math.max(...ratios), a.p) : '·'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {index.attractors.map((a) => <Card key={`${a.n}-${open === a.n}`} a={a} inv={inv(a.n)} rules={rules} open={open === a.n} />)}
        </>
      )}
    </div>
  );
}
