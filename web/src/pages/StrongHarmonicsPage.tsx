/**
 * Strong harmonics: a circuit whose every line, put two levels up, comes out
 * where it should. The page walks through one edge two levels up, the lines
 * of a combination and their matrix, one circuit and its counts, and the
 * sweep over every combination (`strongHarmonics/lines.ts`,
 * `circuit-classes/strong-harmonics-sweep.ts`).
 */
import { useEffect, useMemo, useState } from 'react';
import { HEX_TYPES, buildSystem, flatten, transPt, type HexType } from '../core';
import { HEX_OUTLINE, pointOnEdge, strandPathD, tileCentre, tilePoints } from '../lib/hexBoard';
import { ComboPicker, type ComboChoice } from './shapes/ComboPicker';
import { tileColor } from './certificate/Pictures';
import { RULE, analyse, setup, type Pick, type TilePass } from './strongHarmonics/compute';
import { findMatch, linesAt, type Line } from './strongHarmonics/lines';
import { crossingsOn, metaEdge } from './strongHarmonics/metaEdge';
import '../styles/shapes.css';
import '../styles/buildup.css';
import '../styles/strong.css';

const nf = (x: number) => x.toLocaleString('en-US');
const DEFAULT_COMBO = '110000001';
const lineName = (l: Line) => `${l.type} ${l.from.j}→${l.to.j}${l.from.i || l.to.i ? ` (${l.from.i}, ${l.to.i})` : ''}`;
type Aff = readonly [number, number, number, number, number, number];
const aff = (x: readonly number[]) => x as unknown as Aff;

function box(pts: { x: number; y: number }[], pad = 0.06): string {
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const m = Math.max(x1 - x0, y1 - y0) * pad + 0.5;
  return `${x0 - m} ${y0 - m} ${x1 - x0 + 2 * m} ${y1 - y0 + 2 * m}`;
}

