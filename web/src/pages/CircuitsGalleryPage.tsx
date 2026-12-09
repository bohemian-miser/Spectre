/**
 * Circuits gallery: every circuit class of the attractors
 * (`attractors/inventory.json`), one tile each, drawn in the tiling and in
 * its reduced metatiles, from one representative combination per
 * attractor (`circuit-classes/circuits-gallery.ts` writes
 * `circuits-gallery/gallery.json`). A combination typed in is worked out
 * here (`circuitsGallery/gallery.worker.ts`) and drawn in place of its
 * attractor's representative.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { TileTypeId } from '../core';
import { loadIndex, parseQuery, type AttractorIndex } from './attractors/data';
import { CircuitDrawing, FormDrawing } from './circuitsGallery/draw';
import type { ComboGallery, FormPiece, Kind, Shape } from './circuitsGallery/gallery';
import type { FromGalleryWorker, ToGalleryWorker } from './circuitsGallery/gallery.worker';
import { explorerCircuitHref } from './shapes/explorerLink';
import '../styles/buildup.css';
import '../styles/circuits-gallery.css';

interface GalleryFile { readonly generated: string; readonly attractors: readonly { readonly n: number; readonly gallery: ComboGallery | null }[] }

const nf = (n: number): string => n.toLocaleString('en');
const big = (s: string): string => BigInt(s).toLocaleString('en');
const KIND: Readonly<Record<Kind, string>> = { inside: 'inside a supertile', joins: 'closed by joins', turns: 'two turns across an edge', corners: 'corner circle' };
const NAME: Readonly<Record<number, string>> = { 0: 'A', 1: 'B' };
const label = (n: number): string => `#${n}${NAME[n] ? ` (${NAME[n]})` : ''}`;
/** Levels the page builds the renormalisation to for a typed combination. */
const MAX_LEVEL = 8;

type Sort = 'cycle' | 'tiles' | 'level';

interface View { a: string; rule: string; sort: Sort; up: boolean; oneOffs: boolean; q: string }

function readView(): View {
  const q = new URLSearchParams(window.location.search);
  const sort = q.get('sort');
  return { a: q.get('a') ?? 'all', rule: q.get('rule') ?? 'all', sort: sort === 'tiles' || sort === 'level' ? sort : 'cycle', up: q.get('up') === '1', oneOffs: q.get('oneoffs') === '1', q: q.get('q') ?? '' };
}

function writeView(v: View): void {
  const q = new URLSearchParams();
  if (v.a !== 'all') q.set('a', v.a);
  if (v.rule !== 'all') q.set('rule', v.rule);
  if (v.sort !== 'cycle') q.set('sort', v.sort);
  if (v.up) q.set('up', '1');
  if (v.oneOffs) q.set('oneoffs', '1');
  if (v.q) q.set('q', v.q);
  const s = q.toString();
  window.history.replaceState(null, '', `${window.location.pathname}${s ? `?${s}` : ''}${window.location.hash}`);
}

/** One tile of the grid: a class at a level, or a one-off. */
interface Item {
  readonly key: string;
  readonly n: number;
  readonly index: number;
  readonly oneOff: boolean;
  readonly kind: Kind;
  readonly type: string;
  readonly where: string;
  readonly level: number;
  readonly tiles: string;
  readonly growth: number | null;
  readonly form: readonly FormPiece[];
  readonly step: number | null;
}

function itemsOf(n: number, g: ComboGallery, j: number, oneOffs: boolean): Item[] {
  const out: Item[] = g.classes.map((c, i) => ({ key: `${n}.${i}`, n, index: i, oneOff: false, kind: c.kind, type: c.type, where: c.where, level: c.first + j * g.p, tiles: c.counts[j], growth: c.growth, form: c.form, step: c.step }));
  if (oneOffs) g.oneOffs.forEach((o, i) => out.push({ key: `${n}.o${i}`, n, index: i, oneOff: true, kind: o.kind, type: o.type, where: o.where, level: o.level, tiles: o.tiles, growth: null, form: o.form, step: null }));
  return out;
}

