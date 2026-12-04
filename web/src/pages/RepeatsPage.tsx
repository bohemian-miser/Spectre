/**
 * Repeats: a circuit of the hexagon tiling read as a turn word, and the
 * word's repeated stretches layer by layer (`repeats/repeats.ts`), drawn on
 * the circuit's tiles. Pieces of one class share a colour in the picture, the
 * word and the legend; pointing at one lights its copies in all three. Each
 * cut is marked by what holds it where it is, and the runs can be drawn
 * (`repeats/structure.ts`). The address names the circuit and the layer
 * (`?rule=023468&combo=140000001&level=5&tiles=57&layer=2`).
 */
import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { circuitHueColor } from '../core';
import { ComboPicker, type ComboChoice } from './shapes/ComboPicker';
import { crossingLevels, cutLevels } from './repeats/cutLevels';
import { AddressLink } from './repeats/AddressLink';
import { MACHINE_LABEL, hexmachineHref } from './repeats/machine';
import { className, hexturtleHref, programOf } from './repeats/program';
import { DRAWINGS, legendOf, type Piece } from './repeats/repeats';
import { Picture, type PictureMark, type PicturePiece, type PictureRun } from './repeats/Picture';
import { run, type Opened } from './repeats/repeatsJob';
import { CUT_KINDS, oddOf, standsFor, unitOf, type CutKind, type Odd } from './repeats/structure';
import '../styles/shapes.css';
import '../styles/repeats.css';

const RULE = [0, 2, 3, 4, 6, 8];
const PRESETS: readonly { combo: string; circuits: readonly (readonly [level: number, tiles: number])[] }[] = [
  { combo: '140000001', circuits: [[4, 303], [5, 57], [6, 447], [7, 3090]] },
  { combo: '120000001', circuits: [[5, 516]] },
];
const LEVELS = [2, 3, 4, 5, 6, 7];

/** A circuit asked for: a combination and level, and the number of tiles. */
interface Asked extends ComboChoice { readonly tiles: number }

const sameChoice = (a: ComboChoice, b: ComboChoice): boolean => a.subset.join('') === b.subset.join('') && a.combo === b.combo && a.level === b.level;

/** The circuit and layer the address names (`?rule=023468&combo=140000001&level=5&tiles=57&layer=2`), else the 57. */
function fromAddress(): { asked: Asked; layer: number } {
  const q = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
  const num = (k: string, d: number): number => { const v = Number(q.get(k)); return Number.isInteger(v) && v > 0 ? v : d; };
  const rule = q.get('rule') ?? '023468', combo = q.get('combo');
  const layer = num('layer', 1) - 1;
  if (!combo || !/^[0-8]+$/.test(rule) || !/^[0-9a-z]{9}$/.test(combo)) return { asked: { subset: RULE, combo: '140000001', level: 5, tiles: 57 }, layer };
  return { asked: { subset: [...rule].map(Number), combo, level: Math.min(7, num('level', 5)), tiles: num('tiles', 57) }, layer };
}

/** The key copies of a piece share: its class, or the piece itself when it has none. */
const keyOf = (p: Piece, i: number): string => (p.cls === null ? `n${i}` : `c${p.cls}`);
/** A class's colour, as the site colours circuit classes. */
const toneOf = (cls: number | null): CSSProperties | undefined => (cls === null ? undefined : ({ '--tone': circuitHueColor(cls) } as CSSProperties));

/**
 * A layer's pieces as the page shows them: a piece with no copy, in the
 * slice that differs, takes the class and drawing of the piece that stands
 * where it does in the first slice.
 */
function shownAs(pieces: readonly Piece[], odd: Odd | null, n: number): readonly Piece[] {
  const to = standsFor(pieces, odd, n);
  return pieces.map((p, i) => (p.cls === null && to[i] >= 0 && pieces[to[i]].cls !== null ? { ...p, cls: pieces[to[i]].cls, drawing: pieces[to[i]].drawing } : p));
}

function Word(props: { opened: Opened; pieces: readonly Piece[]; odd: Odd | null }): JSX.Element {
  const { opened, pieces } = props;
  const n = opened.word.length;
  const off = new Set(props.odd?.off);
  /** A piece's letters, those that differ marked. */
  const letters = (p: Piece): (string | JSX.Element)[] => {
    const out: (string | JSX.Element)[] = [];
    for (let k = 0, from = 0; k <= p.length; k++) {
      if (k < p.length && off.has((p.start + k) % n) === off.has((p.start + from) % n)) continue;
      const text = Array.from({ length: k - from }, (_, j) => opened.word[(p.start + from + j) % n]).join('');
      out.push(off.has((p.start + from) % n) ? <b key={from} className="rp__off">{text}</b> : text);
      from = k;
    }
    return out;
  };
  return (
    <p className="rp__word" data-testid="rp-word">
      {pieces.map((p, i) => (
        <span key={i} data-piece={i} data-key={keyOf(p, i)} className={`rp__letters${p.cls === null ? ' rp-none' : ''}`} style={toneOf(p.cls)}>
          {letters(p)}
        </span>
      ))}
    </p>
  );
}

