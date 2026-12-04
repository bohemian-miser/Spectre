/**
 * Breakdowns: the circuits found in every combination of a rule, sorted by
 * the symmetry of their turn word and then by the template of their breakdown
 * into repeated pieces (`breakdowns/template.ts`), as a tree. A family opens
 * to its circuits, each linked to the Repeats page and to hexturtle, and
 * each with its chain: the circuits it lifts to and the ones that lift to it
 * (`breakdowns/lift.ts`). Naming one combination adds a table of its
 * circuits by level and one of its chains
 * (`?combo=140000001&min=50&max=5000&order=combinations`).
 */
import { Fragment, createContext, useContext, useEffect, useMemo, useState } from 'react';
import { navHref, navItem, normalizeBase } from '../lib/siteNav';
import { EXPLORER_ROUTE, stateToHash } from '../lib/urlState';
import { DEFAULT_LINK_STATE, comboToMatchingIndices } from '../core';
import { DEPTH, circuitsOf, familiesOf, pathOf, type BreakdownData, type Circuit, type Family, type Order } from './breakdowns/data';
import { chainsOf, type Chain, type LiftData } from './breakdowns/liftData';
import { longestRepeatCut, symmetryLabel } from './breakdowns/template';
import { addressHref } from './repeats/addressMachine';
import { MACHINE_LABEL, hexmachineHref } from './repeats/machine';
import { hexturtleHref, programOf } from './repeats/program';
import { run } from './repeats/repeatsJob';
import '../styles/shapes.css';
import '../styles/breakdown-index.css';

const RULE = '023468';
const SUBSET = [...RULE].map(Number);

const base = (): string => import.meta.env.BASE_URL;

type ChainOf = (c: Circuit) => Chain | null;
/** The chain of a circuit; none until the lifts are loaded. */
const Chains = createContext<ChainOf>(() => null);

/** The Repeats page on a circuit, at the layer a template of `depth` is read from. */
function repeatsHref(c: Pick<Circuit, 'combo' | 'level' | 'tiles'>, depth: number): string {
  const q = new URLSearchParams({ rule: RULE, combo: c.combo, level: String(c.level), tiles: String(c.tiles), layer: String(depth + 1) });
  return `${navHref(navItem('repeats')!, base())}?${q}`;
}

/** The Explorer on the circuit's combination, at the level the circuit was found at. */
function explorerHref(c: Circuit): string {
  return `${normalizeBase(base())}${stateToHash({ ...DEFAULT_LINK_STATE, family: 'hex', level: c.level, subset: SUBSET, matching: comboToMatchingIndices('hex', SUBSET, c.combo) }, EXPLORER_ROUTE)}`;
}

/** The Harmonics page on the circuit, two levels up, where the next of its chain is built. */
function harmonicsHref(c: Circuit): string {
  const q = new URLSearchParams({ rule: RULE, combo: c.combo, level: String(Math.min(c.level + 2, 8)), c: `${c.level}-${c.tiles}` });
  return `${navHref(navItem('harmonics')!, base())}?${q}`;
}

/**
 * Opens the circuit's breakdown in hexturtle, or as a machine in hexmachine. A circuit whose word is in the
 * data is cut here; a longer one is found and cut by the Repeats worker, and
 * the tab opened at the click is sent on when it answers.
 */
function openHexturtle(c: Circuit, depth: number, hrefOf: (program: string) => string | null = hexturtleHref): void {
  const tab = window.open('', '_blank');
  if (!tab) return;
  const go = (program: string): void => { const href = hrefOf(program); if (href) tab.location.href = href; else tab.close(); };
  if (c.unit !== null) {
    go(longestRepeatCut(c.unit.repeat(c.symmetry.repeat))(depth));
    return;
  }
  tab.document.title = 'Cutting…';
  run({ type: 'open', choice: { subset: SUBSET, combo: c.combo, level: c.level }, length: c.tiles }, (r) => {
    if (r.type === 'opened') go(programOf(r.opened.analysis, Math.min(depth, r.opened.analysis.layers.length - 1)).text);
    else if (r.type === 'error') tab.close();
  });
}

