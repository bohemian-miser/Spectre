/**
 * Spectra: the substitution matrix of the tiling and its eigenvalues,
 * diffraction of the tiling's points, and the spectrum of each
 * combination's circuits from its depoked metatiles, with the dimensions
 * it gives checked on drawn patches.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { HEX_TYPES } from '../core/transducer';
import { usePrefersDark } from '../hooks/usePrefersDark';
import { spectrumKind, type ComboSpectrum, type SpectrumKind } from '../lib/spectra/circuitSpectrum';
import { formatFactors, formatPoly, type Factor } from '../lib/spectra/poly';
import { Q15, tilingSpectrum } from '../lib/spectra/substitution';
import { countedTypes, SPECTRUM_RULES, type CircuitScattering, type Diffraction, type Measured, type SweepRow } from './spectra/compute';
import { Heatmap } from './spectra/Heatmap';
import { LogPlot } from './spectra/LogPlot';
import type { SpectraReply, SpectraRequest } from '../workers/spectra.worker';
import '../styles/buildup.css';
import '../styles/spectra.css';

const KIND_TEXT: Record<SpectrumKind, string> = {
  bounded: 'bounded',
  fractal: 'fractal circuits',
  filling: 'filling lines',
  growing: 'growing lines',
};

const nf = (n: number | bigint) => n.toLocaleString('en-US');

interface Hash { r: string; c: string; lv: number }

function readHash(): Hash {
  const q = new URLSearchParams(window.location.hash.replace(/^#\/?/, ''));
  const r = SPECTRUM_RULES.includes(q.get('r') as never) ? (q.get('r') as string) : '128';
  const c = /^\d+$/.test(q.get('c') ?? '') ? (q.get('c') as string) : '000000000';
  const lv = Number(q.get('lv'));
  return { r, c, lv: lv >= 3 && lv <= 5 ? lv : 4 };
}

/** One worker for the page; `ask` sends a request and routes its replies until it is replaced. */
type Ask = SpectraRequest extends infer R ? (R extends unknown ? Omit<R, 'id'> : never) : never;