const cmpBig = (a: string, b: string): number => { const x = BigInt(a), y = BigInt(b); return x < y ? -1 : x > y ? 1 : 0; };

function sorted(items: Item[], sort: Sort): Item[] {
  if (sort === 'cycle') return items;
  return [...items].sort((a, b) => (sort === 'tiles' ? cmpBig(a.tiles, b.tiles) || a.level - b.level : a.level - b.level || cmpBig(a.tiles, b.tiles)));
}

/** Children rendered once the box comes near the screen. */
function Lazy(props: { children: () => JSX.Element; size: number; className?: string }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    if (typeof IntersectionObserver === 'undefined') { setSeen(true); return; }
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setSeen(true); io.disconnect(); } }, { rootMargin: '600px' });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  return <div ref={ref} className={props.className} style={{ minWidth: props.size, minHeight: props.size }}>{seen ? props.children() : null}</div>;
}

function Tile(props: { item: Item; g: ComboGallery; shapes: Readonly<Record<string, Shape>>; missing: string; onOpen: () => void }): JSX.Element {
  const { item, g } = props;
  return (
    <button type="button" className={`cg-tile${item.oneOff ? ' is-oneoff' : ''}`} onClick={props.onOpen} data-testid="cg-tile" data-n={item.n} data-tiles={item.tiles} data-level={item.level} data-kind={item.kind} data-oneoff={item.oneOff ? 1 : 0}>
      <Lazy size={84}>{() => <CircuitDrawing shape={props.shapes[item.tiles]} size={84} missing={props.missing} />}</Lazy>
      <span className="cg-text">
        <span className="cg-head"><strong>{big(item.tiles)}</strong> tiles</span>
        <span>level {item.level} · {label(item.n)}</span>
        <span className="cg-muted">{KIND[item.kind]}</span>
        <span className="cg-muted cg-where">{item.where || item.type}</span>
        <span className="cg-muted">{item.growth === null ? 'once' : `×${item.growth.toFixed(4)} a level`}</span>
        <span className={`cg-tag${item.oneOff ? ' is-oneoff' : ''}`}>{item.oneOff ? 'one-off' : `harmonic, every ${g.p === 1 ? 'level' : `${g.p} levels`}`}</span>
      </span>
      <Lazy size={52} className="cg-form-box">{() => <FormDrawing form={item.form} metatiles={g.metatiles} size={52} />}</Lazy>
    </button>
  );
}