/** Opens the circuit's address machine in hexmachine. The Repeats worker finds a tile of the circuit, and the tab opened at the click is sent on when it answers. */
function openAddress(c: Circuit): void {
  const tab = window.open('', '_blank');
  if (!tab) return;
  tab.document.title = 'Finding…';
  run({ type: 'find', choice: { subset: SUBSET, combo: c.combo, level: c.level }, length: c.tiles }, (r) => {
    if (r.type === 'found') addressHref(SUBSET, c.combo, r.hit, c.tiles).then((href) => { tab.location.href = href; }, () => tab.close());
    else if (r.type === 'error') tab.close();
  });
}

function Thumb(props: { circuit: Circuit | null }): JSX.Element {
  const c = props.circuit;
  const drawn = useMemo(() => (c && c.unit !== null ? pathOf(c.unit, c.symmetry.repeat) : null), [c]);
  if (!drawn) return <span className="bdx__thumb" />;
  const [x, y, w, h] = drawn.box;
  const pad = 0.04 * Math.max(w, h) + 0.3;
  return (
    <svg className="bdx__thumb" viewBox={`${x - pad} ${y - pad} ${w + 2 * pad} ${h + 2 * pad}`} role="img" aria-label={`${c!.combo}, ${c!.tiles} tiles`}>
      <path d={drawn.d} />
    </svg>
  );
}

/** A template: `main` and then each piece's sentence. */
function Template(props: { text: string }): JSX.Element {
  return (
    <span className="bdx__template">
      {props.text.split('\n').map((line, i) => <span key={i}>{line}</span>)}
    </span>
  );
}

/** A chain's circuits, smallest to largest: the circuit of the row in bold, the index's others linked to Repeats; `⇒` before one two levels up. */
function ChainOfCircuits(props: { combo: string; chain: Chain; at?: number; depth: number }): JSX.Element {
  return (
    <span className="bdx__chain">
      {props.chain.members.map((m, i) => (
        <Fragment key={i}>
          {i > 0 && (m.up === 2 ? <span title="two levels up"> ⇒ </span> : ' → ')}
          {i === props.at ? <b>{m.tiles}</b> : m.level === null ? m.tiles : <a href={repeatsHref({ combo: props.combo, level: m.level, tiles: m.tiles }, props.depth)}>{m.tiles}</a>}
        </Fragment>
      ))}
    </span>
  );
}

