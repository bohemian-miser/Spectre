/**
 * Strong harmonics: pick a circuit and test it at each base level k. Its
 * pieces at level k are the lines of the level-k metatiles it runs through
 * (at k = 0, a tile type and the chord the strand takes through it). Grow
 * each two levels and follow the strand: where the type's level-(k + 2)
 * metatile is its level-k one, crossing i stands for crossing i and the line
 * passes when the strand comes out at its own exit; elsewhere it passes when
 * the strand comes out at the crossing matched to its exit. Every base level
 * is tested at once and shown as a row of chips; the first that passes is
 * shown in detail. The page draws the circuit with the failing pieces in
 * red, the matrix of what each grown piece passes through, the circuit's
 * counts times that matrix beside the strand actually walked two levels up,
 * and the sweep over every combination (`strongHarmonics/lines.ts`,
 * `compute.ts`, `repeat.ts`).
 *
 * A strand can also be picked from the Explorer's infinite view
 * (`CircuitPicker`): one that closes is that circuit, and one that doesn't
 * close by the top level is an open strand, of which a stretch is tested the
 * same way (`pickStrand.ts`).
 *
 * State in the address: `?rule=023468&combo=110000001&level=5&tiles=57`,
 * `&n=2` for a base level picked by hand, or `&strand=3.0.5.1e2` for the
 * strand entering by edge 2 the tile at slot path 3.0.5.1 from the level-4
 * ancestor of the Explorer's world.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { rgbToCss, transPt, unrootedEngineFor, type Affine } from '../core';
import { HEX_CENTRE, HEX_OUTLINE, chordD, pointOnEdge, strandPathD, tileCentre, tilePoints } from '../lib/hexBoard';
import { ComboPicker, type ComboChoice } from './shapes/ComboPicker';
import { tileColor } from './certificate/Pictures';
import { ALL_LINES, analyse, baseLevels, setup, testAt, tilesOf, type LevelResult, type Result, type Setup, type TilePass } from './strongHarmonics/compute';
import { LineCounter, type Line, type Lifts } from './strongHarmonics/lines';
import { edgeOfPos, offsets } from './harmonicProof/simulation';
import type { State } from './period/period';
import { EdgeNumbers } from './strongHarmonics/SupertilePicture';
import { META_LEVELS, MetatileGrid } from './strongHarmonics/MetatileGrid';
import { pickStrand, worldAncestors, type PickedStrand } from './strongHarmonics/pickStrand';
import { CircuitPicker, circuitPalette, type PickedTile } from './strongHarmonics/CircuitPicker';
import { INFINITE_SEED } from './explorer/locate';
import '../styles/shapes.css';
import '../styles/buildup.css';
import '../styles/strong.css';

const nf = (x: number) => x.toLocaleString('en-US');
const LEVELS = [4, 5, 6];
const ID: Affine = [1, 0, 0, 0, 1, 0];
const aff = (x: readonly number[]) => x as unknown as Affine;
const PIECES = ['tiles', 'level-1 supertiles', 'level-2 supertiles'];

type Named = PickedTile;
interface PageState { rule: string; combo: string; level: number; tiles: number | null; n: number | null; strand: Named | null }
const DEFAULT: PageState = { rule: '023468', combo: '110000001', level: 5, tiles: 57, n: null, strand: null };
const strandText = (x: Named) => `${x.path.join('.')}e${x.edge}`;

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
    n: num('n', 0, 9),
    strand: ((m) => (m && named ? { path: m[1].split('.').map(Number), edge: Number(m[2]) } : null))(/^((?:[0-7]\.)*[0-7])e([0-5])$/.exec(q.get('strand') ?? '')),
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

/** Matrices with more lines than this show only the circuit's lines as rows, and as columns the lines the circuit, its sum or its walk use. */
const MATRIX_ALL = ALL_LINES;