const KIND_NAME: Record<CutKind, string> = { end: 'at the end of a repeat', axis: 'between a piece and its copy read backwards', row: 'between copies in a row', slides: 'could slide' };

/** Per class of a layer: the most copies it has in a row, and the most tiles a cut made in the layer at one of its copies could slide. */
function rowsOf(opened: Opened, layer: number): Map<number, { row: number; slides: number }> {
  const pieces = opened.analysis.layers[layer].pieces, cuts = opened.cuts[layer], m = pieces.length;
  const out = new Map<number, { row: number; slides: number }>();
  let run = 1;
  for (let i = 0; i < 2 * m; i++) {
    const p = pieces[i % m], c = cuts[i % m], next = cuts[(i + 1) % m];
    if (p.cls === null) continue;
    let e = out.get(p.cls);
    if (!e) out.set(p.cls, (e = { row: 1, slides: 0 }));
    const inRow = m > 1 && pieces[(i + m - 1) % m].cls === p.cls && (c.kind === 'row' || c.kind === 'slides');
    run = inRow ? Math.min(run + 1, m) : 1;
    e.row = Math.max(e.row, run);
    for (const x of [c, next]) if (x.kind === 'slides' && x.layer === layer) e.slides = Math.max(e.slides, x.left + x.right);
  }
  return out;
}

function Legend(props: { opened: Opened; layer: number; pieces: readonly Piece[]; odd: Odd | null }): JSX.Element {
  const { opened, layer, odd } = props;
  const g = useMemo(() => legendOf(props.pieces), [props.pieces]);
  const rows = useMemo(() => rowsOf(opened, layer), [opened, layer]);
  const kinds = useMemo(() => {
    const count: Record<CutKind, number> = { end: 0, axis: 0, row: 0, slides: 0 };
    if (opened.cuts[layer].length > 1) for (const c of opened.cuts[layer]) count[c.kind]++;
    return count;
  }, [opened, layer]);
  const cuts = useMemo(() => cutLevels(opened.exitLevels, opened.analysis.layers[layer]), [opened, layer]);
  const all = useMemo(() => crossingLevels(opened.exitLevels), [opened]);
  return (
    <div className="rp__legend shapes-tablewrap">
      <table className="shapes-table rp__classes" data-testid="rp-legend">
        <thead>
          <tr><th>piece</th><th>tiles</th><th>copies</th><th>in a row</th><th>slides</th>{DRAWINGS.map((d) => <th key={d}>{d}</th>)}</tr>
        </thead>
        <tbody>
          {g.classes.map((c) => (
            <tr key={c.cls} data-key={`c${c.cls}`} style={toneOf(c.cls)}>
              <td><span className="rp__swatch" />{className(c.cls)}</td>
              <td>{c.length}</td>
              <td>{c.copies}</td>
              <td>{(rows.get(c.cls)?.row ?? 1) > 1 ? rows.get(c.cls)!.row : ''}</td>
              <td>{rows.get(c.cls)?.slides ? (rows.get(c.cls)!.slides >= c.length ? 'any' : rows.get(c.cls)!.slides) : ''}</td>
              {c.drawn.map((v, i) => <td key={i}>{v || ''}</td>)}
            </tr>
          ))}
          {g.unmatched > 0 && (
            <tr className="rp-none">
              <td><span className="rp__swatch" />no copy</td>
              <td>{g.unmatched}</td>
              <td colSpan={7} />
            </tr>
          )}
        </tbody>
      </table>
      <p className="shapes-note rp__kinds" data-testid="rp-kinds">
        {CUT_KINDS.filter((k) => kinds[k]).map((k) => (
          <span key={k}><i className={`rp__mark rp__mark--${k}`} />{kinds[k]} {KIND_NAME[k]}</span>
        ))}
        {odd && <span data-testid="rp-differs-count"><i className="rp__mark rp__mark--differs" />{odd.off.length} {odd.off.length === 1 ? 'tile differs' : 'tiles differ'}</span>}
      </p>
      <table className="shapes-table" data-testid="rp-cuts">
        <thead>
          <tr><th>crossing level</th>{all.map((_, level) => <th key={level}>{level}</th>)}</tr>
        </thead>
        <tbody>
          <tr><td>cuts</td>{all.map((_, level) => <td key={level}>{cuts[level] || ''}</td>)}</tr>
          <tr><td>all crossings</td>{all.map((v, level) => <td key={level}>{v || ''}</td>)}</tr>
        </tbody>
      </table>
    </div>
  );
}