function Members(props: { circuits: readonly Circuit[]; depth: number }): JSX.Element {
  const chainOf = useContext(Chains);
  // circuits of one chain together, the chains in the order of their shortest circuit here
  const rows = useMemo(() => {
    const groupOf = (c: Circuit): string => chainOf(c)?.key ?? `${c.combo}/${c.level}/${c.tiles}`;
    const first = new Map<string, Circuit>();
    for (const c of props.circuits) {
      const g = groupOf(c), f = first.get(g);
      if (!f || c.tiles < f.tiles) first.set(g, c);
    }
    return [...props.circuits].sort((a, b) => {
      const fa = first.get(groupOf(a))!, fb = first.get(groupOf(b))!;
      return fa.tiles - fb.tiles || (fa.combo < fb.combo ? -1 : fa.combo > fb.combo ? 1 : 0) || (groupOf(a) < groupOf(b) ? -1 : groupOf(a) > groupOf(b) ? 1 : 0) || a.tiles - b.tiles;
    });
  }, [props.circuits, chainOf]);
  const near = props.circuits.some((c) => c.symmetry.near);
  return (
    <div className="bdx__members shapes-tablewrap">
      <table className="shapes-table">
        <thead>
          <tr><th>combination</th><th>level</th><th>tiles</th>{near && <th>tiles that differ</th>}<th>chain</th><th /></tr>
        </thead>
        <tbody>
          {rows.map((c) => {
            const chain = chainOf(c);
            return (
            <tr key={`${c.combo}/${c.level}/${c.tiles}/${c.templates[DEPTH]}`}>
              <td>{c.combo}</td>
              <td>{c.level}</td>
              <td>{c.tiles}</td>
              {near && <td>{c.symmetry.near?.differs}</td>}
              <td>{chain && <ChainOfCircuits combo={c.combo} chain={chain} at={chain.at} depth={props.depth} />}</td>
              <td className="bdx__links">
                <a href={explorerHref(c)}>explorer</a>
                <a href={harmonicsHref(c)}>harmonics</a>
                <a href={repeatsHref(c, props.depth)}>repeats</a>
                <button type="button" onClick={() => openHexturtle(c, props.depth)}>hexturtle</button>
                <button type="button" onClick={() => openHexturtle(c, props.depth, hexmachineHref)}>{MACHINE_LABEL.pieces}</button>
                <button type="button" onClick={() => openAddress(c)}>{MACHINE_LABEL.address}</button>
              </td>
            </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** The chains a family's circuits are on, and how many of them have two or more of its circuits. */
function chainCount(circuits: readonly Circuit[], chainOf: ChainOf): { chains: number; joined: number } {
  const by = new Map<string, number>();
  for (const c of circuits) {
    const chain = chainOf(c);
    if (chain) by.set(chain.key, (by.get(chain.key) ?? 0) + 1);
  }
  let joined = 0;
  for (const n of by.values()) if (n > 1) joined++;
  return { chains: by.size, joined };
}

function FamilyNode(props: { family: Family }): JSX.Element {
  const f = props.family;
  const [open, setOpen] = useState(false);
  const chainOf = useContext(Chains);
  const { chains, joined } = useMemo(() => chainCount(f.circuits, chainOf), [f.circuits, chainOf]);
  return (
    <details className="bdx__family" data-depth={f.depth} open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary data-testid={f.depth === 0 ? `bd-${f.text}` : undefined}>
        <Thumb circuit={f.example} />
        {f.depth === 0 ? <span className="bdx__template"><span>{f.text}</span></span> : <Template text={f.text} />}
        {f.depth > 0 && <span className="bdx__provisional" title="From the cut at the longest repeated stretch">provisional</span>}
        <span className="bdx__count">{f.circuits.length} {f.circuits.length === 1 ? 'circuit' : 'circuits'} · {f.combinations} {f.combinations === 1 ? 'combination' : 'combinations'}{chains > 0 && ` · ${chains} ${chains === 1 ? 'chain' : 'chains'}`}{joined > 0 && `, ${joined} with two or more here`}</span>
      </summary>
      {open && (f.families.length ? f.families.map((g) => <FamilyNode key={g.text} family={g} />) : <Members circuits={f.circuits} depth={f.depth} />)}
    </details>
  );
}

/** One combination's chains, a row each, the longest first. */
function Lifted(props: { circuits: readonly Circuit[] }): JSX.Element | null {
  const chainOf = useContext(Chains);
  const rows = useMemo(() => {
    const by = new Map<string, Chain>();
    for (const c of props.circuits) {
      const chain = chainOf(c);
      if (chain && (by.get(chain.key)?.members.length ?? 0) < chain.members.length) by.set(chain.key, chain);
    }
    return [...by.values()].sort((a, b) => b.members.length - a.members.length || a.members[0].tiles - b.members[0].tiles);
  }, [props.circuits, chainOf]);
  if (!rows.length) return null;
  return (
    <div className="shapes-tablewrap">
      <table className="shapes-table" data-testid="bd-lifted">
        <thead>
          <tr><th>chain</th></tr>
        </thead>
        <tbody>
          {rows.map((chain) => <tr key={chain.key}><td><ChainOfCircuits combo={props.circuits[0].combo} chain={chain} depth={1} /></td></tr>)}
        </tbody>
      </table>
    </div>
  );
}

/** One combination's circuits by the level they were found at, a row per template at depth 1. */
function ByLevel(props: { circuits: readonly Circuit[]; levels: readonly number[] }): JSX.Element {
  const rows = useMemo(() => {
    const by = new Map<string, Circuit[]>();
    for (const c of [...props.circuits].sort((a, b) => a.tiles - b.tiles)) {
      const key = `${symmetryLabel(c.symmetry)}\n${c.templates[1]}`;
      const g = by.get(key);
      if (g) g.push(c); else by.set(key, [c]);
    }
    return [...by.values()];
  }, [props.circuits]);
  return (
    <div className="shapes-tablewrap">
      <table className="shapes-table bdx__chains" data-testid="bd-chains">
        <thead>
          <tr><th>template <span className="bdx__provisional">provisional</span></th><th>symmetry</th>{props.levels.map((l) => <th key={l}>level {l}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((g) => (
            <tr key={`${symmetryLabel(g[0].symmetry)}\n${g[0].templates[1]}`}>
              <td><Template text={g[0].templates[1]} /></td>
              <td>{symmetryLabel(g[0].symmetry)}</td>
              {props.levels.map((l) => (
                <td key={l}>
                  {g.filter((c) => c.level === l).map((c) => <a key={c.tiles} href={repeatsHref(c, 1)}>{c.tiles}</a>)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface Filters { combo: string; min: string; max: string; order: Order }

function fromAddress(): Filters {
  const q = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
  return { combo: q.get('combo') ?? '', min: q.get('min') ?? '', max: q.get('max') ?? '', order: q.get('order') === 'combinations' ? 'combinations' : 'circuits' };
}

export default function BreakdownsPage(): JSX.Element {
  const [data, setData] = useState<BreakdownData | null>(null);
  const [lifts, setLifts] = useState<LiftData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState<Filters>(fromAddress);

  useEffect(() => {
    const stop = new AbortController();
    fetch(`${base()}data/breakdowns/hex-${RULE}.json`, { signal: stop.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`${res.status} ${res.statusText}`))))
      .then(setData)
      .catch((e: Error) => { if (e.name !== 'AbortError') setError(e.message); });
    // the page stands without its chains
    fetch(`${base()}data/breakdowns/hex-${RULE}-lifts.json`, { signal: stop.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then(setLifts)
      .catch(() => undefined);
    return () => stop.abort();
  }, []);

  useEffect(() => {
    const q = new URLSearchParams();
    if (filters.combo) q.set('combo', filters.combo);
    if (filters.min) q.set('min', filters.min);
    if (filters.max) q.set('max', filters.max);
    if (filters.order !== 'circuits') q.set('order', filters.order);
    const s = q.toString();
    history.replaceState(null, '', s ? `${location.pathname}?${s}` : location.pathname);
  }, [filters]);

  const all = useMemo(() => (data ? circuitsOf(data) : []), [data]);
  const chainOf = useMemo<ChainOf>(() => (lifts ? chainsOf(lifts) : () => null), [lifts]);
  const shown = useMemo(() => {
    const min = Number(filters.min) || 0, max = Number(filters.max) || Infinity;
    return all.filter((c) => c.combo.startsWith(filters.combo) && c.tiles >= min && c.tiles <= max);
  }, [all, filters.combo, filters.min, filters.max]);
  const families = useMemo(() => familiesOf(shown, filters.order), [shown, filters.order]);
  const combos = useMemo(() => new Set(shown.map((c) => c.combo)).size, [shown]);
  const one = data && combos === 1 && shown.length > 0 && shown[0].combo === filters.combo;
  const set = (patch: Partial<Filters>): void => setFilters((f) => ({ ...f, ...patch }));

  return (
    <div className="shapes-page bdx" data-testid="breakdowns-page">
      <h1>Breakdowns</h1>
      <div className="shapes-controls">
        <label>
          Combination
          <input value={filters.combo} onChange={(e) => set({ combo: e.target.value.trim() })} placeholder="140000001" size={11} spellCheck={false} data-testid="bd-combo" />
        </label>
        <label>
          Tiles from
          <input type="number" min={1} value={filters.min} onChange={(e) => set({ min: e.target.value })} data-testid="bd-min" />
        </label>
        <label>
          to
          <input type="number" min={1} value={filters.max} onChange={(e) => set({ max: e.target.value })} data-testid="bd-max" />
        </label>
        <label>
          Largest first by
          <select value={filters.order} onChange={(e) => set({ order: e.target.value as Order })} data-testid="bd-order">
            <option value="circuits">circuits</option>
            <option value="combinations">combinations</option>
          </select>
        </label>
      </div>
      {error && <p className="error">{error}</p>}
      {data && (
        <>
          <p className="shapes-note" data-testid="bd-count">
            {shown.length} circuits in {combos} of {data.swept} combinations of {data.rule}, sampled at levels {data.levels.join(', ')}; sampling misses rare circuits
            {lifts && lifts.swept < data.swept && `; chains for ${lifts.swept} combinations so far`}
          </p>
          <Chains.Provider value={chainOf}>
            {one && <ByLevel circuits={shown} levels={data.deep.includes(filters.combo) && data.deepLevel !== null ? [...data.levels, data.deepLevel] : data.levels} />}
            {one && <Lifted circuits={shown} />}
            <div className="bdx__tree" data-testid="bd-tree">
              {families.map((f) => <FamilyNode key={f.text} family={f} />)}
            </div>
          </Chains.Provider>
        </>
      )}
      {!data && !error && <p className="shapes-note">Loading…</p>}
    </div>
  );
}