function useSpectraWorker(): (req: Ask, on: (m: SpectraReply) => void) => () => void {
  const worker = useRef<Worker | null>(null);
  const handlers = useRef(new Map<number, (m: SpectraReply) => void>());
  const next = useRef(1);
  useEffect(() => {
    const w = new Worker(new URL('../workers/spectra.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<SpectraReply>) => handlers.current.get(e.data.id)?.(e.data);
    worker.current = w;
    return () => w.terminate();
  }, []);
  return (req, on) => {
    const id = next.current++;
    handlers.current.set(id, on);
    const send = () => worker.current?.postMessage({ ...req, id } as SpectraRequest);
    if (worker.current) send(); else setTimeout(send, 0);
    return () => handlers.current.delete(id);
  };
}

export default function SpectraPage(): JSX.Element {
  const dark = usePrefersDark();
  const [hash, setHash] = useState<Hash>(readHash);
  useEffect(() => {
    const on = () => setHash(readHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const go = (h: Partial<Hash>) => {
    const n = { ...hash, ...h };
    window.history.replaceState(null, '', `#r=${n.r}&c=${n.c}&lv=${n.lv}`);
    setHash(n);
  };
  const ask = useSpectraWorker();

  const [sweeps, setSweeps] = useState<Record<string, SweepRow[]>>({});
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const stops = SPECTRUM_RULES.map((rule) => ask({ kind: 'sweep', rule }, (m) => {
      if ('sweep' in m) setSweeps((s) => ({ ...s, [rule]: m.sweep }));
      else if ('error' in m) setError(m.error);
    }));
    return () => stops.forEach((s) => s());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [diff, setDiff] = useState<{ data: Diffraction | null; row: number }>({ data: null, row: 0 });
  useEffect(() => {
    setDiff({ data: null, row: 0 });
    return ask({ kind: 'diffraction', level: hash.lv, kMax: 1.2, n: 201 }, (m) => {
      if ('diffraction' in m) setDiff({ data: m.diffraction, row: 201 });
      else if ('row' in m) setDiff((d) => ({ ...d, row: m.row }));
      else if ('error' in m) setError(m.error);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hash.lv]);

  const [meas, setMeas] = useState<{ rows: Measured[]; scattering: CircuitScattering | null | undefined }>({ rows: [], scattering: undefined });
  useEffect(() => {
    setMeas({ rows: [], scattering: undefined });
    return ask({ kind: 'measure', rule: hash.r, combo: hash.c, levels: [2, 3, 4, 5, 6] }, (m) => {
      if ('measured' in m) setMeas((s) => ({ ...s, rows: [...s.rows, m.measured] }));
      else if ('scattering' in m) setMeas((s) => ({ ...s, scattering: m.scattering }));
      else if ('error' in m) setError(m.error);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hash.r, hash.c]);

  const rows = sweeps[hash.r];
  const selected = rows?.find((r) => r.combo === hash.c)?.spectrum ?? null;

  return (
    <div className="bu-page sp-page">
      <header className="bu-head">
        <h1>Spectra</h1>
        <p>
          The methods used on substitution tilings and quasicrystals, applied to the Spectre tiling and to its strands. A substitution has a matrix, and the matrix's eigenvalues give exact growth rates and frequencies. A point set has a diffraction pattern, and sharp peaks in it show long-range order. For the strands, the depoked metatiles give a second matrix, and its eigenvalues are the growth rates of the circuits.
        </p>
      </header>
      {error && <p className="bu-error">{error}</p>}
      <Substitution />
      <DiffractionSection data={diff.data} row={diff.row} level={hash.lv} dark={dark} onLevel={(lv) => go({ lv })} />
      <SweepSection rule={hash.r} combo={hash.c} rows={rows} onRule={(r) => go({ r, c: (sweeps[r]?.[0]?.combo ?? '0'.repeat(9)) })} onCombo={(c) => go({ c })} />
      <ComboSection rule={hash.r} combo={hash.c} spectrum={selected} loading={!rows} measured={meas.rows} scattering={meas.scattering} />
      <Classification sweeps={sweeps} />
    </div>
  );
}

function Substitution(): JSX.Element {
  const s = useMemo(tilingSpectrum, []);
  const counted = useMemo(() => countedTypes(5), []);
  const total = HEX_TYPES.reduce((a, T) => a + counted[T], 0);
  return (
    <section className="bu-section sp-prose" aria-labelledby="sp-sub-h">
      <h2 id="sp-sub-h">The substitution matrix</h2>
      <p>
        Row T counts the children of each type in a supertile of type T (Gamma&rsquo;s slot 2 is empty). A level-n supertile of type T is made of e<sub>T</sub>M<sup>n</sup> tiles of each type.
      </p>
      <div className="sp-scroll">
        <table className="bu-summary-table sp-matrix" data-testid="sp-matrix">
          <thead><tr><th />{HEX_TYPES.map((T) => <th key={T} className="num">{T}</th>)}</tr></thead>
          <tbody>
            {HEX_TYPES.map((T, i) => (
              <tr key={T}><th>{T}</th>{s.matrix[i].map((x, j) => <td key={j} className="num">{x === 0n ? '·' : String(x)}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        Characteristic polynomial: <span className="sp-poly">{formatPoly(s.charPoly)} = {formatFactors(s.factors)}</span>. Its roots are 4 ± √15, ±1 and 0. The factor x⁵ means that from level 5 on, every count is a fixed combination of (4 + √15)<sup>n</sup>, (4 − √15)<sup>n</sup>, 1 and (−1)<sup>n</sup>. The tiles multiply by 4 + √15 ≈ {(4 + Math.sqrt(15)).toFixed(4)} per level, and lengths grow by √(4 + √15) ≈ {Math.sqrt(4 + Math.sqrt(15)).toFixed(4)}.
      </p>
      <p>
        The left eigenvector for 4 + √15 is how often each type occurs (Perron–Frobenius). It lies in Q(√15), solved exactly here, and is set beside the share of each type counted in the drawn level-5 Delta supertile ({nf(total)} hexagons). The right eigenvector is how big a supertile of each type is: all the same except Gamma, which lacks one child.
      </p>
      <table className="bu-summary-table" data-testid="sp-frequency">
        <thead><tr><th>Type</th><th>Frequency</th><th className="num">≈</th><th className="num">Counted, level 5</th><th>Size, against Psi</th></tr></thead>
        <tbody>
          {HEX_TYPES.map((T) => (
            <tr key={T}>
              <td>{T}</td>
              <td className="sp-poly">{Q15.toString(s.frequency[T])}</td>
              <td className="num">{Q15.toNumber(s.frequency[T]).toFixed(5)}</td>
              <td className="num">{(counted[T] / total).toFixed(5)}</td>
              <td className="sp-poly">{Q15.toString(s.size[T])}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function DiffractionSection(props: { data: Diffraction | null; row: number; level: number; dark: boolean; onLevel: (lv: number) => void }): JSX.Element {
  const { data, row, level, dark, onLevel } = props;
  return (
    <section className="bu-section sp-prose" aria-labelledby="sp-diff-h">
      <h2 id="sp-diff-h">Diffraction</h2>
      <p>
        Put one point on each Spectre of a level-n Delta supertile (the image of the tile&rsquo;s own origin) and take I(k) = |Σ<sub>j</sub> e<sup>−2πi k·x<sub>j</sub></sup>|² / N. This is the intensity an X-ray picture of atoms at those points would record. Where the points have long-range order the picture has sharp spots, Bragg peaks, whose I/N grows in proportion to N, so I/N² settles to a constant. Between the spots I/N stays of order 1. Baake, Gähler, Mazáč and Sadun proved that the Spectre tiling&rsquo;s diffraction is pure point: it is <a href="https://arxiv.org/abs/2411.15503">a cut-and-project set</a>, a slice of a four-dimensional lattice through a window with a fractal boundary.
      </p>
      <div className="sp-controls" role="group" aria-label="Level">
        Level{' '}
        {[3, 4, 5].map((lv) => (
          <button key={lv} type="button" className={lv === level ? 'sp-on' : ''} aria-pressed={lv === level} onClick={() => onLevel(lv)}>{lv}</button>
        ))}
      </div>
      {!data && <p className="bu-muted">Summing over the points: row {row} of 201…</p>}
      {data && (
        <div className="sp-pair">
          <Heatmap data={data} dark={dark} />
          <div>
            <p className="bu-muted">
              {nf(data.points)} Spectres, k from −{data.kMax} to {data.kMax} cycles per unit length on each axis. The median I/N over the grid is {data.median.toFixed(2)}. The brightest maxima (one of each ±k pair), each climbed to its top, and the same peak at level {level - 2}. The substitution reflects at every level, so levels two apart are compared.
            </p>
            <table className="bu-summary-table" data-testid="sp-peaks">
              <thead><tr><th className="num">k<sub>x</sub></th><th className="num">k<sub>y</sub></th><th className="num">|k|</th><th className="num">I/N², level {level - 2}</th><th className="num">level {level}</th></tr></thead>
              <tbody>
                {data.peaks.map((p, i) => (
                  <tr key={i}>
                    <td className="num">{p.kx.toFixed(4)}</td>
                    <td className="num">{p.ky.toFixed(4)}</td>
                    <td className="num">{Math.hypot(p.kx, p.ky).toFixed(4)}</td>
                    <td className="num">{p.before.toFixed(4)}</td>
                    <td className="num">{p.at.toFixed(4)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

const poly = (fs: readonly Factor[]) => <span className="sp-poly">{formatFactors(fs)}</span>;

function SweepSection(props: { rule: string; combo: string; rows: SweepRow[] | undefined; onRule: (r: string) => void; onCombo: (c: string) => void }): JSX.Element {
  const { rule, combo, rows, onRule, onCombo } = props;
  return (
    <section className="bu-section sp-prose" aria-labelledby="sp-sweep-h">
      <h2 id="sp-sweep-h">The circuits&rsquo; matrix</h2>
      <p>
        When a combination&rsquo;s <a href="depoke.html">depoked metatiles</a> repeat, so that level n₀ + p has the metatiles of level n₀, the tile counts of all their lines at levels n₀ + jp are B<sup>j</sup>v for one integer matrix B and one vector v. The line counts all satisfy the minimal polynomial of B on v. Every circuit closes in one of finitely many classes (the <a href="buildup.html">catalogue</a>), and each class&rsquo;s tile counts satisfy a divisor of that polynomial. The largest root of the divisor, to the power 1/p, is the class&rsquo;s growth g per level. Its circuits are curves whose length grows by g while their width grows by √(4 + √15), so their dimension is
      </p>
      <p className="sp-formula">D = 2 ln g / ln(4 + √15).</p>
      <p>
        Polynomials are exact and factored over the integers. The search for factors of degree 1 and 2 is complete, so a factor of degree 3 shown here is irreducible. Rules 15, 128 and 258 are listed: for every combination of these three, the depoked metatiles repeat. Click a row for its circuits.
      </p>
      <div className="sp-controls" role="group" aria-label="Rule">
        Rule{' '}
        {SPECTRUM_RULES.map((r) => (
          <button key={r} type="button" className={r === rule ? 'sp-on' : ''} aria-pressed={r === rule} onClick={() => onRule(r)}>{r}</button>
        ))}
      </div>
      {!rows && <p className="bu-muted">Building the depoked metatiles of every combination…</p>}
      {rows && (
        <div className="sp-scroll sp-tall">
          <table className="bu-summary-table sp-sweep" data-testid="sp-sweep">
            <thead><tr><th>Combination</th><th>Kind</th><th className="num">n₀</th><th className="num">p</th><th className="num">Lines</th><th>Line counts satisfy</th><th>Fastest circuits satisfy</th><th className="num">g</th><th className="num">D</th></tr></thead>
            <tbody>
              {rows.map(({ combo: c, spectrum: s }) => (
                <tr key={c} className={c === combo ? 'sp-sel' : ''} onClick={() => onCombo(c)} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') onCombo(c); }}>
                  <td className="sp-mono">{c}</td>
                  {s ? (
                    <>
                      <td>{KIND_TEXT[spectrumKind(s)]}</td>
                      <td className="num">{s.start}</td>
                      <td className="num">{s.period}</td>
                      <td className="num">{s.lines}</td>
                      <td>{poly(s.lineFactors)}</td>
                      <td>{poly(s.circuitFactors)}</td>
                      <td className="num">{s.circuitPerLevel.toFixed(4)}</td>
                      <td className="num">{s.dimension ? s.dimension.toFixed(4) : '0'}</td>
                    </>
                  ) : <td colSpan={8}>no repeat by level 16</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function ComboSection(props: { rule: string; combo: string; spectrum: ComboSpectrum | null; loading: boolean; measured: Measured[]; scattering: CircuitScattering | null | undefined }): JSX.Element {
  const { rule, combo, spectrum: s, loading, measured, scattering } = props;
  return (
    <section className="bu-section sp-prose" aria-labelledby="sp-combo-h">
      <h2 id="sp-combo-h">{rule} · <span className="sp-mono">{combo}</span></h2>
      {loading && <p className="bu-muted">Waiting for the rule&rsquo;s combinations…</p>}
      {!loading && !s && <p>Its depoked metatiles do not repeat by level 16.</p>}
      {s && (
        <>
          <p>
            The depoked metatiles repeat from level {s.start} with period {s.period}, {s.lines} lines. {s.below ? `${s.below} circuits close at levels 0 to ${s.start}, the largest of ${nf(s.belowLargest)} tiles.` : `No circuit closes at level ${s.start} or below.`} After that, every circuit is in one of the classes below, which close again every {s.period === 1 ? 'level' : `${s.period} levels`}. Each row is one class (or several with the same counts), with its tile counts at its first {s.period === 1 ? 'four levels' : 'four closings'} and the shortest recurrence they satisfy.
          </p>
          <div className="sp-scroll sp-tall">
            <table className="bu-summary-table" data-testid="sp-classes">
              <thead><tr><th className="num">First level</th><th>Kind</th><th className="num">Copies</th><th>Tile counts</th><th>Recurrence</th><th className="num">g</th></tr></thead>
              <tbody>
                {[...s.classes].sort((a, b) => b.perLevel - a.perLevel || a.first - b.first).map((c, i) => (
                  <tr key={i}>
                    <td className="num">{c.first}</td>
                    <td>{c.kind}</td>
                    <td className="num">{c.copies}</td>
                    <td className="sp-mono">{c.counts.map((x) => nf(x)).join(', ')}, …</td>
                    <td className="sp-poly">{formatPoly(c.poly)}</td>
                    <td className="num">{c.perLevel.toFixed(4)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="bu-muted">
            Kinds as in the catalogue: <em>inside</em> closes inside a supertile made of depoked children, <em>joins</em> closes while one is depoked, <em>turns</em> is a turn against a turn across an edge.
          </p>
        </>
      )}
      <h3>Measured on drawn patches</h3>
      <p>
        The largest circuit of the drawn hexagon Delta supertile at each level. The patch is built tile by tile and its strands traced, without the depoked metatiles. R is the circuit&rsquo;s radius of gyration: the root mean square distance of its crossings from their centre. The measured dimension is ln(L/L′)/ln(R/R′) against the last level with a larger circuit.
      </p>
      <table className="bu-summary-table" data-testid="sp-measured">
        <thead><tr><th className="num">Level</th><th className="num">Hexagons</th><th className="num">Largest circuit L</th><th className="num">R</th><th className="num">Measured D</th><th className="num">D from the spectrum</th></tr></thead>
        <tbody>
          {measured.map((m) => (
            <tr key={m.level}>
              <td className="num">{m.level}</td>
              <td className="num">{nf(m.tiles)}</td>
              <td className="num">{m.length ? nf(m.length) : 'none'}</td>
              <td className="num">{m.length ? m.gyration.toFixed(2) : ''}</td>
              <td className="num">{m.dimension === null ? '' : m.dimension.toFixed(3)}</td>
              <td className="num">{s ? (s.dimension ? s.dimension.toFixed(4) : '0') : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {measured.length < 5 && <p className="bu-muted">Tracing level {measured.length + 2}…</p>}
      <h3>The circuit&rsquo;s own diffraction</h3>
      <p>
        A second, rougher measurement of the same dimension, using a method from small-angle scattering. Points on a curve of dimension D have a circularly averaged diffraction that falls off like |k|<sup>−D</sup> between the scale of the whole curve and the scale of its spacing. The curve&rsquo;s scales cover a little over one decade here, so the fitted slope is only a rough estimate.
      </p>
      {scattering === undefined && <p className="bu-muted">Waiting for the largest circuit…</p>}
      {scattering === null && <p className="bu-muted">No circuit closes in the levels drawn.</p>}
      {scattering && !Number.isFinite(scattering.slope) && <p className="bu-muted">The largest circuit, {scattering.points} crossings at level {scattering.level}, has a radius of gyration under 30, so 1/R to 1/10 is less than a factor of 3: too short a range to fit.</p>}
      {scattering && Number.isFinite(scattering.slope) && <LogPlot data={scattering} predicted={s?.dimension ?? 0} />}
    </section>
  );
}

function Classification(props: { sweeps: Record<string, SweepRow[]> }): JSX.Element {
  const { sweeps } = props;
  const ready = SPECTRUM_RULES.every((r) => sweeps[r]);
  const groups = useMemo(() => {
    const out = new Map<string, { kind: SpectrumKind; lines: string; circuits: string; g: number; d: number; line: number; count: Record<string, number>; example: string }>();
    for (const r of SPECTRUM_RULES) for (const { combo, spectrum: s } of sweeps[r] ?? []) {
      if (!s) continue;
      const kind = spectrumKind(s);
      // bounded combinations differ only in roots 0 and ±1: one group
      const lines = kind === 'bounded' ? '' : formatFactors(s.lineFactors.filter((f) => f.poly.length > 2));
      const circuits = kind === 'fractal' ? formatFactors(s.circuitFactors.filter((f) => f.poly.length > 2)) : '';
      const key = `${kind}|${lines}|${circuits}`;
      const g = out.get(key) ?? { kind, lines, circuits, g: s.circuitPerLevel, d: s.dimension, line: s.linePerLevel, count: {}, example: `${r} · ${combo}` };
      g.count[r] = (g.count[r] ?? 0) + 1;
      out.set(key, g);
    }
    return [...out.values()].sort((a, b) => b.d - a.d || b.line - a.line);
  }, [sweeps]);
  return (
    <section className="bu-section sp-prose" aria-labelledby="sp-class-h">
      <h2 id="sp-class-h">Classifying every circuit</h2>
      <p>
        Within a combination whose depoked metatiles repeat, the catalogue is already a complete list: finitely many circuits up to level n₀, then finitely many classes, each closing again every p levels with counts given by its recurrence. Across combinations, a class is described by its recurrence&rsquo;s irreducible factors, with their roots, the growth g and the dimension D. Grouping the {ready ? Object.values(sweeps).reduce((a, r) => a + r.length, 0) : '…'} combinations of rules 15, 128 and 258 by the factors with roots other than 0 and ±1:
      </p>
      {!ready && <p className="bu-muted">Waiting for the three rules…</p>}
      {ready && (
        <table className="bu-summary-table" data-testid="sp-groups">
          <thead><tr><th>Kind</th><th>Line factors</th><th>Circuit factors</th><th className="num">Lines grow per level</th><th className="num">g</th><th className="num">D</th>{SPECTRUM_RULES.map((r) => <th key={r} className="num">{r}</th>)}<th>For example</th></tr></thead>
          <tbody>
            {groups.map((g, i) => (
              <tr key={i}>
                <td>{KIND_TEXT[g.kind]}</td>
                <td className="sp-poly">{g.lines || '·'}</td>
                <td className="sp-poly">{g.circuits || '·'}</td>
                <td className="num">{g.line.toFixed(4)}</td>
                <td className="num">{g.g.toFixed(4)}</td>
                <td className="num">{g.d ? g.d.toFixed(4) : '0'}</td>
                {SPECTRUM_RULES.map((r) => <td key={r} className="num">{g.count[r] ?? ''}</td>)}
                <td className="sp-mono">{g.example}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p>
        The tiling&rsquo;s own matrix has roots 4 ± √15, ±1 and 0 only. The other factors (x³ − 3x² − 15x − 1, x² − 34x + 1 per two levels, which is (1 + √2)⁴, and x² − 10x + 1 per two levels, which is (√2 + √3)²) come from the strands and not from the tiling. They are invariants of the patterns. In the combinations with filling lines, the line counts have the root (4 + √15)² per two levels: some lines grow in proportion to the area, so the strands that never close fill the plane.
      </p>
      <h3>Open</h3>
      <ul>
        <li>
          <strong>Proving the dimensions.</strong> Each line of the repeating metatiles becomes one piece of a curve made of smaller copies of the pieces, and the matrix B says which copies make up which piece. That is a graph-directed construction in the sense of Mauldin and Williams. If the pieces meet only at their ends, the curve&rsquo;s Hausdorff dimension is D exactly.
        </li>
        <li>
          <strong>Rules with class 0.</strong> Their depoked metatiles never repeat: bundles of parallel lines round corners widen by two lines every two levels. A matrix over bundles, with widths as weights, would grow polynomially, by a repeated root 1, and needs its own classification.
        </li>
        <li>
          <strong>How many circuits of each size.</strong> With the type frequencies above, the number of circuits of each class per tile is exact, and so is the share of tiles on circuits of any size. For fractal circuits the count of circuits longer than ℓ should fall off like ℓ<sup>−2/D</sup>.
        </li>
        <li>
          <strong>The strands as a point set.</strong> The tiles on one circuit class, or on the lines that never close, form a subset of the tiling. Whether that subset has Bragg peaks of its own, and so is a cut-and-project set with a smaller window, is a question its diffraction can answer.
        </li>
        <li>
          <strong>Shape.</strong> The winding number of a circuit and the area it encloses, class by class, can be computed exactly with the site&rsquo;s exact coordinates.
        </li>
      </ul>
    </section>
  );
}
