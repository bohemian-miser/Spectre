/**
 * Repeats: a circuit of the hexagon tiling read as a turn word, and the
 * word's repeated stretches layer by layer (`repeats/repeats.ts`), drawn on
 * the circuit's tiles. Pieces of one class share a colour in the picture, the
 * word and the legend; pointing at one lights its copies in all three. The
 * address names the circuit and the layer
 * (`?rule=023468&combo=140000001&level=5&tiles=57&layer=2`).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { crossingLevels, cutLevels } from './repeats/cutLevels';
import { className, hexturtleHref, programOf } from './repeats/program';
import { DRAWINGS, legend, type Piece } from './repeats/repeats';
import { run, type Choice, type Opened } from './repeats/repeatsJob';
import '../styles/repeats.css';

const PRESETS: readonly { combo: string; circuits: readonly (readonly [level: number, tiles: number])[] }[] = [
  { combo: '140000001', circuits: [[4, 303], [5, 57], [6, 447], [7, 3090]] },
  { combo: '120000001', circuits: [[5, 516]] },
];
const LEVELS = [2, 3, 4, 5, 6, 7];
const COLOURS = 12;

interface Asked extends Choice { readonly tiles: number }

function fromAddress(): { asked: Asked; layer: number } {
  const q = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
  const num = (k: string, d: number): number => { const v = Number(q.get(k)); return Number.isInteger(v) && v > 0 ? v : d; };
  return {
    asked: { rule: q.get('rule') ?? '023468', combo: q.get('combo') ?? '140000001', level: num('level', 5), tiles: num('tiles', 57) },
    layer: num('layer', 1) - 1,
  };
}

/** The key copies of a piece share: its class, or the piece itself when it has none. */
const keyOf = (p: Piece, i: number): string => (p.cls === null ? `n${i}` : `c${p.cls}`);
const toneOf = (p: Piece): string => (p.cls === null ? 'rp-none' : `rp-c${p.cls % COLOURS}`);

type Box = Opened['box'];

