/**
 * Routing matrices: for one combination, where a strand goes through a
 * supertile, edge to edge (`routing/routing.ts`).
 *
 *  - Tiles in, edge pairs out: per type, the strands from the matched
 *    crossings between each pair of the supertile's edges, beside the tile's
 *    own chords, one or two levels up.
 *  - Edge in, edge out: per type, the edge a strand leaves by when it enters
 *    on each edge, beside the tile's own; squared, beside the tile's squared
 *    and the routing four levels up.
 *  - The sweep over every combination of 023468
 *    (`circuit-classes/routing-sweep.ts`).
 *
 * State in the address: `?rule=023468&combo=110000001&k=2&square=1`.
 */
import { useEffect, useMemo, useState } from 'react';
import { HEX_TYPES, type HexType } from '../core';
import { EdgeIcon, PairIcon, SupertilePicture, TypeIcon, type DrawnStrand } from './strongHarmonics/SupertilePicture';
import { ComboPicker, type ComboChoice } from './shapes/ComboPicker';
import { run } from './period/period';
import { Unfolder } from './harmonicProof/unfold';
import { PAIRS, agreement, block, matchUp, pairTable, routes, square, startOf, strandTiles } from './routing/routing';
import '../styles/shapes.css';
import '../styles/buildup.css';
import '../styles/routing.css';

const EDGES = [0, 1, 2, 3, 4, 5];
const LEVEL_WORDS = ['the tile', 'one level up', 'two levels up', 'three levels up', 'four levels up'];

interface PageState { rule: string; combo: string; k: 1 | 2; square: boolean }
function readState(search: string): PageState {
  const q = new URLSearchParams(search);
  const rule = q.get('rule') ?? '', combo = q.get('combo') ?? '';
  const named = /^[0-8]+$/.test(rule) && /^[0-9a-z]{9}$/.test(combo);
  return { rule: named ? rule : '023468', combo: named ? combo : '110000001', k: q.get('k') === '1' ? 1 : 2, square: q.get('square') === '1' };
}

/** What is hovered: a cell of the pair tables, or of a type's block at a level (or a square). */
type Hover =
  | { kind: 'pair'; T: HexType; k: number; pair: number }
  | { kind: 'route'; T: HexType; k: number; e: number; f: number; squared: boolean };

interface Sweep { readonly rule: string; readonly combos: readonly { combo: string; rows: number; crossed: number; crossedSame: number; squareRows: number | null; crossedSame4: number | null }[] }