function Big(props: { item: Item; g: ComboGallery; shapes: Readonly<Record<string, Shape>>; missing: string; up: boolean; onStep: (up: boolean) => void; onClose: () => void }): JSX.Element {
  const { item, g } = props;
  const base = import.meta.env.BASE_URL;
  const shape = props.shapes[item.tiles];
  const cls = item.oneOff ? null : g.classes[item.index];
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const key = (e: KeyboardEvent): void => { if (e.key === 'Escape') props.onClose(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [props]);
  const explorer = useMemo(() => {
    if (!shape) return null;
    try {
      return explorerCircuitHref(base, {
        family: 'hex', subset: [...g.rule].map(Number), combo: g.combo, type: shape.type as TileTypeId, level: shape.level,
        path: shape.first.path.map(([type, pos]) => ({ type: type as TileTypeId, pos })),
        chord: [{ x: shape.first.chord[0], y: shape.first.chord[1] }, { x: shape.first.chord[2], y: shape.first.chord[3] }],
      });
    } catch {
      return null;
    }
  }, [base, g, shape]);
  const size = Math.min(520, typeof window === 'undefined' ? 520 : window.innerWidth - 64);
  return (
    <div className="cg-overlay" onClick={props.onClose} data-testid="cg-big-overlay">
      <div className="cg-big" role="dialog" aria-modal="true" aria-label={`${big(item.tiles)} tiles`} tabIndex={-1} ref={ref} onClick={(e) => e.stopPropagation()} data-testid="cg-big" data-tiles={item.tiles} data-level={item.level}>
        <header className="cg-big-head">
          <h2>{big(item.tiles)} tiles <span className="cg-muted">level {item.level} · {label(item.n)} · {g.rule}·{g.combo}</span></h2>
          <button type="button" className="cg-close" onClick={props.onClose} aria-label="Close" data-testid="cg-close">×</button>
        </header>
        {cls && (
          <div className="cg-steps" role="group" aria-label="Level">
            <button type="button" aria-pressed={!props.up} onClick={() => props.onStep(false)} data-testid="cg-step-0">level {cls.first} · {big(cls.counts[0])}</button>
            <button type="button" aria-pressed={props.up} onClick={() => props.onStep(true)} data-testid="cg-step-1">level {cls.first + g.p} · {big(cls.counts[1])}</button>
          </div>
        )}
        <div className="cg-big-pics">
          <CircuitDrawing shape={shape} size={size} missing={props.missing} />
          <FormDrawing form={item.form} metatiles={g.metatiles} size={Math.min(260, size)} frame="all" />
        </div>
        <dl className="cg-facts">
          <div><dt>Kind</dt><dd>{KIND[item.kind]}{item.where ? ` · ${item.where}` : ` · ${item.type}`}</dd></div>
          {cls ? <div><dt>Closes</dt><dd>from state {cls.step} of the cycle, at levels {cls.first}, {cls.first + g.p}, {cls.first + 2 * g.p}, …</dd></div> : <div><dt>Closes</dt><dd>once, at level {item.level}, before the cycle (L0 {g.start})</dd></div>}
          {cls && <div><dt>Tiles</dt><dd>{cls.counts.map(big).join(' → ')} → …</dd></div>}
          {item.growth !== null && <div><dt>Growth</dt><dd>×{item.growth.toFixed(4)} a level</dd></div>}
          {shape && <div><dt>Drawn</dt><dd>a {big(item.tiles)}-tile circuit of the tiling, in a level-{shape.level} {shape.type} supertile of the full build</dd></div>}
        </dl>
        <nav className="cg-links">
          {explorer && <a href={explorer} data-testid="cg-explorer">Open in Explorer</a>}
          <a href={`${base}attractors.html#a${item.n}`}>Attractor {label(item.n)}</a>
          <a href={`${base}stability.html?${new URLSearchParams({ rule: g.rule, combo: g.combo })}`}>Stability</a>
        </nav>
      </div>
    </div>
  );
}

interface Custom {
  readonly rule: string;
  readonly combo: string;
  readonly gallery: ComboGallery | null;
  readonly shapes: Record<string, Shape>;
  readonly level: number;
  readonly done: boolean;
  readonly error: string | null;
}

function useCustom(text: string, index: AttractorIndex | null): { custom: Custom | null; note: string | null } {
  const [custom, setCustom] = useState<Custom | null>(null);
  const worker = useRef<Worker | null>(null);
  const job = useRef(0);
  const parsed = useMemo(() => {
    if (!text.trim() || !index) return { q: null, note: null };
    const q = parseQuery(text);
    if (!q) return { q: null, note: 'type a rule and a combination, as 023468·000100000' };
    const r = index.rules.find((x) => x.rule === q.rule);
    if (!r) return { q: null, note: `rules: ${index.rules.map((x) => x.rule).join(', ')}` };
    if (q.combo.length !== r.counts.length || [...q.combo].some((d, i) => !(Number(d) < r.counts[i]))) return { q: null, note: `${r.counts.length} digits, at most ${r.counts.map((c) => c - 1).join('')} digit by digit` };
    return { q, note: null };
  }, [text, index]);
  useEffect(() => () => worker.current?.terminate(), []);
  const key = parsed.q ? `${parsed.q.rule}.${parsed.q.combo}` : '';
  useEffect(() => {
    if (!parsed.q) { setCustom(null); return; }
    const { rule, combo } = parsed.q;
    // one job at a time: a new combination ends the last one's build
    worker.current?.terminate();
    const w = new Worker(new URL('./circuitsGallery/gallery.worker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    const id = ++job.current;
    setCustom({ rule, combo, gallery: null, shapes: {}, level: 0, done: false, error: null });
    w.onmessage = (e: MessageEvent<FromGalleryWorker>) => {
      const m = e.data;
      if (m.id !== job.current) return;
      setCustom((c) => {
        if (!c) return c;
        if ('error' in m) return { ...c, error: m.error, done: true };
        if ('gallery' in m) return { ...c, gallery: m.gallery };
        if ('done' in m) return { ...c, done: true, level: m.level };
        return { ...c, shapes: { ...c.shapes, ...m.shapes }, level: m.level };
      });
      if ('done' in m || 'error' in m) w.terminate();
    };
    w.postMessage({ id, rule, combo, maxLevel: MAX_LEVEL } satisfies ToGalleryWorker);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { custom: parsed.q ? custom : null, note: parsed.note };
}

export default function CircuitsGalleryPage(): JSX.Element {
  const base = import.meta.env.BASE_URL;
  const [index, setIndex] = useState<AttractorIndex | null>(null);
  const [file, setFile] = useState<GalleryFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>(readView);
  const [open, setOpen] = useState<{ key: string; up: boolean } | null>(null);
  useEffect(() => writeView(view), [view]);
  useEffect(() => {
    const ac = new AbortController();
    const fail = (e: unknown): void => { if (!ac.signal.aborted) setError(e instanceof Error ? e.message : String(e)); };
    loadIndex(base, ac.signal).then(setIndex, fail);
    fetch(`${base}data/circuits-gallery/gallery.json`, { signal: ac.signal }).then((r) => { if (!r.ok) throw new Error(`gallery.json: the server answered ${r.status}`); return r.json() as Promise<GalleryFile>; }).then(setFile, fail);
    return () => ac.abort();
  }, [base]);
  // a hash names an attractor's section
  useEffect(() => {
    if (!file) return;
    const m = /^#a(\d+)$/.exec(window.location.hash);
    if (m) requestAnimationFrame(() => document.getElementById(`a${m[1]}`)?.scrollIntoView({ block: 'start' }));
  }, [file]);
  const set = (v: Partial<View>): void => setView((x) => ({ ...x, ...v }));
  const { custom, note } = useCustom(view.q, index);
  const customN = custom?.gallery ? index?.attractors.find((a) => a.id === custom.gallery!.id)?.n ?? null : null;
  const rules = index?.rules.map((r) => r.rule) ?? [];
  const j = view.up ? 1 : 0;

  const sections = useMemo(() => {
    if (!index || !file) return [];
    return index.attractors
      .filter((a) => (view.a === 'all' || String(a.n) === view.a) && (view.rule === 'all' || a.rules[view.rule]) && (!custom || a.n === customN))
      .map((a) => {
        const own = custom?.gallery && a.n === customN ? custom.gallery : null;
        const g = own ?? file.attractors.find((x) => x.n === a.n)?.gallery ?? null;
        const shapes = own ? custom!.shapes : g?.shapes ?? {};
        const missing = own && !custom!.done ? 'drawing…' : own ? `above level ${custom!.level}` : '';
        return { a, g, own: !!own, shapes, missing, items: g ? sorted(itemsOf(a.n, g, j, view.oneOffs), view.sort) : [] };
      });
  }, [index, file, view, custom, customN, j]);
  const shown = sections.reduce((s, x) => s + x.items.length, 0);
  const openItem = open ? sections.flatMap((s) => s.items.map((it) => ({ it, s }))).find((x) => x.it.key === open.key) : undefined;
  // the open item at the level asked for in the big view
  const bigItem = openItem && open && !openItem.it.oneOff && open.up !== view.up ? itemsOf(openItem.it.n, openItem.s.g!, open.up ? 1 : 0, false)[openItem.it.index] : openItem?.it;

  return (
    <div className="bu-page cg-page">
      <header className="bu-head">
        <h1>Circuits gallery</h1>
        <a href={`${base}attractors.html`}>Attractors</a>
        <a href={`${base}families.html`}>Families</a>
      </header>
      {error && <p className="bu-error">{error}</p>}
      {(!index || !file) && !error && <p>Loading…</p>}
      {index && file && (
        <>
          <div className="cg-controls">
            <label>Attractor{' '}
              <select value={view.a} onChange={(e) => set({ a: e.target.value })} data-testid="cg-attractor">
                <option value="all">all</option>
                {index.attractors.map((a) => <option key={a.n} value={a.n}>{label(a.n)}</option>)}
              </select>
            </label>
            <label>Rule{' '}
              <select value={view.rule} onChange={(e) => set({ rule: e.target.value })} data-testid="cg-rule">
                <option value="all">all</option>
                {rules.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </label>
            <label>Sort{' '}
              <select value={view.sort} onChange={(e) => set({ sort: e.target.value as Sort })} data-testid="cg-sort">
                <option value="cycle">cycle order</option>
                <option value="tiles">tiles</option>
                <option value="level">closing level</option>
              </select>
            </label>
            <div className="cg-steps" role="group" aria-label="Level drawn">
              <button type="button" aria-pressed={!view.up} onClick={() => set({ up: false })} data-testid="cg-level-first">first level</button>
              <button type="button" aria-pressed={view.up} onClick={() => set({ up: true })} data-testid="cg-level-up">one period up</button>
            </div>
            <label><input type="checkbox" checked={view.oneOffs} onChange={(e) => set({ oneOffs: e.target.checked })} data-testid="cg-oneoffs" /> one-offs before the cycle</label>
            <label className="cg-combo">Rule·combination{' '}
              <input type="search" value={view.q} onChange={(e) => set({ q: e.target.value })} placeholder="023468·000100000" size={20} data-testid="cg-combo" />
            </label>
          </div>
          <p className="cg-status" data-testid="cg-status" data-shown={shown} data-custom={custom ? `${custom.rule}.${custom.combo}` : ''} data-custom-n={customN ?? ''} data-done={custom?.done ? 1 : 0}>
            {note ?? (custom
              ? custom.error ?? (custom.gallery
                ? `${custom.rule}·${custom.combo} falls into ${customN === null ? 'an attractor not in the sweep' : label(customN)}, L0 ${custom.gallery.L0}. ${custom.done ? `Drawn from the renormalisation to level ${custom.level}.` : `Drawing, level ${custom.level} of ${MAX_LEVEL}…`}`
                : `Working out ${custom.rule}·${custom.combo}…`)
              : view.oneOffs ? `${nf(shown)} tiles, one-offs included` : `${nf(shown)} circuit classes`)}
          </p>
          {sections.map(({ a, g, own, shapes, missing, items }) => (
            <section key={a.n} className="cg-section" id={`a${a.n}`} data-testid="cg-section" data-n={a.n} data-tiles={items.length} data-combo={g ? `${g.rule}.${g.combo}` : ''}>
              <header className="cg-section-head">
                <h2>{label(a.n)}</h2>
                <span>period {a.p}</span>
                <span>{nf(a.total)} combinations</span>
                <span className="cg-feeds" data-testid="cg-feeds">{Object.entries(a.rules).map(([r, t]) => <span key={r}><span className="mono">{r}</span> {nf(t.n)}</span>)}</span>
                {g ? <span className="cg-muted">{own ? 'typed' : 'drawn from'} <span className="mono">{g.rule}·{g.combo}</span>, L0 {g.L0}</span> : <span className="cg-muted">no circuits close in this cycle</span>}
                <a href={`${base}attractors.html#a${a.n}`}>Attractors</a>
              </header>
              {g && (
                <div className="cg-grid">
                  {items.map((it) => <Tile key={it.key} item={it} g={g} shapes={shapes} missing={missing} onOpen={() => setOpen({ key: it.key, up: view.up })} />)}
                </div>
              )}
            </section>
          ))}
          {openItem && bigItem && <Big item={bigItem} g={openItem.s.g!} shapes={openItem.s.shapes} missing={openItem.s.missing} up={!!open?.up} onStep={(up) => setOpen((o) => (o ? { ...o, up } : o))} onClose={() => setOpen(null)} />}
        </>
      )}
    </div>
  );
}