/** The picture: pan by dragging, zoom with the wheel about the pointer. */
function Picture(props: { opened: Opened; pieces: readonly Piece[]; boundaryFrom: number | null }): JSX.Element {
  const { opened, pieces, boundaryFrom } = props;
  const [box, setBox] = useState<Box>(opened.box);
  const svg = useRef<SVGSVGElement | null>(null);
  const drag = useRef<{ x: number; y: number; box: Box } | null>(null);
  useEffect(() => setBox(opened.box), [opened]);

  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const k = Math.exp(e.deltaY * 0.0015);
      setBox((b) => {
        // the box as shown: the viewBox letterboxed into the element
        const s = Math.max(b.w / r.width, b.h / r.height);
        const px = b.x + b.w / 2 + (e.clientX - r.left - r.width / 2) * s;
        const py = b.y + b.h / 2 + (e.clientY - r.top - r.height / 2) * s;
        return { x: px + (b.x - px) * k, y: py + (b.y - py) * k, w: b.w * k, h: b.h * k };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const down = (e: ReactPointerEvent<SVGSVGElement>): void => {
    drag.current = { x: e.clientX, y: e.clientY, box };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: ReactPointerEvent<SVGSVGElement>): void => {
    const d = drag.current;
    if (!d) return;
    const r = e.currentTarget.getBoundingClientRect();
    const s = Math.max(d.box.w / r.width, d.box.h / r.height);
    setBox({ ...d.box, x: d.box.x - (e.clientX - d.x) * s, y: d.box.y - (e.clientY - d.y) * s });
  };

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
          <g key={i} data-piece={i} data-key={keyOf(p, i)} className={`rp__piece ${toneOf(p)}`}>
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
  // thinner strands where the tiles are drawn small
  const strandWidth = Math.min(0.5, Math.max(0.2, box.w / 420));
  // cut marks stay visible however far out the view is
  const cutWidth = Math.max(strandWidth * 1.8, box.w / 140);

  return (
    <svg
      ref={svg}
      className="rp__picture"
      viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
      style={{ ['--rp-strand' as string]: strandWidth, ['--rp-cut' as string]: cutWidth }}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={() => (drag.current = null)}
      onDoubleClick={() => setBox(opened.box)}
      data-testid="rp-picture"
    >
      <path d={opened.near} className="rp__near" />
      {drawn}
      {boundaryFrom !== null && opened.boundaries.map((d, level) => (level >= boundaryFrom && d ? <path key={level} d={d} className="rp__boundary" strokeWidth={0.07 + 0.04 * (level - boundaryFrom)} /> : null))}
      <path d={cuts} className="rp__cuts" />
    </svg>
  );
}

function Word(props: { opened: Opened; pieces: readonly Piece[] }): JSX.Element {
  const { opened, pieces } = props;
  const n = opened.word.length;
  return (
    <p className="rp__word" data-testid="rp-word">
      {pieces.map((p, i) => (
        <span key={i} data-piece={i} data-key={keyOf(p, i)} className={`rp__letters ${toneOf(p)}`}>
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
    <div className="rp__legend">
      <table className="rp__table" data-testid="rp-legend">
        <thead>
          <tr><th>piece</th><th>tiles</th><th>copies</th>{DRAWINGS.map((d) => <th key={d}>{d === 'backwards mirrored' ? 'both' : d}</th>)}</tr>
        </thead>
        <tbody>
          {g.classes.map((c) => (
            <tr key={c.cls} data-key={`c${c.cls}`} className={`rp__row rp-c${c.cls % COLOURS}`}>
              <td><span className="rp__swatch" />{className(c.cls)}</td>
              <td>{c.length}</td>
              <td>{c.copies}</td>
              {c.drawn.map((v, i) => <td key={i}>{v || ''}</td>)}
            </tr>
          ))}
          {g.unmatched > 0 && (
            <tr className="rp__row rp-none">
              <td><span className="rp__swatch" />no copy</td>
              <td>{g.unmatched}</td>
              <td colSpan={5} />
            </tr>
          )}
        </tbody>
      </table>
      <table className="rp__table" data-testid="rp-cuts">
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
  const [asked, setAsked] = useState<Asked>(first.asked);
  const [form, setForm] = useState<Choice>(first.asked);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [layer, setLayer] = useState(first.layer);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<{ choice: Choice; lengths: number[]; done: boolean } | null>(null);
  const [boundaries, setBoundaries] = useState(false);
  const [boundaryLevel, setBoundaryLevel] = useState(1);
  const [hot, setHot] = useState<{ key: string; piece: string | null } | null>(null);

  useEffect(() => {
    setBusy(true);
    setError(null);
    const job = run({ type: 'open', rule: asked.rule, combo: asked.combo, level: asked.level, length: asked.tiles }, (r) => {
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
    const q = new URLSearchParams({ rule: asked.rule, combo: asked.combo, level: String(asked.level), tiles: String(asked.tiles), layer: String(layer + 1) });
    history.replaceState(null, '', `?${q}`);
  }, [asked, layer, opened]);

  const listing = useRef<{ cancel(): void } | null>(null);
  useEffect(() => () => listing.current?.cancel(), []);
  const find = (): void => {
    listing.current?.cancel();
    const choice = { ...form };
    setFound({ choice, lengths: [], done: false });
    listing.current = run({ type: 'list', ...choice }, (r) => {
      if (r.type === 'hit') setFound((f) => f && { ...f, lengths: [...f.lengths, r.length].sort((a, b) => a - b) });
      else {
        if (r.type === 'error') setError(r.error);
        setFound((f) => f && { ...f, done: true });
      }
    });
  };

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
  const isAsked = (combo: string, level: number, tiles: number): boolean => asked.rule === '023468' && asked.combo === combo && asked.level === level && asked.tiles === tiles;

  return (
    <div className="rp" data-testid="repeats-page">
      <h1>Repeats</h1>
      <div className="rp__pick">
        {PRESETS.map((p) => (
          <span key={p.combo} className="rp__preset">
            <span className="rp__combo">{p.combo}</span>
            {p.circuits.map(([level, tiles]) => (
              <button key={tiles} type="button" className={isAsked(p.combo, level, tiles) ? 'is-on' : ''} onClick={() => setAsked({ rule: '023468', combo: p.combo, level, tiles })}>
                {tiles}
              </button>
            ))}
          </span>
        ))}
        <form className="rp__find" onSubmit={(e) => { e.preventDefault(); find(); }}>
          <label>rule <input value={form.rule} size={7} onChange={(e) => setForm({ ...form, rule: e.target.value.trim() })} /></label>
          <label>combination <input value={form.combo} size={10} onChange={(e) => setForm({ ...form, combo: e.target.value.trim() })} /></label>
          <label>level <select value={form.level} onChange={(e) => setForm({ ...form, level: Number(e.target.value) })}>{LEVELS.map((l) => <option key={l}>{l}</option>)}</select></label>
          <button type="submit">Find circuits</button>
        </form>
        {found && (
          <span className="rp__preset" data-testid="rp-found">
            <span className="rp__combo">{found.choice.combo} at level {found.choice.level}{found.done ? '' : ' …'}</span>
            {found.lengths.map((tiles) => (
              <button key={tiles} type="button" className={asked.combo === found.choice.combo && asked.rule === found.choice.rule && asked.level === found.choice.level && asked.tiles === tiles ? 'is-on' : ''} onClick={() => setAsked({ ...found.choice, tiles })}>
                {tiles}
              </button>
            ))}
            {found.done && !found.lengths.length && <span className="rp__muted">none found</span>}
          </span>
        )}
      </div>
      {error && <p className="rp__error">{error}</p>}
      {opened && shown && (
        <div className={`rp__body${busy ? ' is-busy' : ''}`} onMouseOver={over} onMouseLeave={() => setHot(null)}>
          {hot && (
            <style>{`.rp [data-key]:not([data-key="${hot.key}"]) { opacity: 0.22; } .rp svg [data-piece="${hot.piece ?? ''}"] .rp__strand { stroke-width: calc(var(--rp-strand) * 1.9); } .rp span[data-piece="${hot.piece ?? ''}"] { outline: 2px solid var(--text); }`}</style>
          )}
          <div className="rp__bar">
            <span className="rp__layers" role="group" aria-label="Layer">
              layer
              {opened.analysis.layers.map((_, i) => (
                <button key={i} type="button" className={i === layer ? 'is-on' : ''} onClick={() => setLayer(i)} data-testid={`rp-layer-${i + 1}`}>{i + 1}</button>
              ))}
            </span>
            <label><input type="checkbox" checked={boundaries} onChange={(e) => setBoundaries(e.target.checked)} data-testid="rp-boundaries" /> supertile boundaries, level</label>
            <select value={boundaryLevel} onChange={(e) => setBoundaryLevel(Number(e.target.value))} aria-label="Boundary level">
              {Array.from({ length: opened.choice.level }, (_, i) => <option key={i}>{i + 1}</option>)}
            </select>
            <span className="rp__muted">{opened.word.length} tiles in a level-{opened.choice.level} {opened.root}</span>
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
      {!opened && busy && <p className="rp__muted">…</p>}
    </div>
  );
}
