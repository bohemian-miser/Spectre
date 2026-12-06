/**
 * How a harmonic certificate's recurrence is built, in six pictures: the
 * tile substitution and its counts; a circuit cut into level-f arcs; one
 * symbol and its image under phi; the count vectors of the first members;
 * the minimal polynomial and its check; where it fails. The certificates are
 * precomputed (`circuit-classes/certificate-page-data.ts`, docs/HARMONIC_PROOF.md).
 */
import { useEffect, useMemo, useState } from 'react';
import { HEX_TYPES } from '../core';
import { ComboPicker, type ComboChoice } from './shapes/ComboPicker';
import { characteristicPolynomial, divide, factorSmall, polyString, substitutionMatrix, tileCounts } from './certificate/math';
import { CountBars, MatrixGrid, Strip, TilePicture, hue, tileColor, type Tile } from './certificate/Pictures';
import { minimalPolynomial } from './harmonicProof/krylov';
import '../styles/shapes.css';
import '../styles/buildup.css';
import '../styles/certificate.css';

const nf = (s: string | number | bigint) => (typeof s === 'string' ? BigInt(s) : s).toLocaleString('en-US');
const EXAMPLES = ['140000001', '000000000'];
const REPO = 'https://github.com/bohemian-miser/Spectre/blob/main';

interface Kid { readonly symbol: number; readonly label: string; readonly chords: number; readonly tiles: number }
interface Member { readonly k: number; readonly level: number; readonly distinct: number; readonly visits: string; readonly length: string; readonly counts: readonly number[]; readonly top: readonly { symbol: number; label: string; count: string; chords: number }[] }
interface Certificate {
  readonly combo: string; readonly f: number; readonly R: number; readonly depth: number;
  readonly root: { readonly length: number; readonly level: number; readonly type: string };
  readonly symbols: number; readonly maxDepth: number;
  readonly pieces: readonly string[];
  readonly arcs: readonly { piece: string; type: string; from: string; to: string; chords: number; symbol: number }[];
  readonly tiles: readonly Tile[];
  readonly strand: readonly { c: [number, number]; piece: string }[];
  readonly image: {
    readonly arc: number; readonly symbol: number; readonly label: string; readonly chords: number; readonly excursion: number;
    readonly hiVisits: readonly { piece: string; chords: number }[];
    readonly kids: readonly Kid[];
    readonly pieceTiles: readonly Tile[];
    readonly strand: readonly { c: [number, number]; kid: number }[];
    readonly sourceTiles: readonly Tile[];
    readonly sourceStrand: readonly [number, number][];
  };
  readonly rows: readonly { symbol: number; label: string; chords: number; image: readonly { symbol: number; label: string; count: number; chords: number }[] }[];
  readonly members: readonly Member[];
  readonly lengths: readonly string[];
  readonly built: readonly number[];
  readonly minpoly: { readonly coefficients: readonly string[]; readonly degree: number; readonly verified: boolean };
  readonly checks: readonly { k: number; predicted: string; matrix: string }[];
}
interface Meander {
  readonly combo: string; readonly f: number;
  readonly a: { length: number; level: number }; readonly b: { length: number; level: number };
  readonly pieces: readonly string[];
  readonly aVisits: readonly string[]; readonly bVisits: readonly string[];
  readonly aTiles: readonly Tile[];
  readonly aStrand: readonly { c: [number, number]; piece: string }[];
  readonly bStrand: readonly { c: [number, number]; piece: string }[];
}