/** One line for every base level: where the pick is a strong harmonic. */
function summaryOf(levels: readonly LevelResult[], open: boolean): string {
  if (!levels.length) return 'No base level to test.';
  const pass = levels.filter((r) => r.strong).map((r) => r.k);
  const top = levels[levels.length - 1].k;
  const what = open ? 'Open strand' : 'Strong harmonic';
  if (!pass.length) return open ? `Open strand: some line fails at every level up to L${top}` : `Not strong at any level up to L${top}`;
  const from = pass[0];
  const ls = pass.map((k) => `L${k}`).join(', ');
  if (pass.length === top - from + 1) return `${what} from level ${from}: every line lifts at ${ls}`;
  return `${what} at ${ls}; fails at ${levels.filter((r) => !r.strong && r.k > from).map((r) => `L${r.k}`).join(', ')}`;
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
function reasonOf(states: readonly State[], lifts: Lifts, i: number, identity: ReadonlySet<string>): string | null {
  if (lifts.lifts[i]) return null;
  const n = lifts.n, l = lifts.lines[i];
  if (identity.has(l.type)) return 'same metatile two levels up, but the strand comes out at another crossing';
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
  const reasons = useMemo(() => lines.map((_, i) => reasonOf(setupStates, vd.lifts, i, vd.identity)), [setupStates, vd.lifts, vd.identity, lines]);
  const walked = res.up?.closed ? res.up.counts : null;
  // a large matrix keeps only the lines in play
  const shown = useMemo(() => (N <= MATRIX_ALL ? lines.map((_, i) => i) : lines.flatMap((_, i) => (vd.v[i] || vd.mv?.[i] || walked?.[i] ? [i] : []))), [N, lines, vd.v, vd.mv, walked]);
  const rowsShown = useMemo(() => (N <= MATRIX_ALL ? shown : shown.filter((i) => vd.v[i])), [N, shown, vd.v]);
  const tilesOfVec = (w: readonly number[]) => w.reduce((a, x, i) => a + x * lines[i].tiles, 0);
  const shade = (c: number, bad: boolean): CSSProperties | undefined => (c ? { background: `color-mix(in srgb, ${bad ? 'var(--danger)' : 'var(--accent)'} ${Math.round(18 + (50 * c) / max)}%, var(--panel))` } : undefined);
  const hl = hover;
  const icon = (i: number, size?: number) => <LineIcon line={lines[i]} n={n} rule={rule} states={setupStates} size={size} />;
  return (
    <div className="sh-mm-wrap" data-testid="sh-matrix" data-lines={N} data-shown={shown.length} data-rows={rowsShown.length} data-failing={lifts.filter((x) => !x).length} onMouseLeave={() => onHover(null)}>
      <table className="sh-mm">
        <thead>
          <tr>
            <th className="sh-mm__vh" title="How many times the circuit uses each tile-line">in circuit</th>
            <th />
            <th />
            {shown.map((j) => <th key={j} className={`sh-mm__col${hl === j ? ' is-on' : ''}`} title={lineName(lines[j], n)}>{icon(j, 26)}</th>)}
          </tr>
        </thead>
        <tbody>
          {rowsShown.map((i) => {
            const l = lines[i];
            const bad = !lifts[i];
            const why = reasons[i];
            const title = `${lineName(l, n)}${why ? `: ${why}` : ''}`;
            return (
              <tr key={i} className={`${bad ? 'is-bad' : ''}${hl === i ? ' is-on' : ''}${vd.v[i] ? ' is-used' : ''}`} onMouseEnter={() => onHover(i)} data-testid={`sh-row-${i}`} data-bad={bad ? 'yes' : 'no'} title={title}>
                <td className="sh-mm__v" data-testid={`sh-v-${i}`}>{vd.v[i] || ''}</td>
                <td className="sh-mm__op">{vd.v[i] ? '×' : ''}</td>
                <th className="sh-mm__row">{icon(i)}</th>
                {shown.map((j) => { const c = grid[i][j]; return <td key={j} className={`sh-mm__c${hl === j ? ' is-col' : ''}`} style={shade(c, bad)}>{c || ''}</td>; })}
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="sh-mm__sum" data-testid="sh-mv" data-sum={vd.mv ? vd.mv.reduce((a, x) => a + x, 0) : ''}>
            <th colSpan={3}>= sum <span className="sh-mm__tiles">{vd.mv ? `${nf(tilesOfVec(vd.mv))} tiles` : ''}</span></th>
            {shown.map((j) => <td key={j} className={hl === j ? 'is-col' : ''}>{vd.mv ? vd.mv[j] || '' : '–'}</td>)}
          </tr>
          <tr className="sh-mm__walk" data-testid="sh-up" data-sum={walked ? walked.reduce((a, x) => a + x, 0) : ''} data-mismatches={walked && vd.mv ? walked.filter((x, j) => x !== vd.mv![j]).length : ''}>
            <th colSpan={3}>walked <span className="sh-mm__tiles">{walked ? `${nf(res.up!.length)} tiles` : res.up ? 'did not close' : ''}</span></th>
            {shown.map((j) => {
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
function Thumb({ tiles, color }: { tiles: readonly TilePass[]; color?: string }): JSX.Element {
  if (!tiles.length) return <span className="sh-thumb is-none" aria-hidden="true">…</span>;
  const step = Math.max(1, Math.floor(tiles.length / 400));
  const pts = tiles.filter((_, i) => i % step === 0).map((t) => tileCentre(aff(t.x)));
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const side = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + 2;
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2;
  return (
    <svg className="sh-thumb" viewBox={`${cx - side / 2} ${cy - side / 2} ${side} ${side}`} aria-hidden="true">
      <path d={`M${pts.map((p) => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join('L')}Z`} strokeWidth={side / 30} style={color ? { stroke: color } : undefined} />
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
  // a base level picked by hand, for the pick it was picked on (null: the one the page opened on)
  const [chosen, setChosen] = useState<{ key: string | null; k: number } | null>(first.n === null ? null : { key: null, k: first.n });
  const [hover, setHover] = useState<number | null>(null);
  // a strand picked from the tiling, the tap that picked it, and whether the tiling is open
  const [named, setNamed] = useState<Named | null>(first.strand);
  const [tapped, setTapped] = useState<readonly [number, number, number, number] | null>(null);
  const [tiling, setTiling] = useState(false);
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
  // each circuit's colour, the same in the tiling, the chips and the metatiles
  const colours = useMemo(() => circuitPalette(s ? s.circuits.map((c) => c.length) : []), [s]);
  const circuitCss = (length: number) => rgbToCss(colours(length));
  const picked = useMemo((): { strand: PickedStrand | null; error: string | null } => {
    if (!s || !named) return { strand: null, error: null };
    try { return { strand: pickStrand(s, worldAncestors(unrootedEngineFor(INFINITE_SEED, 'hex'), named.path, s.states.length - 1), named.edge), error: null }; } catch (e) { return { strand: null, error: String((e as Error).message ?? e) }; }
  }, [s, named]);
  const strand = picked.strand;
  // a strand that closes as one of the circuits offered is that circuit
  const chipOf = (x: PickedStrand) => (x.closed ? s?.circuits.find((c) => c.length === x.pick.length) : undefined);
  const own = strand && !chipOf(strand) ? strand.pick : undefined;
  const pick = own ?? (s ? s.circuits.find((c) => c.length === tiles) ?? s.circuits[0] : undefined);
  // every base level the pick can be tested at, each tested
  const levels = useMemo((): LevelResult[] => (s && pick ? baseLevels(s, pick).map((k) => testAt(s, pick, k)) : []), [s, pick]);
  const pickKey = pick ? `${ruleText}.${choice.combo}.${pick.level}.${pick.length}.${pick.open ? 'open' : ''}` : '';
  const firstKey = useRef<string | null>(null);
  if (firstKey.current === null && pickKey) firstKey.current = pickKey;
  const handK = chosen && (chosen.key ?? firstKey.current) === pickKey && levels.some((r) => r.k === chosen.k) ? chosen.k : null;
  const n = handK ?? levels.find((r) => r.strong)?.k ?? 0;
  const pickFrom = useCallback((tile: PickedTile, seed: readonly [number, number, number, number]) => {
    setNamed(tile);
    setTapped(seed);
  }, []);
  // a strand that closes as one of the circuits offered selects its chip
  useEffect(() => { const c = strand && chipOf(strand); if (c) setTiles(c.length); }, [strand]);
  const res = useMemo(() => (s && pick ? analyse(s, pick, n) : null), [s, pick, n]);
  const ownThumb = useMemo(() => (s && own && own.length <= 20000 ? tilesOf(s, own, 0, new LineCounter(s.u, 0)) : []), [s, own]);
  const thumbs = useMemo(() => {
    if (!s) return new Map<number, TilePass[]>();
    const counter = new LineCounter(s.u, 0);
    return new Map(s.circuits.map((c) => [c.length, c.length <= 20000 ? tilesOf(s, c, 0, counter) : []]));
  }, [s]);
  // the strands the circuit runs along, at each level, as `${type}|${lower border position}`
  const used = useMemo((): Set<string>[] | null => {
    if (!s || !pick || pick.length > 300000) return null;
    // a circuit that closes at level L lies inside one level-L supertile, so runs along no strand of a level-L or higher supertile
    return [0, ...META_LEVELS].map((k) => new Set(k < pick.level ? s.u.rawAt(pick.level, pick.type ?? 'Delta', pick.passes, k).map((v) => `${v.type}|${Math.min(v.enter, v.exit)}`) : []));
  }, [s, pick]);

  useEffect(() => {
    const q = new URLSearchParams({ rule: ruleText, combo: choice.combo, level: String(choice.level) });
    if (pick) q.set('tiles', String(pick.length));
    if (handK !== null) q.set('n', String(handK));
    if (named) q.set('strand', strandText(named));
    window.history.replaceState(null, '', `${window.location.pathname}?${q}`);
  }, [ruleText, choice, pick, handK, named]);
  useEffect(() => setHover(null), [pick, n, choice]);

  const vd = res?.verdict;
  const lines = vd?.lifts.lines ?? [];
  const failing = new Set(vd?.failing ?? []);
  const usedCount = vd?.used ?? 0;
  const hoverReason = res && hover !== null ? reasonOf(s!.u.states, res.verdict.lifts, hover, res.verdict.identity) : null;
  const unit = n === 0 ? 'tile-line' : `L${n} line`;
  const summary = summaryOf(levels, !!pick?.open);
  const firstPass = levels.find((r) => r.strong)?.k ?? null;

  return (
    <div className="bu-page sh-page" data-testid="strong-page">
      <header className="bu-head">
        <h1>Strong harmonics</h1>
      </header>

      <section className="sh-step" aria-labelledby="sh-pick-h">
        <h2 id="sh-pick-h">A circuit</h2>
        <ComboPicker key={`${ruleText}-${choice.combo}-${choice.level}`} busy={false} onAdd={(c) => { setChoice(c); setTiles(null); setNamed(null); setTapped(null); }} levels={LEVELS} verb="Find circuits of" count={false} initialRule={ruleText} initialCombo={choice.combo} initialLevel={choice.level} />
        {made.error && <p className="error" data-testid="sh-error">{made.error}</p>}
        {s && (
          <div className="sh-circuits" data-testid="sh-circuits" data-combo={choice.combo} data-count={s.circuits.length}>
            {s.circuits.map((c) => (
              <button key={c.length} type="button" className={`sh-cchip${c === pick ? ' is-active' : ''}`} aria-pressed={c === pick} data-tiles={c.length} onClick={() => { setTiles(c.length); setNamed(null); setTapped(null); }} title={`${nf(c.length)} tiles, closes at level ${c.level}`}>
                <Thumb tiles={thumbs.get(c.length) ?? []} color={circuitCss(c.length)} />
                <span>{nf(c.length)}</span>
              </button>
            ))}
            {!s.circuits.length && <span className="bu-muted">No circuits up to level {choice.level}.</span>}
            {own && (
              <button type="button" className={`sh-cchip${own === pick ? ' is-active' : ''}`} aria-pressed={own === pick} data-tiles={own.length} data-testid="sh-own-chip" onClick={() => setTiling(true)} title={strand!.closed ? `${nf(own.length)} tiles, closes in a level-${own.level} ${own.type}` : `open strand: ${nf(own.length)} tiles walked`}>
                <Thumb tiles={ownThumb} color={strand!.closed ? circuitCss(own.length) : undefined} />
                <span>{strand!.closed ? nf(own.length) : 'open'}</span>
              </button>
            )}
            <button type="button" className="sh-cchip sh-cchip--pick" aria-pressed={tiling} onClick={() => setTiling((t) => !t)} data-testid="sh-pick-tiling">Pick from the tiling</button>
          </div>
        )}
        {strand && (
          <p className="sh-open-note" data-testid="sh-strand-note" data-closed={strand.closed ? 'yes' : 'no'} data-tiles={strand.pick.length} data-level={strand.closed ? strand.pick.level : strand.reach}>
            {strand.closed
              ? chipOf(strand) ? `Closed strand: the ${nf(strand.pick.length)}-tile circuit.` : `Closed strand: ${nf(strand.pick.length)} tiles, closing in a level-${strand.pick.level} ${strand.pick.type}.`
              : `Open strand: first ${nf(strand.pick.length)} tiles walked, does not close by level ${strand.reach}.`}
          </p>
        )}
        {picked.error && <p className="error" data-testid="sh-strand-error">{picked.error}</p>}
        {tiling && s && <CircuitPicker subset={rule} combo={choice.combo} colours={colours} seed={tapped} onPick={pickFrom} onClose={() => setTiling(false)} />}
        {pick && (
          <div className="sh-levels" data-testid="sh-levels" data-first-pass={firstPass ?? ''} data-shown={n}>
            <p className="sh-summary" data-testid="sh-summary">{summary}</p>
            <div className="sh-chips sh-kchips" role="group" aria-label="Base level">
              {levels.map((r) => (
                <button key={r.k} type="button" aria-pressed={r.k === n} className={`${r.k === n ? 'is-active' : ''} ${r.strong ? 'is-pass' : 'is-fail'}`} data-testid={`sh-k-${r.k}`} data-strong={r.strong ? 'yes' : 'no'} data-failing={r.failing} data-used={r.used} data-same={r.identity.size}
                  onClick={() => setChosen({ key: pickKey, k: r.k })}
                  title={`${r.strong ? `all ${r.used} lines lift` : `${r.failing} of ${r.used} lines fail`}${r.identity.size ? `; ${r.identity.size === 9 ? 'every type' : [...r.identity].join(', ')}: same metatile at L${r.k + 2}` : ''}`}>
                  L{r.k} {r.strong ? '✓' : '✗'}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      {s && (
        <section className="sh-step" aria-labelledby="sh-meta-h">
          <h2 id="sh-meta-h">Metatiles</h2>
          <p className="mtg-key" data-testid="sh-meta-key">
            <span><svg width="44" height="22" viewBox="-0.3 -0.32 1.3 0.64" aria-hidden="true"><EdgeNumbers T="Delta" j={0} at={{ x: 0, y: 0 }} out={{ x: 1, y: 0 }} size={0.36} rule={[3]} /></svg> edge index 0–5, then the edge number from the picker (filled: in the rule)</span>
            <span>{pick && !pick.open && <i className="sh-swatch" style={{ background: circuitCss(pick.length) }} />}Thick: strands the {pick?.open ? 'open strand' : `${pick ? `${nf(pick.length)}-tile ` : ''}circuit`} runs along</span>
            <span>Hover a metatile for its supertile, a line for its strand</span>
          </p>
          <MetatileGrid u={s.u} rule={rule} used={used} combo={`${ruleText}.${choice.combo}`} halo={pick && !pick.open ? circuitCss(pick.length) : null} />
        </section>
      )}

      {res && pick && vd && (
        <section className="sh-step" aria-labelledby="sh-tiles-h">
          <h2 id="sh-tiles-h">The circuit&rsquo;s tiles{n ? `, by L${n} line` : ''}</h2>
          <p className="sh-line">{n === 0 ? 'Grow each tile two levels: red tiles come out on the wrong crossing.' : `Grow each L${n} line two levels: red tiles lie on lines that come out on the wrong crossing.`}</p>
          <div className="sh-circuit-row">
            <CircuitPicture tiles={res.tiles} rule={rule} failing={failing} hover={hover} onHover={setHover} testid="sh-circuit" />
            <div className="sh-verdict" data-testid="sh-verdict" data-strong={vd.strong ? 'yes' : 'no'} data-tiles={pick.length} data-open={pick.open ? 'yes' : 'no'} data-failing={vd.failing.length} data-used={usedCount}>
              <p className="sh-big">{nf(pick.length)} tiles, {usedCount} {unit}s</p>
              <p data-testid="sh-verdict-line">
                {pick.open
                  ? vd.strong ? <>Every {unit} of the stretch passes.</> : <><b className="sh-bad">{vd.failing.length} of {usedCount}</b> {unit}s of the stretch fail.</>
                  : vd.strong
                    ? <>Every {unit} passes: a strong harmonic.</>
                    : <><b className="sh-bad">{vd.failing.length} of {usedCount}</b> {unit}s fail, so this is not a strong harmonic.</>}
              </p>
              <p className="sh-hover" data-testid="sh-hover">
                {hover !== null && lines[hover] ? (
                  <><LineIcon line={lines[hover]} n={n} rule={rule} states={s!.u.states} size={20} /> {lineName(lines[hover], n)}: {vd.v[hover] ? `${vd.v[hover]} in the circuit` : 'not in the circuit'}{hoverReason ? <>; <span className="sh-bad">{hoverReason}</span></> : vd.identity.has(lines[hover].type) ? '; same metatile two levels up, passes' : '; passes'}.</>
                ) : <span className="bu-muted">Hover a tile or a row of the matrix.</span>}
              </p>
            </div>
          </div>
        </section>
      )}

      {res && vd && (
        <section className="sh-step" aria-labelledby="sh-matrix-h">
          <h2 id="sh-matrix-h">The matrix, {unit}s</h2>
          <p className="sh-line">Each row: grow this {unit} two levels and follow the strand; the numbers count the {unit}s it passes through. Multiply each row by the circuit&rsquo;s count and add down the columns.{lines.length > MATRIX_ALL ? ` Only the ${unit}s in use are shown, of ${nf(lines.length)}.` : ''}</p>
          <Product setupStates={s!.u.states} rule={rule} res={res} hover={hover} onHover={setHover} />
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
