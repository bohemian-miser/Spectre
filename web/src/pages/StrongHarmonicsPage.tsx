/**
 * Strong harmonics: pick a circuit and test each of its tile-lines (a tile
 * type and the chord the strand takes through it). Grow the tile two levels
 * and follow the strand from the crossing matched to its entry edge: the
 * tile-line passes when the strand comes out at the crossing matched to its
 * exit edge. The page draws the circuit with the failing tiles in red, the
 * matrix of what each grown tile passes through, the circuit's counts times
 * that matrix beside the strand actually walked two levels up, and the sweep
 * over every combination (`strongHarmonics/lines.ts`, `compute.ts`).
 *
 * State in the address: `?rule=023468&combo=110000001&level=5&tiles=57&n=0`.
 */
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { HEX_TYPES, transPt, type Affine, type HexType } from '../core';
import { HEX_CENTRE, HEX_OUTLINE, chordD, pointOnEdge, strandPathD, tileCentre, tilePoints } from '../lib/hexBoard';
import { ComboPicker, type ComboChoice } from './shapes/ComboPicker';
import { tileColor } from './certificate/Pictures';
import { analyse, setup, tilesOf, type Pick, type Result, type Setup, type TilePass } from './strongHarmonics/compute';
import { LineCounter, findMatch, linesAt, type Line, type Lifts, type Match } from './strongHarmonics/lines';
import { crossingsOn, metaEdge } from './strongHarmonics/metaEdge';
import { edgeOfPos, offsets } from './harmonicProof/simulation';
import type { State } from './period/period';
import { HexSummary, SupertilePicture, TypeIcon, type DrawnStrand, type HexLine } from './strongHarmonics/SupertilePicture';
import { strandColor, supertileStrands, type EdgePair } from './strongHarmonics/edgeSummary';
import '../styles/shapes.css';
import '../styles/buildup.css';
import '../styles/strong.css';

const nf = (x: number) => x.toLocaleString('en-US');
const LEVELS = [4, 5, 6];
const ID: Affine = [1, 0, 0, 0, 1, 0];
const aff = (x: readonly number[]) => x as unknown as Affine;
const PIECES = ['tiles', 'level-1 supertiles', 'level-2 supertiles'];

interface PageState { rule: string; combo: string; level: number; tiles: number | null; n: number }
const DEFAULT: PageState = { rule: '023468', combo: '110000001', level: 5, tiles: 57, n: 0 };

function readState(search: string): PageState {
  const q = new URLSearchParams(search);
  const rule = q.get('rule') ?? '', combo = q.get('combo') ?? '';
  const named = /^[0-8]+$/.test(rule) && /^[0-9a-z]{9}$/.test(combo);
  const num = (k: string, lo: number, hi: number): number | null => { const v = Number(q.get(k)); return q.has(k) && Number.isInteger(v) && v >= lo && v <= hi ? v : null; };
  return {
    rule: named ? rule : DEFAULT.rule,
    combo: named ? combo : DEFAULT.combo,
    level: num('level', LEVELS[0], LEVELS[LEVELS.length - 1]) ?? DEFAULT.level,
    tiles: num('tiles', 1, 1e7) ?? (named ? null : DEFAULT.tiles),
    n: num('n', 0, 2) ?? 0,
  };
}

function box(pts: readonly { x: number; y: number }[], pad = 0.06): string {
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const m = Math.max(x1 - x0, y1 - y0) * pad + 0.5;
  return `${x0 - m} ${y0 - m} ${x1 - x0 + 2 * m} ${y1 - y0 + 2 * m}`;
}

const HEX_BOX = box(HEX_OUTLINE, 0).split(' ').map(Number);
const ICON_VB = `${HEX_BOX[0] + 0.35} ${HEX_BOX[1] + 0.35} ${HEX_BOX[2] - 0.7} ${HEX_BOX[3] - 0.7}`;
const HEX_PTS = tilePoints(ID);