export default function RoutingPage(): JSX.Element {
  const base = import.meta.env.BASE_URL;
  const first = useMemo(() => readState(window.location.search), []);
  const [choice, setChoice] = useState<{ subset: readonly number[]; combo: string }>({ subset: [...first.rule].map(Number), combo: first.combo });
  const [k, setK] = useState<1 | 2>(first.k);
  const [squared, setSquared] = useState(first.square);
  const [hover, setHover] = useState<Hover | null>(null);
  const [sweep, setSweep] = useState<Sweep | null>(null);
  useEffect(() => {
    fetch(`${base}data/routing/023468.json`).then((r) => (r.ok ? r.json() : null)).then(setSweep).catch(() => setSweep(null));
  }, [base]);

  const rule = choice.subset;
  const ruleText = rule.join('');
  useEffect(() => {
    const q = new URLSearchParams({ rule: ruleText, combo: choice.combo, k: String(k) });
    if (squared) q.set('square', '1');
    window.history.replaceState(null, '', `${window.location.pathname}?${q}`);
  }, [ruleText, choice.combo, k, squared]);
  useEffect(() => setHover(null), [choice]);

  const made = useMemo(() => {
    try {
      const states = run([...choice.subset], [...choice.combo].map(Number), 4).states;
      const match = [0, 1, 2, 3, 4].map((l) => (l === 3 ? null : matchUp(states, l)));
      const r = match.map((m, l) => (m ? routes(states, l, m) : null));
      return { states, u: new Unfolder(states), match, r, error: null };
    } catch (e) {
      return { states: null, u: null, match: [], r: [], error: String((e as Error).message ?? e) };
    }
  }, [choice]);
  const { states, u, match, r } = made;
  const r0 = r[0] ?? null, r2 = r[2] ?? null, r4 = r[4] ?? null;
  const t0 = useMemo(() => (states && match[0] ? pairTable(states, 0, match[0]) : null), [states, match]);
  const tk = useMemo(() => (states && match[k] ? pairTable(states, k, match[k]!) : null), [states, match, k]);
  const agree = r0 && r2 ? agreement(r2, r0, r0) : null;
  const unmatched = r0 && r[k] ? HEX_TYPES.reduce((a, T) => a + EDGES.filter((e) => r0[T][e] >= 0 && r[k]![T][e] < 0).length, 0) : 0;
  const sq2 = useMemo(() => (r2 ? square(r2) : null), [r2]);
  const sq0 = useMemo(() => (r0 ? square(r0) : null), [r0]);
  const squareRows = useMemo(() => {
    if (!sq2 || !r4 || !r0) return null;
    let n = 0;
    for (const T of HEX_TYPES) { const b4 = block(r4, T); for (const e of EDGES) if (r0[T][e] >= 0 && sq2[T][e].every((x, f) => x === b4[e][f])) n++; }
    return n;
  }, [sq2, r4, r0]);

  /** The strand from the crossing matched to the tile's on edge e of a level-l T. */
  const strandFrom = (T: HexType, l: number, e: number, tone?: DrawnStrand['tone']): DrawnStrand | null => {
    if (!states || !u || !match[l]) return null;
    const p = startOf(states, l, match[l]!, T, e);
    return p < 0 ? null : { steps: strandTiles(u, l, T, p), tone };
  };

  const picture = (() => {
    if (!hover || !states || !r0) return null;
    if (hover.kind === 'pair') {
      const [a, b] = PAIRS[hover.pair];
      const strands = [strandFrom(hover.T, hover.k, a), strandFrom(hover.T, hover.k, b, 'second')].filter((s): s is DrawnStrand => s !== null);
      return { T: hover.T, k: hover.k, edges: [a, b], strands, caption: `${hover.T}, ${LEVEL_WORDS[hover.k]}: the strands from the matched crossings on edges ${a} and ${b}` };
    }
    const { T, e, f } = hover;
    if (hover.squared) {
      const rr = r[hover.k];
      const g = rr ? rr[T][e] : -1;
      const one = strandFrom(T, hover.k, e), two = g >= 0 ? strandFrom(T, hover.k, g, 'second') : null;
      return { T, k: hover.k, edges: g >= 0 ? [e, g, f] : [e], strands: [one, two].filter((s): s is DrawnStrand => s !== null), caption: g >= 0 ? `${T}, ${LEVEL_WORDS[hover.k]}, twice: edge ${e} to edge ${g}, then edge ${g} to edge ${rr![T][g] >= 0 ? rr![T][g] : 'nowhere'}` : `${T}: no strand on edge ${e}` };
    }
    const s = strandFrom(T, hover.k, e);
    const out = r[hover.k]?.[T][e] ?? -1;
    return { T, k: hover.k, edges: out >= 0 ? [e, out] : [e], strands: s ? [s] : [], caption: s ? `${T}, ${LEVEL_WORDS[hover.k]}: enters on edge ${e}, leaves by edge ${out}${out === f ? '' : ` (this cell is edge ${f})`}` : `${T}: no strand on edge ${e}` };
  })();

  const pictureBox = (testid: string, show: boolean) => (
    <figure className="rt-pic" data-testid={testid}>
      {show && picture ? <SupertilePicture T={picture.T} k={picture.k} rule={rule} edges={picture.edges} strands={picture.strands} testid={`${testid}-svg`} /> : <div className="rt-pic__empty">Hover a cell to draw its strand.</div>}
      <figcaption>{show && picture ? picture.caption : ' '}</figcaption>
    </figure>
  );

  /** A type's 6 x 6 block: rows are entry edges, columns exit edges. `against` marks rows that differ. */
  const renderBlock = ({ T, m, against, label, l, isSquare, testid }: { T: HexType; m: readonly (readonly number[])[]; against: readonly (readonly number[])[] | null; label: string; l: number; isSquare: boolean; testid: string }) => (
    <div className="rt-block">
      <span className="rt-block__label">{label}</span>
      <table className="rt-grid" data-testid={testid}>
        <thead><tr><th />{EDGES.map((f) => <th key={f} title={`leaves by edge ${f}`}><EdgeIcon type={T} edge={f} size={18} /></th>)}</tr></thead>
        <tbody>
          {EDGES.map((e) => {
            const off = against !== null && m[e].some((x, f) => x !== against[e][f]);
            return (
              <tr key={e}>
                <th title={`enters on edge ${e}`}><EdgeIcon type={T} edge={e} size={18} /></th>
                {EDGES.map((f) => {
                  const on = hover?.kind === 'route' && hover.T === T && hover.k === l && hover.squared === isSquare && hover.e === e && hover.f === f;
                  return (
                    <td key={f} className={`${m[e][f] ? (off ? 'is-off' : 'is-on') : ''}${on ? ' is-hover' : ''}`} onMouseEnter={() => setHover({ kind: 'route', T, k: l, e, f, squared: isSquare })} data-testid={`${testid}-${e}-${f}`}>{m[e][f] || ''}</td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  const renderPairTable = ({ t, against, l, testid }: { t: Record<HexType, number[]>; against: Record<HexType, number[]> | null; l: number; testid: string }) => (
    <div className="rt-pairs">
      <span className="rt-block__label">{LEVEL_WORDS[l]}</span>
      <table className="rt-grid is-pairs" data-testid={testid} data-level={l} data-differ={against ? HEX_TYPES.reduce((a, T) => a + t[T].filter((x, i) => x !== against[T][i]).length, 0) : ''}>
        <thead><tr><th />{PAIRS.map(([a, b], i) => <th key={i} title={`edges ${a} and ${b}`}><PairIcon a={a} b={b} /></th>)}</tr></thead>
        <tbody>
          {HEX_TYPES.map((T) => (
            <tr key={T}>
              <th title={T}><TypeIcon type={T} /></th>
              {t[T].map((x, i) => {
                const off = against !== null && x !== against[T][i];
                const on = hover?.kind === 'pair' && hover.T === T && hover.k === l && hover.pair === i;
                return <td key={i} className={`${off ? 'is-off' : x ? 'is-on' : ''}${on ? ' is-hover' : ''}`} onMouseEnter={() => setHover({ kind: 'pair', T, k: l, pair: i })} title={off ? `${T}, edges ${PAIRS[i][0]} and ${PAIRS[i][1]}: ${x} here, ${against![T][i]} in the tile` : undefined}>{x || ''}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  const dist = useMemo(() => {
    if (!sweep) return null;
    const count = (pick: (c: Sweep['combos'][number]) => number | null) => {
      const by = new Map<number, number>();
      for (const c of sweep.combos) { const x = pick(c); if (x !== null) by.set(x, (by.get(x) ?? 0) + 1); }
      return by;
    };
    const two = count((c) => c.crossedSame), four = count((c) => c.crossedSame4);
    const values = [...new Set([...two.keys(), ...four.keys()])].sort((a, b) => a - b);
    const crossed = sweep.combos[0]?.crossed ?? 0;
    return { values, two, four, crossed, allSame: sweep.combos.filter((c) => c.crossedSame === c.crossed).length, allSame4: sweep.combos.filter((c) => c.crossedSame4 === c.crossed).length, squareAll: sweep.combos.filter((c) => c.squareRows === c.crossed).length, total: sweep.combos.length };
  }, [sweep]);
  const mine = sweep?.combos.find((c) => c.combo === choice.combo && ruleText === sweep.rule);

  return (
    <div className="bu-page rt-page" data-testid="routing-page">
      <header className="bu-head"><h1>Routing matrices</h1></header>
      <ComboPicker key={`${ruleText}-${choice.combo}`} busy={false} onAdd={(c: ComboChoice) => setChoice({ subset: c.subset, combo: c.combo })} levels="none" verb="Show" count={false} initialRule={ruleText} initialCombo={choice.combo} />
      {made.error && <p className="error" data-testid="rt-error">{made.error}</p>}
      {agree && (
        <p className="rt-verdict" data-testid="rt-verdict" data-combo={choice.combo} data-same={agree.crossedSame} data-crossed={agree.crossed}>
          {ruleText} · {choice.combo}: <b>{agree.crossedSame} of {agree.crossed}</b> edges a strand crosses lead to the same edge two levels up as in the tile.
        </p>
      )}

      {t0 && tk && (
        <section className="rt-step" aria-labelledby="rt-a-h">
          <h2 id="rt-a-h">Tiles in, edge pairs out</h2>
          <p className="rt-line">Each number counts strands from the matched crossings that run between those two edges; red where the grown tile differs from the tile.</p>
          <div className="rt-chips" role="group" aria-label="Levels up">
            {([1, 2] as const).map((l) => <button key={l} type="button" aria-pressed={l === k} className={l === k ? 'is-active' : ''} onClick={() => setK(l)} data-testid={`rt-k-${l}`}>{LEVEL_WORDS[l]}</button>)}
          </div>
          {unmatched > 0 && <p className="rt-note" data-testid="rt-unmatched">{LEVEL_WORDS[k][0].toUpperCase() + LEVEL_WORDS[k].slice(1)}, {unmatched} of the {agree?.crossed ?? 34} crossed edges have no matched crossing, so their strands are left out.</p>}
          <div className="rt-row" onMouseLeave={() => setHover(null)}>
            <div className="rt-pairs-row">
              {renderPairTable({ t: t0, against: null, l: 0, testid: 'rt-pairs-0' })}
              {renderPairTable({ t: tk, against: t0, l: k, testid: 'rt-pairs-k' })}
            </div>
            {pictureBox('rt-pic-a', hover?.kind === 'pair')}
          </div>
        </section>
      )}

      {r0 && r2 && (
        <section className="rt-step" aria-labelledby="rt-b-h">
          <h2 id="rt-b-h">Edge in, edge out</h2>
          <p className="rt-line">{squared
            ? 'Each block is one tile type, entering twice in a row: the tile squared, two levels up squared, and four levels up; red where the square differs from four levels up.'
            : 'Each block is one tile type: enter on the row’s edge at the matched crossing, leave by the column’s edge; red where that differs from the tile.'}</p>
          <div className="rt-chips">
            <button type="button" aria-pressed={squared} className={squared ? 'is-active' : ''} onClick={() => { setSquared(!squared); setHover(null); }} data-testid="rt-square">Square it</button>
          </div>
          <p className="rt-note" data-testid="rt-agree" data-square={squared ? '1' : '0'} data-square-rows={squareRows ?? ''}>
            {squared
              ? squareRows === null ? 'No routing four levels up here.' : squareRows === agree!.crossed
                ? <>Squared, it is the routing four levels up in all {agree!.crossed} rows a strand crosses: routing composes here.</>
                : <>Squared, it matches the routing four levels up in <b>{squareRows} of {agree!.crossed}</b> rows a strand crosses, so it does not compose.</>
              : <>{agree!.crossedSame} of the {agree!.crossed} rows a strand crosses match the tile; with the {54 - agree!.crossed} empty rows, {agree!.rows} of 54.</>}
          </p>
          <div className="rt-row" onMouseLeave={() => setHover(null)}>
            <div className="rt-blocks" data-testid="rt-blocks" data-square={squared ? '1' : '0'}>
              {HEX_TYPES.map((T) => (
                <div key={T} className="rt-card" data-testid={`rt-card-${T}`}>
                  <div className="rt-card__head"><TypeIcon type={T} /> {T}</div>
                  <div className="rt-card__blocks">
                    {squared ? (
                      <>
                        {renderBlock({ T: T, m: sq0![T], against: null, label: 'tile, squared', l: 0, isSquare: true, testid: `rt-${T}-sq0` })}
                        {renderBlock({ T: T, m: sq2![T], against: r4 ? block(r4, T) : null, label: 'two up, squared', l: 2, isSquare: true, testid: `rt-${T}-sq2` })}
                        {r4 && renderBlock({ T: T, m: block(r4, T), against: null, label: 'four up', l: 4, isSquare: false, testid: `rt-${T}-4` })}
                      </>
                    ) : (
                      <>
                        {renderBlock({ T: T, m: block(r0, T), against: null, label: 'tile', l: 0, isSquare: false, testid: `rt-${T}-0` })}
                        {renderBlock({ T: T, m: block(r2, T), against: block(r0, T), label: 'two up', l: 2, isSquare: false, testid: `rt-${T}-2` })}
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
            {pictureBox('rt-pic-b', hover?.kind === 'route')}
          </div>
        </section>
      )}

      <section className="rt-step" aria-labelledby="rt-sweep-h">
        <h2 id="rt-sweep-h">Every combination</h2>
        <p className="rt-line">How many combinations of 023468 have each number of crossed edges leading to the same edge as in the tile; this one is shaded.</p>
        {dist ? (
          <div className="rt-table-wrap">
            <table className="rt-table" data-testid="rt-sweep" data-total={dist.total}>
              <thead><tr><th>same edge as the tile</th>{dist.values.map((v) => <th key={v}>{v}</th>)}</tr></thead>
              <tbody>
                {([['two levels up', dist.two, mine?.crossedSame], ['four levels up', dist.four, mine?.crossedSame4]] as const).map(([name, by, at]) => (
                  <tr key={name}><th>{name}</th>{dist.values.map((v) => <td key={v} className={at === v ? 'is-mine' : ''}>{by.get(v) ?? ''}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        {dist ? (
          <p className="rt-note" data-testid="rt-sweep-square">All {dist.crossed} the same: {dist.allSame} of {dist.total} two levels up, {dist.allSame4} four levels up. The two-level routing squared is the four-level routing in {dist.squareAll}.</p>
        ) : <p className="bu-muted">No sweep results here yet.</p>}
      </section>
    </div>
  );
}