export default function RepeatsPage(): JSX.Element {
  const first = useMemo(fromAddress, []);
  const [choice, setChoice] = useState<ComboChoice>(first.asked);
  const [asked, setAsked] = useState<Asked>(first.asked);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [layer, setLayer] = useState(first.layer);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<{ lengths: number[]; done: boolean }>({ lengths: [], done: false });
  const [boundaries, setBoundaries] = useState(false);
  const [boundaryLevel, setBoundaryLevel] = useState(1);
  const [held, setHeld] = useState(true);
  const [runs, setRuns] = useState(false);
  const [hot, setHot] = useState<{ key: string; piece: string | null } | null>(null);

  // the circuit lengths of the combination chosen, as they are found
  useEffect(() => {
    setFound({ lengths: [], done: false });
    const job = run({ type: 'list', choice }, (r) => {
      if (r.type === 'hit') setFound((f) => ({ ...f, lengths: [...f.lengths, r.length].sort((a, b) => a - b) }));
      else {
        if (r.type === 'error') setError(r.error);
        setFound((f) => ({ ...f, done: true }));
      }
    });
    return () => job.cancel();
  }, [choice]);

  useEffect(() => {
    setBusy(true);
    setError(null);
    const { tiles, ...of } = asked;
    const job = run({ type: 'open', choice: of, length: tiles }, (r) => {
      setBusy(false);
      if (r.type === 'opened') {
        setOpened(r.opened);
        setLayer((l) => Math.min(l, r.opened.analysis.layers.length - 1));
      } else if (r.type === 'error') setError(r.error);
    });
    return () => job.cancel();
  }, [asked]);

  useEffect(() => {
    if (!opened) return;
    const q = new URLSearchParams({ rule: asked.subset.join(''), combo: asked.combo, level: String(asked.level), tiles: String(asked.tiles), layer: String(layer + 1) });
    history.replaceState(null, '', `${location.pathname}?${q}`);
  }, [asked, layer, opened]);

  const over = useCallback((e: { target: EventTarget }) => {
    const el = (e.target as Element).closest?.('[data-key]');
    const key = el?.getAttribute('data-key') ?? null;
    const piece = el?.getAttribute('data-piece') ?? null;
    setHot((h) => (key === null ? null : h && h.key === key && h.piece === piece ? h : { key, piece }));
  }, []);

  const shown = opened && layer < opened.analysis.layers.length ? opened.analysis.layers[layer].pieces : null;
  const odd = useMemo(() => (opened ? oddOf(opened.word, opened.slices) : null), [opened]);
  const seen = useMemo(() => (opened && shown ? shownAs(shown, odd, opened.word.length) : null), [opened, shown, odd]);
  const picture = useMemo(
    () =>
      opened && shown && seen && (
        <Picture
          drawn={opened}
          pieces={seen.map((p, i): PicturePiece => ({ start: p.start, length: p.length, key: keyOf(p, i), tone: p.cls === null ? null : circuitHueColor(p.cls) }))}
          differs={odd?.off}
          boundaryFrom={boundaries ? Math.min(boundaryLevel, opened.choice.level) : null}
          marks={held && shown.length > 1 ? shown.map((p, i): PictureMark => ({ at: p.start, ...opened.cuts[layer][i] })) : undefined}
          runs={runs ? opened.runs.map((r): PictureRun => ({ start: r.start, length: r.length, unit: unitOf(r) })) : undefined}
        />
      ),
    [opened, shown, seen, odd, layer, boundaries, boundaryLevel, held, runs],
  );
  const summary = useMemo(() => {
    if (!opened) return '';
    const n = opened.word.length, s = opened.slices;
    const inRuns = new Uint8Array(n);
    let longest = opened.runs[0];
    for (const r of opened.runs) {
      if (r.length / unitOf(r) > longest.length / unitOf(longest)) longest = r;
      for (let i = 0; i < Math.min(r.length, n); i++) inRuns[(r.start + i) % n] = 1;
    }
    const share = Math.round((100 * inRuns.reduce((a, b) => a + b, 0)) / n);
    return [
      s ? `${s.count} slices of ${s.length}${s.odd === null ? '' : `, one differs in ${s.differs} tile${s.differs === 1 ? '' : 's'}`}` : 'no slices',
      longest ? `${share}% in runs, the longest ${Math.floor(longest.length / unitOf(longest))} × ${(opened.word + opened.word).slice(longest.start, longest.start + unitOf(longest))}` : 'no runs',
    ].join(' · ');
  }, [opened]);
  const word = useMemo(() => opened && seen && <Word opened={opened} pieces={seen} odd={odd} />, [opened, seen, odd]);
  const legendView = useMemo(() => opened && seen && <Legend opened={opened} layer={layer} pieces={seen} odd={odd} />, [opened, seen, odd, layer]);
  const program = useMemo(() => (opened && shown ? programOf(opened.analysis, layer).text : null), [opened, shown, layer]);
  const href = useMemo(() => program && hexturtleHref(program), [program]);
  const machineHref = useMemo(() => program && hexmachineHref(program), [program]);
  const isAsked = (c: ComboChoice, tiles: number): boolean => sameChoice(asked, c) && asked.tiles === tiles;

  return (
    <div className="shapes-page rp" data-testid="repeats-page">
      <h1>Repeats</h1>
      <ComboPicker
        key={`${choice.subset.join('')}-${choice.combo}-${choice.level}`}
        busy={false}
        onAdd={setChoice}
        levels={LEVELS}
        verb="Find circuits of"
        count={false}
        initialRule={choice.subset.join('')}
        initialCombo={choice.combo}
        initialLevel={choice.level}
      />
      <div className="rp__lengths">
        <span className="shapes-note">{choice.subset.join('')} · {choice.combo}, level {choice.level}{found.done ? '' : ' …'}</span>
        <span className="length-chips" data-testid="rp-found">
          {found.lengths.map((tiles) => (
            <button key={tiles} type="button" className={`length-chip${isAsked(choice, tiles) ? ' is-active' : ''}`} onClick={() => setAsked({ ...choice, tiles })}>{tiles}</button>
          ))}
        </span>
        {found.done && !found.lengths.length && <span className="shapes-note">no circuit found</span>}
        {PRESETS.map((p) => (
          <span key={p.combo} className="length-chips">
            <span className="shapes-note">{p.combo}</span>
            {p.circuits.map(([level, tiles]) => {
              const c = { subset: RULE, combo: p.combo, level };
              return <button key={tiles} type="button" className={`length-chip${isAsked(c, tiles) ? ' is-active' : ''}`} onClick={() => { setChoice((was) => (sameChoice(was, c) ? was : c)); setAsked({ ...c, tiles }); }}>{tiles}</button>;
            })}
          </span>
        ))}
      </div>
      {error && <p className="error">{error}</p>}
      {opened && shown && (
        <div className={`rp__body${busy ? ' is-busy' : ''}`} onMouseOver={over} onMouseLeave={() => setHot(null)}>
          {hot && (
            <style>{`.rp [data-key]:not([data-key="${hot.key}"]) { opacity: 0.22; } .rp svg [data-piece="${hot.piece ?? ''}"] .rp__strand { stroke-width: calc(var(--rp-strand) * 1.9); } .rp span[data-piece="${hot.piece ?? ''}"] { outline: 2px solid var(--text); }`}</style>
          )}
          <div className="rp__bar">
            <span className="rp__layers" role="group" aria-label="Layer">
              layer
              {opened.analysis.layers.map((_, i) => (
                <button key={i} type="button" aria-pressed={i === layer} onClick={() => setLayer(i)} data-testid={`rp-layer-${i + 1}`}>{i + 1}</button>
              ))}
            </span>
            <label><input type="checkbox" checked={boundaries} onChange={(e) => setBoundaries(e.target.checked)} data-testid="rp-boundaries" /> supertile boundaries, level</label>
            <select value={boundaryLevel} onChange={(e) => setBoundaryLevel(Number(e.target.value))} aria-label="Boundary level">
              {Array.from({ length: opened.choice.level }, (_, i) => <option key={i}>{i + 1}</option>)}
            </select>
            <label title="A dot where a repeat ends or a piece meets its backwards copy; a small dot between copies in a row; a ring, and a band, where the cut could slide"><input type="checkbox" checked={held} onChange={(e) => setHeld(e.target.checked)} data-testid="rp-held" /> what holds each cut</label>
            <label><input type="checkbox" checked={runs} onChange={(e) => setRuns(e.target.checked)} data-testid="rp-runs" /> runs</label>
            <span className="shapes-note">{opened.choice.subset.join('')} · {opened.choice.combo}: {opened.word.length} tiles in a level-{opened.choice.level} {opened.root}</span>
            <span className="shapes-note" data-testid="rp-summary">{summary}</span>
            {href && <a href={href} target="_blank" rel="noreferrer" data-testid="rp-hexturtle">open in hexturtle</a>}
            {machineHref && <a href={machineHref} target="_blank" rel="noreferrer" data-testid="rp-hexmachine">{MACHINE_LABEL.pieces}</a>}
            <AddressLink drawn={opened} testId="rp-address" />
          </div>
          <div className="rp__main">
            {picture}
            <div className="rp__side">
              {legendView}
              {word}
            </div>
          </div>
        </div>
      )}
      {!opened && busy && <p className="shapes-note">Computing…</p>}
    </div>
  );
}
