/**
 * Repeats: a circuit of the hexagon tiling read as a turn word, and the
 * word's repeated stretches layer by layer (`repeats/repeats.ts`), drawn on
 * the circuit's tiles. Pieces of one class share a colour in the picture, the
 * word and the legend; pointing at one lights its copies in all three. The
 * address names the circuit and the layer
 * (`?rule=023468&combo=140000001&level=5&tiles=57&layer=2`).
 */
import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { PanZoom } from '../components';
import { circuitHueColor } from '../core';
import { ComboPicker, type ComboChoice } from './shapes/ComboPicker';
import { crossingLevels, cutLevels } from './repeats/cutLevels';
import { className, hexturtleHref, programOf } from './repeats/program';
import { DRAWINGS, legend, type Piece } from './repeats/repeats';
import { run, type Opened } from './repeats/repeatsJob';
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

/** The picture, in the shared pan and zoom surface. */
function Picture(props: { opened: Opened; pieces: readonly Piece[]; boundaryFrom: number | null }): JSX.Element {
  const { opened, pieces, boundaryFrom } = props;
  const n = opened.word.length;
  const drawn = useMemo(
    () =>
      pieces.map((p, i) => {
        let tiles = '', strand = '';
        for (let k = 0; k < p.length; k++) {
          const t = (p.start + k) % n;
          tiles += opened.outlines[t];
          strand += k ? opened.strands[t].replace(/^M \S+ \S+ /, ' ') : opened.strands[t];
        }
        return (
          <g key={i} data-piece={i} data-key={keyOf(p, i)} className={`rp__piece${p.cls === null ? ' rp-none' : ''}`} style={toneOf(p.cls)}>
            <path d={tiles} className="rp__tiles" />
            <path d={strand} className="rp__strand" />
          </g>
        );
      }),
    [opened, pieces, n],
  );
  // a cut: the first tile of each piece, marked where the strand enters it
  const cuts = useMemo(
    () => (pieces.length < 2 ? '' : pieces.map((p) => { const m = /^M (\S+) (\S+)/.exec(opened.strands[p.start]); return m ? `M${m[1]} ${m[2]}h0` : ''; }).join('')),
    [opened, pieces],
  );
  const bounds = useMemo(
    () => boundaryFrom !== null && opened.boundaries.map((d, level) => (level >= boundaryFrom && d ? <path key={level} d={d} className="rp__boundary" strokeWidth={0.07 + 0.04 * (level - boundaryFrom)} /> : null)),
    [opened, boundaryFrom],
  );

  return (
    <PanZoom className="rp__picture" fitBounds={opened.box} fitKey={`${opened.choice.combo}/${opened.choice.level}/${n}`} padding={0.02} maxScale={200} showControls ariaLabel="Circuit: wheel or pinch to zoom, drag to pan">
      {(api) => {
        const k = api.camera.scale || 1;
        // strands at least 2 px wide, cut marks at least 7 px, however far out the view is
        const strand = Math.min(0.5, Math.max(0.2, 2.2 / k));
        return (
          <svg data-testid="rp-picture" style={{ ['--rp-strand' as string]: strand, ['--rp-cut' as string]: Math.max(strand * 1.8, 7 / k) }}>
            <g transform={`translate(${api.camera.x} ${api.camera.y}) scale(${k})`}>
              <path d={opened.near} className="rp__near" />
              {drawn}
              {bounds}
              <path d={cuts} className="rp__cuts" />
            </g>
          </svg>
        );
      }}
    </PanZoom>
  );
}

function Word(props: { opened: Opened; pieces: readonly Piece[] }): JSX.Element {
  const { opened, pieces } = props;
  const n = opened.word.length;
  return (
    <p className="rp__word" data-testid="rp-word">
      {pieces.map((p, i) => (
        <span key={i} data-piece={i} data-key={keyOf(p, i)} className={`rp__letters${p.cls === null ? ' rp-none' : ''}`} style={toneOf(p.cls)}>
          {p.start + p.length <= n ? opened.word.slice(p.start, p.start + p.length) : opened.word.slice(p.start) + opened.word.slice(0, p.start + p.length - n)}
        </span>
      ))}
    </p>
  );
}

function Legend(props: { opened: Opened; layer: number }): JSX.Element {
  const { opened, layer } = props;
  const g = useMemo(() => legend(opened.analysis, layer), [opened, layer]);
  const cuts = useMemo(() => cutLevels(opened.exitLevels, opened.analysis.layers[layer]), [opened, layer]);
  const all = useMemo(() => crossingLevels(opened.exitLevels), [opened]);
  return (
    <div className="rp__legend shapes-tablewrap">
      <table className="shapes-table rp__classes" data-testid="rp-legend">
        <thead>
          <tr><th>piece</th><th>tiles</th><th>copies</th>{DRAWINGS.map((d) => <th key={d}>{d}</th>)}</tr>
        </thead>
        <tbody>
          {g.classes.map((c) => (
            <tr key={c.cls} data-key={`c${c.cls}`} style={toneOf(c.cls)}>
              <td><span className="rp__swatch" />{className(c.cls)}</td>
              <td>{c.length}</td>
              <td>{c.copies}</td>
              {c.drawn.map((v, i) => <td key={i}>{v || ''}</td>)}
            </tr>
          ))}
          {g.unmatched > 0 && (
            <tr className="rp-none">
              <td><span className="rp__swatch" />no copy</td>
              <td>{g.unmatched}</td>
              <td colSpan={5} />
            </tr>
          )}
        </tbody>
      </table>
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
  const picture = useMemo(
    () => opened && shown && <Picture opened={opened} pieces={shown} boundaryFrom={boundaries ? Math.min(boundaryLevel, opened.choice.level) : null} />,
    [opened, shown, boundaries, boundaryLevel],
  );
  const word = useMemo(() => opened && shown && <Word opened={opened} pieces={shown} />, [opened, shown]);
  const legendView = useMemo(() => opened && shown && <Legend opened={opened} layer={layer} />, [opened, shown, layer]);
  const href = useMemo(() => (opened && shown ? hexturtleHref(programOf(opened.analysis, layer).text) : null), [opened, shown, layer]);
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
            <span className="shapes-note">{opened.choice.subset.join('')} · {opened.choice.combo}: {opened.word.length} tiles in a level-{opened.choice.level} {opened.root}</span>
            {href && <a href={href} target="_blank" rel="noreferrer" data-testid="rp-hexturtle">open in hexturtle</a>}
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