function useJson<T>(url: string | null): { data: T | null; error: string | null } {
  const [state, setState] = useState<{ data: T | null; error: string | null }>({ data: null, error: null });
  useEffect(() => {
    if (!url) return;
    let live = true;
    setState({ data: null, error: null });
    fetch(url)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${r.status}`))))
      .then((d) => live && setState({ data: d as T, error: null }))
      .catch((e) => live && setState({ data: null, error: String(e) }));
    return () => { live = false; };
  }, [url]);
  return state;
}

/** Step 1: the substitution matrix and the tile counts it gives. */
function Substitution(): JSX.Element {
  const S = useMemo(() => substitutionMatrix(), []);
  const counts = useMemo(() => tileCounts(S, HEX_TYPES.indexOf('Delta'), 6), [S]);
  const cp = useMemo(() => characteristicPolynomial(S), [S]);
  const q = useMemo(() => divide(cp, [1n, -8n, 1n]), [cp]);
  const totals = counts.map((r) => r.reduce((a, x) => a + x, 0n));
  // the minimal polynomial of Delta's count vector under S (rows: what each type becomes)
  const mp = useMemo(() => {
    const image = S.map((r) => r.map((c, u) => [u, Number(c)] as [number, number]).filter(([, c]) => c > 0));
    return minimalPolynomial(image, HEX_TYPES.map((t) => (t === 'Delta' ? 1n : 0n)));
  }, [S]);
  const mpPoly = mp.coefficients.map((c) => BigInt(c));
  return (
    <section className="bu-section ce-step" aria-labelledby="ce-1">
      <h2 id="ce-1"><span className="ce-n">1</span> Supertiles: a 9 × 9 matrix</h2>
      <div className="ce-row">
        <figure>
          <MatrixGrid rows={HEX_TYPES} cols={HEX_TYPES} values={S} testid="ce-matrix" />
          <figcaption>S: children of each type in each supertile (SUPER_RULES).</figcaption>
        </figure>
        <figure>
          <table className="ce-table" data-testid="ce-counts">
            <thead><tr><th>level</th>{HEX_TYPES.map((t) => <th key={t}><span className="ce-swatch" style={{ background: tileColor(t) }} />{t.slice(0, 2)}</th>)}<th>tiles</th></tr></thead>
            <tbody>
              {counts.map((r, n) => (
                <tr key={n}><td>{n}</td>{r.map((x, u) => <td key={u}>{nf(x)}</td>)}<td><b>{nf(totals[n])}</b></td></tr>
              ))}
            </tbody>
          </table>
          <figcaption>A Delta at levels 0 to 6: the row e<sub>Δ</sub> S<sup>n</sup>.</figcaption>
        </figure>
      </div>
      <dl className="ce-facts">
        <div><dt>det(xI − S)</dt><dd data-testid="ce-charpoly">{factorSmall(cp).map((f, i) => <span key={i} className="ce-factor">({f})</span>)}</dd></div>
        <div><dt>÷ (x² − 8x + 1)</dt><dd>remainder {q.r.every((x) => x === 0n) ? '0' : polyString(q.r)}</dd></div>
        <div><dt>Delta&rsquo;s counts obey</dt><dd data-testid="ce-delta-minpoly">{factorSmall(mpPoly).map((f, i) => <span key={i} className="ce-factor">({f})</span>)}</dd></div>
        <div><dt>growth a level</dt><dd>4 + √15 = 7.873</dd></div>
      </dl>
    </section>
  );
}

function Steps({ cert }: { cert: Certificate }): JSX.Element {
  const pieceIx = new Map(cert.pieces.map((p, i) => [p, i]));
  const pc = (p: string) => hue(pieceIx.get(p) ?? 0, cert.pieces.length);
  const img = cert.image;
  const kidCol = (i: number) => hue(i, Math.max(2, img.kids.length));
  const imgPieces = [...new Set(img.pieceTiles.map((t) => t.piece))];
  const mp = cert.minpoly.coefficients.map((c) => BigInt(c));
  const L = cert.root.length;
  const f = cert.f;
  return (
    <>
      <section className="bu-section ce-step" aria-labelledby="ce-2">
        <h2 id="ce-2"><span className="ce-n">2</span> A circuit, cut into level-{f} arcs</h2>
        <div className="ce-row">
          <figure>
            <TilePicture tiles={cert.tiles} fill={(t) => `color-mix(in srgb, ${pc(t.piece)} 28%, var(--bg))`} strands={[{ points: cert.strand.map((s) => s.c), colors: cert.strand.map((s) => pc(s.piece)) }]} label={`The ${L} in its level-${f} pieces`} testid="ce-circuit" />
            <figcaption>The {nf(L)} of {cert.combo}, born at level {cert.root.level}, in its {cert.pieces.length} level-{f} pieces.</figcaption>
          </figure>
          <table className="ce-table" data-testid="ce-arcs">
            <thead><tr><th>piece</th><th>type</th><th>in → out</th><th>tiles</th><th>symbol</th></tr></thead>
            <tbody>
              {cert.arcs.map((a, i) => (
                <tr key={i}><td><span className="ce-swatch" style={{ background: pc(a.piece) }} />{a.piece}</td><td>{a.type}</td><td>{a.from} → {a.to}</td><td>{a.chords}</td><td>#{a.symbol}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="ce-cap">Tile counts don&rsquo;t carry a circuit forward. Its arcs do.</p>
      </section>

      <section className="bu-section ce-step" aria-labelledby="ce-3">
        <h2 id="ce-3"><span className="ce-n">3</span> One symbol and its image under φ</h2>
        <div className="ce-row ce-arrow-row">
          <figure>
            <TilePicture tiles={img.sourceTiles} fill={(t) => `color-mix(in srgb, ${tileColor(t.t)} 55%, var(--bg))`} strands={[{ points: img.sourceStrand, colors: img.sourceStrand.map(() => 'var(--text)'), width: 3 }]} label="The arc in its piece" testid="ce-symbol" height={260} />
            <figcaption>Symbol #{img.symbol}: {img.label}, {img.chords} tiles, with its neighbourhood (radius {cert.R}).</figcaption>
          </figure>
          <div className="ce-arrow" aria-hidden>→ φ →</div>
          <figure>
            <TilePicture tiles={img.pieceTiles} fill={(t) => `color-mix(in srgb, ${hue(imgPieces.indexOf(t.piece), imgPieces.length)} 22%, var(--bg))`} strands={[{ points: img.strand.map((s) => s.c), colors: img.strand.map((s) => kidCol(s.kid)) }]} label="Its image two levels up" testid="ce-image" height={260} fitStrands />
            <figcaption>Two levels up: {img.hiVisits.length} level-{f + 2} visits over {imgPieces.length} pieces (side trips {img.excursion} deep), cut back into {img.kids.length} level-{f} arcs.</figcaption>
          </figure>
        </div>
        <Strip items={img.kids.map((_, i) => String(i))} color={(i) => kidCol(Number(i))} label={`${img.kids.length} child arcs in order`} testid="ce-kids" titles={img.kids.map((k) => `#${k.symbol}: ${k.label}, ${k.tiles} tiles`)} />
        <p className="ce-cap">#{img.symbol} → {img.kids.length} symbols, {nf(img.kids.reduce((a, k) => a + k.tiles, 0))} tiles. Same symbol, same image, every time. φ is two levels, so the chain steps two levels.</p>
      </section>

      <section className="bu-section ce-step" aria-labelledby="ce-4">
        <h2 id="ce-4"><span className="ce-n">4</span> Count symbols, apply M, repeat</h2>
        <table className="ce-table" data-testid="ce-mrows">
          <thead><tr><th>A&rsquo;s symbol</th><th>tiles</th><th /><th>arcs in its image</th><th>tiles</th><th>distinct</th></tr></thead>
          <tbody>
            {cert.rows.map((r) => (
              <tr key={r.symbol}>
                <td>#{r.symbol} <small className="bu-muted">{r.label}</small></td><td>{r.chords}</td><td>→</td>
                <td>{nf(r.image.reduce((a, x) => a + x.count, 0))}</td>
                <td>{nf(r.image.reduce((a, x) => a + x.count * x.chords, 0))}</td>
                <td>{nf(r.image.length)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="ce-table-wrap"><table className="ce-table ce-members" data-testid="ce-members">
          <thead><tr><th>k</th><th>level</th><th>symbols used</th><th>arcs</th><th>counts, largest first</th><th>length l · M<sup>k</sup>v</th><th>in the build</th></tr></thead>
          <tbody>
            {cert.members.map((m) => (
              <tr key={m.k}>
                <td>{m.k}</td><td>{m.level}</td><td>{nf(m.distinct)}</td><td>{nf(m.visits)}</td>
                <td className="ce-bars-cell"><CountBars counts={m.counts} testid={`ce-bars-${m.k}`} /></td>
                <td><b>{nf(m.length)}</b></td>
                <td className={m.k === 0 || cert.built[m.k - 1] === Number(m.length) ? 'ce-ok' : ''}>{m.k === 0 ? nf(L) : cert.built[m.k - 1] !== undefined ? nf(cert.built[m.k - 1]) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
        <p className="ce-cap">M is {nf(cert.symbols)} × {nf(cert.symbols)}, closed: no image leaves these symbols.</p>
      </section>

      <section className="bu-section ce-step" aria-labelledby="ce-5">
        <h2 id="ce-5"><span className="ce-n">5</span> {nf(cert.symbols)} symbols, a degree-{mp.length - 1} polynomial</h2>
        <dl className="ce-facts">
          <div><dt>minimal polynomial of v</dt><dd data-testid="ce-minpoly">{factorSmall(mp).map((x, i) => <span key={i} className="ce-factor">({x})</span>)}</dd></div>
          <div><dt>checked</dt><dd>{cert.minpoly.verified ? 'Mᵈv = Σ cᵢ Mⁱv on every coordinate' : 'no'}</dd></div>
        </dl>
        <table className="ce-table" data-testid="ce-checks">
          <thead><tr><th>k</th><th>level</th><th>from the lengths before, by the polynomial</th><th>l · M<sup>k</sup>v</th><th>in the build</th></tr></thead>
          <tbody>
            {cert.checks.map((c) => (
              <tr key={c.k}>
                <td>{c.k}</td><td>{cert.root.level + 2 * c.k}</td><td>{nf(c.predicted)}</td>
                <td className={c.predicted === c.matrix ? 'ce-ok' : 'ce-bad'}>{nf(c.matrix)}</td>
                <td>{cert.built[c.k - 1] !== undefined ? nf(cert.built[c.k - 1]) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="ce-cap">v lives in a small corner of M: {mp.length - 1} dimensions out of {nf(cert.symbols)}. x<sup>k</sup>: the first steps. x − 1: a constant. The rest: the growth.</p>
      </section>
    </>
  );
}

/** Step 6: where it fails. */
function Failure({ m }: { m: Meander }): JSX.Element {
  const ix = new Map(m.pieces.map((p, i) => [p, i]));
  const pc = (p: string) => hue(ix.get(p) ?? 0, m.pieces.length);
  return (
    <section className="bu-section ce-step" aria-labelledby="ce-6">
      <h2 id="ce-6"><span className="ce-n">6</span> Where it fails: {m.combo}</h2>
      <div className="ce-row">
        <figure>
          <TilePicture tiles={m.aTiles} fill={(t) => `color-mix(in srgb, ${pc(t.piece)} 28%, var(--bg))`} strands={[{ points: m.aStrand.map((s) => s.c), colors: m.aStrand.map((s) => pc(s.piece)) }]} label={`The ${m.a.length}`} testid="ce-fail-a" height={260} />
          <figcaption>The {m.a.length} (level {m.a.level}) round one corner of three level-{m.f} pieces.</figcaption>
        </figure>
        <figure>
          <TilePicture tiles={[]} fill={() => 'none'} strands={[{ points: m.bStrand.map((s) => s.c), colors: m.bStrand.map((s) => pc(s.piece)), width: 1.2 }]} label={`The ${m.b.length}`} testid="ce-fail-b" height={260} />
          <figcaption>Its harmonic, the {nf(m.b.length)} (level {m.b.level}), coloured by the same three pieces.</figcaption>
        </figure>
      </div>
      <div className="ce-strips">
        <span>{m.a.length}</span><Strip items={m.aVisits} color={pc} label={`${m.a.length}: pieces in order`} testid="ce-strip-a" />
        <span>{nf(m.b.length)}</span><Strip items={m.bVisits} color={pc} label={`${m.b.length}: pieces in order`} testid="ce-strip-b" />
      </div>
      <p className="ce-cap">Both go back and forth across the corner, in a different order. A map arc by arc can&rsquo;t follow; a whole meander would have to be one symbol.</p>
    </section>
  );
}

export default function CertificatePage(): JSX.Element {
  const base = import.meta.env.BASE_URL;
  const initial = new URLSearchParams(window.location.search).get('combo') ?? EXAMPLES[0];
  const [combo, setCombo] = useState(initial);
  const cert = useJson<Certificate>(EXAMPLES.includes(combo) ? `${base}data/certificate/${combo}.json` : null);
  const meander = useJson<Meander>(`${base}data/certificate/120000001-meander.json`);
  const pick = (c: ComboChoice) => {
    setCombo(c.combo);
    const u = new URL(window.location.href);
    u.searchParams.set('combo', c.combo);
    window.history.replaceState(null, '', u);
  };
  return (
    <div className="bu-page ce-page">
      <header className="bu-head">
        <h1>How a certificate&rsquo;s recurrence is built</h1>
        <p className="bu-muted">Rule 023468. <a href={`${REPO}/docs/HARMONIC_PROOF.md`}>HARMONIC_PROOF.md</a></p>
      </header>
      <Substitution />
      <ComboPicker key={combo} busy={false} onAdd={pick} levels="none" verb="Show" initialCombo={combo} count={false} />
      {!EXAMPLES.includes(combo) && <p className="bu-muted" data-testid="ce-missing">No certificate drawn for {combo}. Drawn: {EXAMPLES.join(', ')}.</p>}
      {cert.error && <p className="bu-error">{cert.error}</p>}
      {EXAMPLES.includes(combo) && !cert.data && !cert.error && <p className="bu-muted">Loading…</p>}
      {cert.data && <Steps cert={cert.data} />}
      {meander.data && <Failure m={meander.data} />}
    </div>
  );
}