/** A level-k supertile of type T with its tiles, meta-edge `edge` highlighted and the stand-in crossing marked. */
function Supertile({ T, k, edge, standIn, onEdge, testid }: { T: HexType; k: number; edge: number | null; standIn: number | null; onEdge?: (j: number | null) => void; testid: string }): JSX.Element {
  const tiles = useMemo(() => flatten(buildSystem('hex', k)[T]), [T, k]);
  const byId = useMemo(() => new Map(tiles.map((t) => [t.id, t])), [tiles]);
  const centres = tiles.map((t) => tileCentre(t.xform));
  const corners = tiles.flatMap((t) => HEX_OUTLINE.map((p) => transPt(t.xform, p)));
  const vb = box(k === 0 ? corners : [...centres, ...corners]);
  const pieces = edge === null ? [] : metaEdge(T, edge, k);
  const sw = k === 0 ? 0.04 : 0.06 * (k + 1);
  const seg = (path: readonly number[], e: number) => {
    const t = byId.get(path.join('.'))!;
    const a = transPt(t.xform, HEX_OUTLINE[e]), b = transPt(t.xform, HEX_OUTLINE[(e + 1) % 6]);
    return { a, b };
  };
  let dot: { x: number; y: number } | null = null;
  if (edge !== null && standIn !== null) {
    const c = crossingsOn(T, edge, k, RULE)[standIn];
    if (c) {
      const t = byId.get(c.path.join('.'))!;
      const p = pointOnEdge(c.type, RULE, c.edge);
      if (p) dot = transPt(t.xform, p);
    }
  }
  return (
    <svg className="sh-tile" viewBox={vb} data-testid={testid} data-edge={edge ?? ''} data-pieces={pieces.length} role="img" aria-label={`A level-${k} ${T}`}>
      <g>
        {tiles.map((t) => <polygon key={t.id} points={tilePoints(t.xform)} fill={tileColor(t.type)} fillOpacity={0.55} stroke="var(--bg)" strokeWidth={sw * 0.5} />)}
        {pieces.map((p, i) => { const { a, b } = seg(p.path, p.edge); return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--accent)" strokeWidth={sw * 3} strokeLinecap="round" />; })}
        {k === 0 && [0, 1, 2, 3, 4, 5].map((j) => {
          const t = tiles[0];
          const a = transPt(t.xform, HEX_OUTLINE[j]), b = transPt(t.xform, HEX_OUTLINE[(j + 1) % 6]);
          return <line key={j} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={0.25} data-testid={`sh-edge-${j}`} style={{ cursor: 'pointer' }} onMouseEnter={() => onEdge?.(j)} onFocus={() => onEdge?.(j)} tabIndex={0} />;
        })}
        {dot && <circle cx={dot.x} cy={dot.y} r={sw * 4} fill="var(--danger)" stroke="var(--bg)" strokeWidth={sw} />}
      </g>
    </svg>
  );
}

/** The matrix: one row per line, one column per line, shaded by count; rows that don't lift marked. */
function Matrix({ lines, rows, lifts, used, testid }: { lines: readonly Line[]; rows: readonly ((readonly (readonly [number, number])[]) | null)[]; lifts: readonly boolean[]; used: ReadonlySet<number>; testid: string }): JSX.Element {
  const N = lines.length;
  const cell = N > 60 ? 6 : N > 30 ? 11 : 18;
  const head = 4;
  let max = 1;
  for (const r of rows) for (const [, c] of r ?? []) max = Math.max(max, c);
  const size = (N + head) * cell;
  return (
    <svg className="sh-matrix" viewBox={`0 0 ${size} ${size}`} style={{ maxWidth: Math.max(240, size) }} data-testid={testid} data-lines={N} data-lifting={lifts.filter(Boolean).length} role="img" aria-label={`${N} by ${N} matrix`}>
      {lines.map((l, i) => (
        <g key={i}>
          <rect x={0} y={(i + head) * cell} width={head * cell - 2} height={cell - 1} fill={tileColor(l.type)} stroke={lifts[i] ? 'none' : 'var(--danger)'} strokeWidth={lifts[i] ? 0 : 2} opacity={used.has(i) || used.size === 0 ? 1 : 0.35}><title>{`${lineName(l)}${lifts[i] ? '' : ' — does not lift'}`}</title></rect>
          <rect x={(i + head) * cell} y={0} width={cell - 1} height={head * cell - 2} fill={tileColor(l.type)} opacity={0.8} />
          {(rows[i] ?? []).map(([j, c]) => (
            <rect key={j} x={(j + head) * cell} y={(i + head) * cell} width={cell - 1} height={cell - 1} fill={lifts[i] ? 'var(--accent)' : 'var(--danger)'} opacity={0.25 + (0.75 * Math.log1p(c)) / Math.log1p(max)}><title>{`${lineName(l)} uses ${lineName(lines[j])} × ${c}`}</title></rect>
          ))}
        </g>
      ))}
    </svg>
  );
}

/** A vector of counts as a row of cells, the counts written in when they fit. */
function Vector({ values, lines, label, testid, mark }: { values: readonly number[]; lines: readonly Line[]; label: string; testid: string; mark?: readonly boolean[] }): JSX.Element {
  const max = Math.max(1, ...values);
  return (
    <div className="sh-vec-row">
      <span className="sh-vec-label">{label}</span>
      <div className="sh-vec" data-testid={testid} data-sum={values.reduce((a, x) => a + x, 0)}>
        {values.map((x, i) => (
          <span key={i} title={`${lineName(lines[i])}: ${x}`} className={mark && !mark[i] && x ? 'is-bad' : ''} style={{ background: x ? `color-mix(in srgb, ${tileColor(lines[i].type)} ${Math.round(30 + (70 * Math.log1p(x)) / Math.log1p(max))}%, var(--bg))` : undefined }}>{x ? (x < 1000 ? x : '·') : ''}</span>
        ))}
      </div>
    </div>
  );
}

function CircuitPicture({ tiles, failing, testid }: { tiles: readonly TilePass[]; failing: ReadonlySet<number>; testid: string }): JSX.Element {
  if (!tiles.length) return <p className="bu-muted">Too long to draw here.</p>;
  const pts = tiles.map((t) => tileCentre(aff(t.x) as never));
  const runs: { bad: boolean; d: string }[] = [];
  let i = 0;
  while (i < tiles.length) {
    let j = i;
    const bad = failing.has(tiles[i].line);
    while (j < tiles.length && failing.has(tiles[j].line) === bad) j++;
    runs.push({ bad, d: strandPathD(tiles.slice(i, j).map((t) => ({ type: t.t, entry: t.a, exit: t.b, xform: aff(t.x) as never })), RULE) });
    i = j;
  }
  const sw = Math.sqrt(tiles.length) / 40 + 0.08;
  return (
    <svg className="sh-circuit" viewBox={box(pts, 0.08)} data-testid={testid} data-tiles={tiles.length} data-failing-tiles={tiles.filter((t) => failing.has(t.line)).length} role="img" aria-label="The circuit">
      <g>
        {tiles.map((t, k) => <polygon key={k} points={tilePoints(aff(t.x) as never)} fill={tileColor(t.t)} fillOpacity={0.4} stroke="var(--bg)" strokeWidth={0.03} />)}
        {runs.map((r, k) => <path key={k} d={r.d} fill="none" stroke={r.bad ? 'var(--danger)' : 'var(--text)'} strokeWidth={r.bad ? sw * 1.6 : sw} strokeLinecap="round" />)}
      </g>
    </svg>
  );
}

interface Sweep { readonly combos: number; readonly rows: readonly Record<string, number | string>[]; readonly strong: readonly { combo: string; length: number; level: number; n: number; kind: string; harmonic: number | null; mvLength: number | null }[] }

export default function StrongHarmonicsPage(): JSX.Element {
  const base = import.meta.env.BASE_URL;
  const params = new URLSearchParams(window.location.search);
  const [combo, setCombo] = useState(params.get('combo') ?? DEFAULT_COMBO);
  const [n, setN] = useState(Number(params.get('n') ?? 2));
  const [type, setType] = useState<HexType>('Delta');
  const [edge, setEdge] = useState<number | null>(null);
  const [circuit, setCircuit] = useState<string>(params.get('circuit') ?? '60@5');
  const [sweep, setSweep] = useState<Sweep | null>(null);
  useEffect(() => {
    fetch(`${base}data/strong-harmonics/023468.json`).then((r) => (r.ok ? r.json() : null)).then(setSweep).catch(() => setSweep(null));
  }, [base]);

  const s = useMemo(() => setup(combo), [combo]);
  const pick: Pick | undefined = s.circuits.find((c) => `${c.length}@${c.level}` === circuit) ?? s.circuits.find((c) => c.level >= n + 2);
  const res = useMemo(() => (pick && pick.level >= n + 2 ? analyse(s, pick, n) : null), [s, pick, n]);
  // the stand-in crossings for the edge view: the match that lifts the most tile-lines
  const tileMatch = useMemo(() => findMatch(s.states, 0, [], linesAt(s.states, 0)), [s]);
  // the most lines one choice of stand-ins lifts, searched over all lines at once (greedy, in order)
  const bestAll = useMemo(() => {
    const all = linesAt(s.states, n);
    return { kept: findMatch(s.states, n, [], all)?.kept.size ?? 0, of: all.length };
  }, [s, n]);
  const lines = res?.verdict.lifts.lines ?? [];
  const used = new Set(res ? res.verdict.v.flatMap((x, i) => (x ? [i] : [])) : []);
  const failing = new Set(res?.verdict.failing ?? []);
  const vd = res?.verdict;
  const mvLength = vd?.mv ? vd.mv.reduce((a, x, i) => a + x * lines[i].tiles, 0) : null;
  const upMatches = !!(vd?.mv && res?.up?.closed && res.up.counts.every((x, i) => x === vd.mv![i]));
  const standIn = edge === null ? null : tileMatch?.match.get(type, edge, 0) ?? null;
  const hasCrossing = edge !== null && s.states[0][type].perEdge[edge] > 0;
  const choose = (c: ComboChoice) => {
    setCombo(c.combo);
    const u = new URL(window.location.href);
    u.searchParams.set('combo', c.combo);
    window.history.replaceState(null, '', u);
  };

  return (
    <div className="bu-page sh-page">
      <header className="bu-head">
        <h1>Strong harmonics</h1>
      </header>
      <p className="sh-lede">
        A circuit&rsquo;s harmonic is a bigger circuit, two levels up, that follows the same path through the supertiles. This page tests the simplest way that can happen: put a bigger supertile in place of each piece of the circuit, and check that the strand through it comes out where the circuit did.
      </p>
      <ComboPicker key={combo} busy={false} onAdd={choose} levels="none" verb="Show" initialCombo={combo} count={false} />

      <section className="bu-section sh-step" aria-labelledby="sh-edge-h">
        <h2 id="sh-edge-h">One edge, two levels up</h2>
        <p>
          Every supertile is a hexagon too, and its edges are long chains of tile edges. Edge 3 of a tile and edge 3 of the supertile it grows into are the same edge, made longer. Hover an edge of the tile on the left to see which tile edges make it up one and two levels up.
        </p>
        <div className="sh-chips" role="group" aria-label="Tile type">
          {HEX_TYPES.map((t) => <button key={t} type="button" aria-pressed={t === type} className={t === type ? 'is-active' : ''} onClick={() => setType(t)}>{t}</button>)}
        </div>
        <div className="sh-edge-row">
          <figure><Supertile T={type} k={0} edge={edge} standIn={null} onEdge={setEdge} testid="sh-tile0" /><figcaption>A {type} tile</figcaption></figure>
          <figure><Supertile T={type} k={1} edge={edge} standIn={null} testid="sh-tile1" /><figcaption>One level up</figcaption></figure>
          <figure><Supertile T={type} k={2} edge={edge} standIn={standIn} testid="sh-tile2" /><figcaption>Two levels up</figcaption></figure>
        </div>
        <p className="sh-note" data-testid="sh-edge-note">
          {edge === null ? 'Hover an edge of the tile.' : (
            <>
              Edge {edge} of a {type}: {metaEdge(type, edge, 1).length} tile edges one level up, {metaEdge(type, edge, 2).length} two levels up.{' '}
              {hasCrossing
                ? <>A strand crosses it once on the tile and {crossingsOn(type, edge, 2, RULE).length} times on the edge two levels up; the red dot is the crossing chosen to stand for the tile&rsquo;s{standIn === null ? ' (none: no choice lifts every tile-line here)' : ''}.</>
                : <>Under this rule no strand crosses it.</>}
            </>
          )}
        </p>
        <p className="sh-note">
          The chain of tile edges depends only on the edge and the type, not on the combination. How many of them a strand crosses depends on the edge&rsquo;s class. The crossings are numbered in opposite directions one level up and the same direction two levels up, so the stand-in is chosen two levels up.
        </p>
      </section>

      <section className="bu-section sh-step" aria-labelledby="sh-lines-h">
        <h2 id="sh-lines-h">Lines, and where they go two levels up</h2>
        <p>
          A <b>line</b> is one way a strand can pass through a piece. At level 0 the pieces are tiles, and a tile-line is a tile type with the chord the strand takes, in one edge and out another. At level 1 or 2 the pieces are supertiles, and a line runs between two crossings on their border.
        </p>
        <div className="sh-chips" role="group" aria-label="Level of the pieces">
          <span>Pieces at level</span>
          {[0, 1, 2].map((k) => <button key={k} type="button" aria-pressed={k === n} className={k === n ? 'is-active' : ''} onClick={() => setN(k)} data-testid={`sh-n-${k}`}>{k}</button>)}
        </div>
        <p>
          For each line, put the supertile two levels up in its piece&rsquo;s place, and start the strand at the crossing that stands for the line&rsquo;s entry. If it comes out at the crossing that stands for the line&rsquo;s exit, the line <b>lifts</b>. Its row in the grid below counts the lines the strand used on the way, column by column. A row outlined in red does not lift.
        </p>
        {res && (
          <figure>
            <Matrix lines={lines} rows={vd!.lifts.rows} lifts={vd!.lifts.lifts} used={used} testid="sh-matrix" />
            <figcaption>{nf(lines.length)} lines at level {n}; {nf(vd!.lifts.lifts.filter(Boolean).length)} lift with the stand-ins chosen for the circuit below. Faded rows are lines the circuit does not use.</figcaption>
          </figure>
        )}
        {res && (
          <p data-testid="sh-best">
            {bestAll.kept < bestAll.of
              ? <>The search for one choice of stand-ins that lifts every line here finds one lifting {nf(bestAll.kept)} of the {nf(bestAll.of)}. That is why the test is made circuit by circuit. A circuit needs only its own lines to lift, and a choice that does that can exist when no choice works for every line.</>
              : <>Here one choice of stand-ins lifts every one of the {nf(bestAll.of)} lines, so every circuit is a strong harmonic at this level.</>}
          </p>
        )}
      </section>

      <section className="bu-section sh-step" aria-labelledby="sh-circuit-h">
        <h2 id="sh-circuit-h">A circuit</h2>
        <p>
          A circuit is a <b>strong harmonic</b> when one choice of stand-ins lifts every line it uses. Then the strand two levels up is the lifted routes one after another, and counting lines is a multiplication: the circuit&rsquo;s counts times the grid.
        </p>
        <label className="sh-select">
          Circuit{' '}
          <select value={pick ? `${pick.length}@${pick.level}` : ''} onChange={(e) => setCircuit(e.target.value)} data-testid="sh-circuit-select">
            {s.circuits.filter((c) => c.level >= n + 2).map((c) => <option key={`${c.length}@${c.level}`} value={`${c.length}@${c.level}`}>{nf(c.length)} tiles, first closing at level {c.level}</option>)}
          </select>
        </label>
        {res && pick && (
          <>
            <div className="sh-circuit-row">
              <CircuitPicture tiles={res.tiles} failing={failing} testid="sh-circuit" />
              <div className="sh-verdict" data-testid="sh-verdict" data-strong={vd!.strong ? 'yes' : 'no'}>
                <p className="sh-big">{vd!.strong ? 'A strong harmonic' : 'Not a strong harmonic'}</p>
                <p>It uses {vd!.used} of the {lines.length} lines; {vd!.failing.length ? <><b className="sh-bad">{vd!.failing.length}</b> of them do not lift, drawn in red.</> : 'every one lifts.'}</p>
              </div>
            </div>
            <p>Its line counts, then the grid applied to them, then the strand actually walked two levels up from the stand-in of its first crossing:</p>
            <div className="sh-vectors">
              <Vector values={vd!.v} lines={lines} label={`${nf(pick.length)} tiles`} testid="sh-v" mark={vd!.lifts.lifts} />
              {vd!.mv && <Vector values={vd!.mv} lines={lines} label={`grid × counts: ${nf(mvLength ?? 0)} tiles`} testid="sh-mv" />}
              {res.up && <Vector values={res.up.counts} lines={lines} label={res.up.closed ? `walked: ${nf(res.up.length)} tiles` : 'walked: did not close'} testid="sh-up" />}
            </div>
            <p className="sh-note" data-testid="sh-compare">
              {vd!.strong
                ? upMatches
                  ? <>The multiplication and the walk agree, line for line{vd!.kind === 'copy' ? ' — but the strand two levels up is the circuit itself closing again, not a bigger one' : ''}.</>
                  : <>The walk does not agree with the multiplication.</>
                : <>The red lines leave their supertile somewhere else, so the walk need not follow the multiplication{res.up?.closed && upMatches ? ', though here it happens to' : ''}.</>}
            </p>
          </>
        )}
      </section>

      <section className="bu-section sh-step" aria-labelledby="sh-sweep-h">
        <h2 id="sh-sweep-h">Every combination</h2>
        <p>
          The same test on every circuit the foundations sweep found to level 9, in every combination of 023468, with pieces at levels 0, 1 and 2. Where a circuit is a strong harmonic and the build has its harmonic, the last columns say whether some choice of stand-ins gives exactly that harmonic&rsquo;s line counts.
        </p>
        {sweep ? (
          <>
            <table className="sh-table" data-testid="sh-sweep">
              <thead><tr><th>pieces at level</th><th>combinations with one</th><th>circuits tested</th><th>strong harmonics</th><th>M v is the build&rsquo;s harmonic</th><th>…the circuit again</th><th>…another circuit two levels up</th><th>…no circuit</th></tr></thead>
              <tbody>
                {sweep.rows.map((r) => <tr key={String(r.n)}>{['n', 'combosWithStrong', 'tested', 'strong', 'target', 'copy', 'other', 'none'].map((k) => <td key={k}>{typeof r[k] === 'number' ? nf(r[k] as number) : r[k]}</td>)}</tr>)}
              </tbody>
            </table>
            <p className="sh-note">{sweep.combos} of 320 combinations swept so far. &ldquo;The circuit again&rdquo; means M v has the circuit&rsquo;s own length: the lifted routes close up into the same circuit in another place, not a bigger one.</p>
          </>
        ) : <p className="bu-muted">No sweep results here yet.</p>}
      </section>
    </div>
  );
}