/** Where crossing i of m sits on edge j of a hexagon, for lines between supertile crossings. */
function onEdge(j: number, i: number, m: number) {
  const a = HEX_OUTLINE[j], b = HEX_OUTLINE[(j + 1) % 6], t = (i + 1) / (m + 1);
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function lineName(l: Line, n: number): string {
  return n === 0 ? `${l.type}, edge ${l.from.j} to edge ${l.to.j}` : `${l.type}, edge ${l.from.j} crossing ${l.from.i + 1} to edge ${l.to.j} crossing ${l.to.i + 1}`;
}

/** A tile-line as a small hexagon in its type's colour with the chord drawn in. */
function LineIcon({ line, n, rule, states, size = 30 }: { line: Line; n: number; rule: readonly number[]; states: readonly State[]; size?: number }): JSX.Element {
  let d = '';
  let ends: { x: number; y: number }[] = [];
  if (n === 0) {
    const a = pointOnEdge(line.type, rule, line.from.j), b = pointOnEdge(line.type, rule, line.to.j);
    if (a && b) { d = chordD(ID, line.type, a, b); ends = [a, b]; }
  } else {
    const per = states[n][line.type].perEdge;
    const a = onEdge(line.from.j, line.from.i, per[line.from.j]), b = onEdge(line.to.j, line.to.i, per[line.to.j]);
    d = `M ${a.x} ${a.y} Q ${HEX_CENTRE.x} ${HEX_CENTRE.y} ${b.x} ${b.y}`;
    ends = [a, b];
  }
  return (
    <svg className="sh-icon" width={size} height={size} viewBox={ICON_VB} role="img" aria-label={lineName(line, n)}>
      <polygon points={HEX_PTS} fill={tileColor(line.type)} className="sh-icon__hex" />
      <path d={d} className="sh-icon__chord" />
      {ends.map((p, k) => <circle key={k} cx={p.x} cy={p.y} r={0.13} className="sh-icon__end" />)}
    </svg>
  );
}

/** Why a line fails under a match, in plain words; null if it passes. */
function reasonOf(states: readonly State[], lifts: Lifts, i: number): string | null {
  if (lifts.lifts[i]) return null;
  const n = lifts.n, l = lifts.lines[i];
  const a = lifts.match.get(l.type, l.from.j, l.from.i);
  if (a === undefined) return `no crossing two levels up is matched to its edge ${l.from.j}`;
  const hi = states[n + 2][l.type];
  const o = offsets(hi);
  const x = edgeOfPos(o, hi.mate[o[l.from.j] + a]);
  return x.j !== l.to.j ? `grown two levels, the strand comes out on edge ${x.j}, not edge ${l.to.j}` : `grown two levels, the strand comes out on edge ${x.j}, but not at the matching crossing`;
}

/** The circuit on its tiles: one shape per line (so hovering a tile picks its line), failing lines in red. */
function CircuitPicture({ tiles, rule, failing, hover, onHover, testid }: { tiles: readonly TilePass[]; rule: readonly number[]; failing: ReadonlySet<number>; hover: number | null; onHover: (i: number | null) => void; testid: string }): JSX.Element {
  const byLine = useMemo(() => {
    const m = new Map<number, string>();
    for (const t of tiles) m.set(t.line, `${m.get(t.line) ?? ''}M${tilePoints(aff(t.x)).replace(/ /g, 'L')}Z`);
    return m;
  }, [tiles]);
  const strand = useMemo(() => strandPathD(tiles.map((t) => ({ type: t.t, entry: t.a, exit: t.b, xform: aff(t.x) })), rule), [tiles, rule]);
  const vb = useMemo(() => (tiles.length ? box(tiles.flatMap((t) => [0, 2, 4].map((k) => transPt(aff(t.x), HEX_OUTLINE[k]))), 0.02) : ''), [tiles]);
  if (!tiles.length) return <p className="bu-muted">Too long to draw here.</p>;
  const sw = Math.min(0.35, Math.sqrt(tiles.length) / 60 + 0.06);
  return (
    <svg className={`sh-circuit${hover !== null ? ' is-hovering' : ''}`} viewBox={vb} data-testid={testid} data-tiles={tiles.length} data-failing-tiles={tiles.filter((t) => failing.has(t.line)).length} data-hover-tiles={hover === null ? '' : tiles.filter((t) => t.line === hover).length} role="img" aria-label="The circuit on its tiles" onMouseLeave={() => onHover(null)}>
      {[...byLine].map(([i, d]) => <path key={i} d={d} className={`sh-ctile${failing.has(i) ? ' is-bad' : ''}${hover === i ? ' is-on' : ''}`} strokeWidth={sw * 0.35} onMouseEnter={() => onHover(i)} />)}
      <path d={strand} className="sh-strand" strokeWidth={sw} />
    </svg>
  );
}

/** M with the circuit's counts beside its rows; their sum down each column, and the counts walked two levels up below. */
function Product({ setupStates, rule, res, hover, onHover }: { setupStates: readonly State[]; rule: readonly number[]; res: Result; hover: number | null; onHover: (i: number | null) => void }): JSX.Element {
  const vd = res.verdict;
  const { lines, rows, lifts } = vd.lifts;
  const n = vd.n;
  const N = lines.length;
  const grid = useMemo(() => rows.map((r) => { const a = new Array<number>(N).fill(0); for (const [j, c] of r ?? []) a[j] = c; return a; }), [rows, N]);
  let max = 1;
  for (const r of grid) for (const c of r) max = Math.max(max, c);
  const reasons = useMemo(() => lines.map((_, i) => reasonOf(setupStates, vd.lifts, i)), [setupStates, vd.lifts, lines]);
  const walked = res.up?.closed ? res.up.counts : null;
  const tilesOfVec = (w: readonly number[]) => w.reduce((a, x, i) => a + x * lines[i].tiles, 0);
  const shade = (c: number, bad: boolean): CSSProperties | undefined => (c ? { background: `color-mix(in srgb, ${bad ? 'var(--danger)' : 'var(--accent)'} ${Math.round(18 + (50 * c) / max)}%, var(--panel))` } : undefined);
  const hl = hover;
  const icon = (i: number, size?: number) => <LineIcon line={lines[i]} n={n} rule={rule} states={setupStates} size={size} />;
  return (
    <div className="sh-mm-wrap" data-testid="sh-matrix" data-lines={N} data-failing={lifts.filter((x) => !x).length} onMouseLeave={() => onHover(null)}>
      <table className="sh-mm">
        <thead>
          <tr>
            <th className="sh-mm__vh" title="How many times the circuit uses each tile-line">in circuit</th>
            <th />
            <th />
            {lines.map((l, j) => <th key={j} className={`sh-mm__col${hl === j ? ' is-on' : ''}`} title={lineName(l, n)}>{icon(j, 26)}</th>)}
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => {
            const bad = !lifts[i];
            const why = reasons[i];
            const title = `${lineName(l, n)}${why ? `: ${why}` : ''}`;
            return (
              <tr key={i} className={`${bad ? 'is-bad' : ''}${hl === i ? ' is-on' : ''}${vd.v[i] ? ' is-used' : ''}`} onMouseEnter={() => onHover(i)} data-testid={`sh-row-${i}`} data-bad={bad ? 'yes' : 'no'} title={title}>
                <td className="sh-mm__v" data-testid={`sh-v-${i}`}>{vd.v[i] || ''}</td>
                <td className="sh-mm__op">{vd.v[i] ? '×' : ''}</td>
                <th className="sh-mm__row">{icon(i)}</th>
                {grid[i].map((c, j) => <td key={j} className={`sh-mm__c${hl === j ? ' is-col' : ''}`} style={shade(c, bad)}>{c || ''}</td>)}
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="sh-mm__sum" data-testid="sh-mv" data-sum={vd.mv ? vd.mv.reduce((a, x) => a + x, 0) : ''}>
            <th colSpan={3}>= sum <span className="sh-mm__tiles">{vd.mv ? `${nf(tilesOfVec(vd.mv))} tiles` : ''}</span></th>
            {lines.map((_, j) => <td key={j} className={hl === j ? 'is-col' : ''}>{vd.mv ? vd.mv[j] || '' : '–'}</td>)}
          </tr>
          <tr className="sh-mm__walk" data-testid="sh-up" data-sum={walked ? walked.reduce((a, x) => a + x, 0) : ''} data-mismatches={walked && vd.mv ? walked.filter((x, j) => x !== vd.mv![j]).length : ''}>
            <th colSpan={3}>walked <span className="sh-mm__tiles">{walked ? `${nf(res.up!.length)} tiles` : res.up ? 'did not close' : ''}</span></th>
            {lines.map((_, j) => {
              const x = walked ? walked[j] : null;
              const off = x !== null && vd.mv !== null && x !== vd.mv[j];
              return <td key={j} className={`${off ? 'is-off' : ''}${hl === j ? ' is-col' : ''}`} title={off ? `walked ${x}, sum ${vd.mv![j]}` : undefined}>{x === null ? '' : x || ''}</td>;
            })}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/** A circuit drawn small: its tile centres joined. */
function Thumb({ tiles }: { tiles: readonly TilePass[] }): JSX.Element {
  if (!tiles.length) return <span className="sh-thumb is-none" aria-hidden="true">…</span>;
  const step = Math.max(1, Math.floor(tiles.length / 400));
  const pts = tiles.filter((_, i) => i % step === 0).map((t) => tileCentre(aff(t.x)));
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const side = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + 2;
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2;
  return (
    <svg className="sh-thumb" viewBox={`${cx - side / 2} ${cy - side / 2} ${side} ${side}`} aria-hidden="true">
      <path d={`M${pts.map((p) => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join('L')}Z`} strokeWidth={side / 30} />
    </svg>
  );
}

interface Sweep { readonly combos: number; readonly rows: readonly Record<string, number | string>[] }
const SWEEP_COLUMNS: [string, string][] = [
  ['n', 'pieces'], ['combosWithStrong', 'combinations with a passing circuit'], ['tested', 'circuits tested'], ['strong', 'circuits where every piece passes'],
  ['target', 'sum is the next circuit two levels up'], ['copy', 'sum is the same circuit again'], ['other', 'sum is another circuit'], ['none', 'sum is no circuit'],
];

export default function StrongHarmonicsPage(): JSX.Element {
  const base = import.meta.env.BASE_URL;
  const first = useMemo(() => readState(window.location.search), []);
  const [choice, setChoice] = useState<ComboChoice>({ subset: [...first.rule].map(Number), combo: first.combo, level: first.level });
  const [tiles, setTiles] = useState<number | null>(first.tiles);
  const [n, setN] = useState(first.n);
  const [type, setType] = useState<HexType>('Delta');
  const [edge, setEdge] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [sweep, setSweep] = useState<Sweep | null>(null);
  useEffect(() => {
    fetch(`${base}data/strong-harmonics/023468.json`).then((r) => (r.ok ? r.json() : null)).then(setSweep).catch(() => setSweep(null));
  }, [base]);

  const rule = choice.subset;
  const ruleText = rule.join('');
  const made = useMemo((): { s: Setup | null; error: string | null } => {
    try { return { s: setup(choice.combo, choice.subset, choice.level), error: null }; } catch (e) { return { s: null, error: String((e as Error).message ?? e) }; }
  }, [choice]);
  const s = made.s;
  const usable = (c: Pick) => c.level >= n + 2;
  const pick = s ? s.circuits.find((c) => c.length === tiles && usable(c)) ?? s.circuits.find(usable) : undefined;
  const res = useMemo(() => (s && pick ? analyse(s, pick, n) : null), [s, pick, n]);
  const thumbs = useMemo(() => {
    if (!s) return new Map<number, TilePass[]>();
    const counter = new LineCounter(s.u, 0);
    return new Map(s.circuits.map((c) => [c.length, c.length <= 20000 ? tilesOf(s, c, 0, counter) : []]));
  }, [s]);
  // the crossings matched to the tile's edges: the circuit's own at level 0, else the match passing the most tile-lines
  const tileMatch = useMemo((): Match | null => (s ? findMatch(s.states, 0, [], linesAt(s.states, 0))?.match ?? null : null), [s]);
  const edgeMatch = n === 0 && res ? res.verdict.lifts.match : tileMatch;
  const matched = edge === null || !edgeMatch ? null : edgeMatch.get(type, edge, 0) ?? null;
  // the strands of the tile and its level-1 and level-2 supertiles, in this combination
  const strandsUp = useMemo(() => (s ? [0, 1, 2].map((k) => supertileStrands(s.u, k, type)) : null), [s, type]);
  // the strands the circuit runs along, at each level, as `${type}|${lower border position}`
  const used = useMemo((): Set<string>[] | null => {
    if (!s || !pick || pick.length > 300000) return null;
    // a circuit that closes at level L lies inside one level-L supertile, so runs along no strand of a level-L or higher supertile
    return [0, 1, 2].map((k) => new Set(k < pick.level ? s.u.rawAt(pick.level, 'Delta', pick.passes, k).map((v) => `${v.type}|${Math.min(v.enter, v.exit)}`) : []));
  }, [s, pick]);
  const edgeView = useMemo(() => {
    if (!strandsUp) return null;
    const touches = (x: EdgePair) => edge === null || x.from.j === edge || x.to.j === edge;
    const view = strandsUp.map((st, k) => {
      const look = st.pairs.map((x, i) => {
        const bold = !!used?.[k].has(`${type}|${x.p}`);
        return { x, color: strandColor(i), bold, thin: !!used && !bold, faded: !touches(x) };
      });
      return {
        strands: [...look.map(({ x, color, bold, thin, faded }): DrawnStrand => ({ steps: x.steps, color, bold, thin, faded })), ...st.inside.map((x): DrawnStrand => ({ steps: [x], color: 'var(--muted)', thin: true, faded: edge !== null }))],
        lines: look.map(({ x, color, bold, thin, faded }): HexLine => ({ from: x.from, to: x.to, color, bold, thin, faded })),
        uTurns: st.pairs.filter((x) => x.from.j === x.to.j).length,
        used: look.filter((l) => l.bold).length,
      };
    });
    return Object.assign(view, { usedKnown: used !== null });
  }, [strandsUp, used, edge, type]);

  useEffect(() => {
    const q = new URLSearchParams({ rule: ruleText, combo: choice.combo, level: String(choice.level) });
    if (pick) q.set('tiles', String(pick.length));
    if (n) q.set('n', String(n));
    window.history.replaceState(null, '', `${window.location.pathname}?${q}`);
  }, [ruleText, choice, pick, n]);
  useEffect(() => setHover(null), [pick, n, choice]);

  const vd = res?.verdict;
  const lines = vd?.lifts.lines ?? [];
  const failing = new Set(vd?.failing ?? []);
  const usedCount = vd?.used ?? 0;
  const hoverReason = res && hover !== null ? reasonOf(s!.states, res.verdict.lifts, hover) : null;
  const unit = n === 0 ? 'tile-line' : 'line';

  return (
    <div className="bu-page sh-page" data-testid="strong-page">
      <header className="bu-head">
        <h1>Strong harmonics</h1>
      </header>

      <section className="sh-step" aria-labelledby="sh-pick-h">
        <h2 id="sh-pick-h">A circuit</h2>
        <p className="sh-line">Grow each tile of the circuit two levels: a tile passes if the strand comes out on the matching edge, and the red tiles don&rsquo;t.</p>
        <ComboPicker key={`${ruleText}-${choice.combo}-${choice.level}`} busy={false} onAdd={(c) => { setChoice(c); setTiles(null); }} levels={LEVELS} verb="Find circuits of" count={false} initialRule={ruleText} initialCombo={choice.combo} initialLevel={choice.level} />
        {made.error && <p className="error" data-testid="sh-error">{made.error}</p>}
        {s && (
          <div className="sh-circuits" data-testid="sh-circuits" data-combo={choice.combo} data-count={s.circuits.length}>
            {s.circuits.map((c) => (
              <button key={c.length} type="button" className={`sh-cchip${c === pick ? ' is-active' : ''}`} aria-pressed={c === pick} disabled={!usable(c)} data-tiles={c.length} onClick={() => setTiles(c.length)} title={usable(c) ? `${nf(c.length)} tiles, closes at level ${c.level}` : `closes at level ${c.level}: too low for these pieces`}>
                <Thumb tiles={thumbs.get(c.length) ?? []} />
                <span>{nf(c.length)}</span>
              </button>
            ))}
            {!s.circuits.length && <span className="bu-muted">No circuits up to level {choice.level}.</span>}
          </div>
        )}
        {res && pick && vd && (
          <div className="sh-circuit-row">
            <CircuitPicture tiles={res.tiles} rule={rule} failing={failing} hover={hover} onHover={setHover} testid="sh-circuit" />
            <div className="sh-verdict" data-testid="sh-verdict" data-strong={vd.strong ? 'yes' : 'no'} data-tiles={pick.length}>
              <p className="sh-big">{nf(pick.length)} tiles, {usedCount} {unit}s</p>
              <p data-testid="sh-verdict-line">
                {vd.strong
                  ? <>Every {unit} passes: a strong harmonic.</>
                  : <><b className="sh-bad">{vd.failing.length} of {usedCount}</b> {unit}s fail, so this is not a strong harmonic.</>}
              </p>
              <p className="sh-hover" data-testid="sh-hover">
                {hover !== null && lines[hover] ? (
                  <><LineIcon line={lines[hover]} n={n} rule={rule} states={s!.states} size={20} /> {lineName(lines[hover], n)}: {vd.v[hover] ? `${vd.v[hover]} in the circuit` : 'not in the circuit'}{hoverReason ? <>; <span className="sh-bad">{hoverReason}</span></> : '; passes'}.</>
                ) : <span className="bu-muted">Hover a tile or a row of the matrix.</span>}
              </p>
            </div>
          </div>
        )}
        {s && !pick && s.circuits.length > 0 && <p className="bu-muted">No circuit here closes high enough for {PIECES[n]}.</p>}
      </section>

      <section className="sh-step" aria-labelledby="sh-edge-h">
        <h2 id="sh-edge-h">The tile and its supertiles</h2>
        <p className="sh-line">Each colour is one strand of {ruleText} · {choice.combo}. Hover an edge to light it in every picture.</p>
        <div className="sh-chips" role="group" aria-label="Tile type">
          {HEX_TYPES.map((t) => <button key={t} type="button" aria-pressed={t === type} className={t === type ? 'is-active' : ''} onClick={() => setType(t)} data-testid={`sh-type-${t}`}><TypeIcon type={t} />{t}</button>)}
        </div>
        {edgeView && (
          <div className="sh-edge-row" onMouseLeave={() => setEdge(null)} data-testid="sh-edge-view" data-combo={choice.combo}>
            <div className="sh-edge-row__blank" />
            {[1, 2].map((k) => (
              <figure key={k}>
                <HexSummary T={type} k={k} perEdge={s!.states[k][type].perEdge} lines={edgeView[k].lines} edge={edge} onEdge={setEdge} testid={`sh-hex${k}`} />
                <figcaption data-testid={`sh-hex${k}-cap`}>Level {k} supertile, edges only: {edgeView[k].lines.length} {edgeView[k].lines.length === 1 ? 'strand' : 'strands'}{edgeView[k].uTurns ? `, ${edgeView[k].uTurns} back out the edge ${edgeView[k].uTurns === 1 ? 'it came' : 'they came'} in by` : ''}</figcaption>
              </figure>
            ))}
            <figure><SupertilePicture T={type} k={0} rule={rule} edge={edge} crossings={edge === null ? null : { edge, matched: 0 }} strands={edgeView[0].strands} onEdge={setEdge} testid="sh-tile0" edgeId="sh-edge" /><figcaption data-testid="sh-tile0-cap">{type} tile{edge !== null ? (crossingsOn(type, edge, 0, rule).length ? `: the strand crosses edge ${edge}` : `: no strand crosses edge ${edge}`) : ''}</figcaption></figure>
            <figure><SupertilePicture T={type} k={1} rule={rule} edge={edge} edges={edge === null ? [] : [edge]} crossings={edge === null ? null : { edge, matched: null }} strands={edgeView[1].strands} onEdge={setEdge} testid="sh-tile1" edgeId="sh-medge1" /><figcaption>Level 1 supertile{edge !== null ? `: edge ${edge} is ${metaEdge(type, edge, 1).length} tile edges` : ''}</figcaption></figure>
            <figure><SupertilePicture T={type} k={2} rule={rule} edge={edge} edges={edge === null ? [] : [edge]} crossings={edge === null ? null : { edge, matched }} strands={edgeView[2].strands} onEdge={setEdge} testid="sh-tile2" edgeId="sh-medge2" matchedId="sh-matched" /><figcaption>Level 2 supertile{edge !== null ? `: edge ${edge} is ${metaEdge(type, edge, 2).length} tile edges, ${crossingsOn(type, edge, 2, rule).length} crossings` : ''}</figcaption></figure>
          </div>
        )}
        {edgeView && pick && (
          <p className="sh-note" data-testid="sh-edge-used">
            {edgeView.usedKnown
              ? `Thick: strands the ${nf(pick.length)}-tile circuit runs along, ${edgeView[0].used} of ${edgeView[0].lines.length} in the tile, ${edgeView[1].used} of ${edgeView[1].lines.length} at level 1, ${edgeView[2].used} of ${edgeView[2].lines.length} at level 2.`
              : `The ${nf(pick.length)}-tile circuit is too long to mark here.`}
            {edge !== null ? ` Faint: strands that miss edge ${edge}.` : ''}
          </p>
        )}
      </section>

      {res && vd && (
        <section className="sh-step" aria-labelledby="sh-matrix-h">
          <h2 id="sh-matrix-h">The matrix</h2>
          <p className="sh-line">Each row: grow this tile two levels and follow the strand; the numbers count the {unit}s it passes through. Multiply each row by the circuit&rsquo;s count and add down the columns.</p>
          <div className="sh-chips" role="group" aria-label="Pieces">
            <span className="bu-muted">pieces:</span>
            {PIECES.map((p, k) => <button key={k} type="button" aria-pressed={k === n} className={k === n ? 'is-active' : ''} onClick={() => setN(k)} data-testid={`sh-n-${k}`}>{p}</button>)}
          </div>
          <Product setupStates={s!.states} rule={rule} res={res} hover={hover} onHover={setHover} />
          <p className="sh-note" data-testid="sh-compare">
            {!res.up ? 'No strand walked two levels up.' : !res.up.closed ? 'The strand walked two levels up did not close.'
              : vd.mv && res.up.counts.every((x, i) => x === vd.mv![i]) ? 'The sum matches the strand walked two levels up.'
                : 'The sum does not match the strand walked two levels up; the differences are in red.'}
          </p>
        </section>
      )}

      <section className="sh-step" aria-labelledby="sh-sweep-h">
        <h2 id="sh-sweep-h">Every combination</h2>
        <p className="sh-line">The same test on every circuit up to level 9 in {sweep?.combos ?? '…'} combinations of 023468.</p>
        {sweep ? (
          <div className="sh-table-wrap">
            <table className="sh-table" data-testid="sh-sweep">
              <thead><tr>{SWEEP_COLUMNS.map(([, h]) => <th key={h}>{h}</th>)}</tr></thead>
              <tbody>
                {sweep.rows.map((r) => <tr key={String(r.n)}>{SWEEP_COLUMNS.map(([k]) => <td key={k}>{k === 'n' ? PIECES[Number(r.n)] : typeof r[k] === 'number' ? nf(r[k] as number) : r[k]}</td>)}</tr>)}
              </tbody>
            </table>
          </div>
        ) : <p className="bu-muted">No sweep results here yet.</p>}
      </section>
    </div>
  );
}
