/**
 * Proof: the argument that every circuit of a combination is caught and
 * every infinite line found, from finitely many metatiles, shown as looping
 * films made from the library on real combinations (`proof/scenes.ts`,
 * worked out in `proof/proof.worker.ts`), and the Meta Explorer's canvas.
 * Each film links to the page that shows the same thing live.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { HEX_TYPES, type HexType } from '../core';
import { LevelGrid, type GridMarks, type GridTile } from '../components/hierarchy/LevelGrid';
import { drawnOf } from './depoke/model';
import { MetaCanvas } from './metaExplorer/MetaCanvas';
import type { MetaView } from './metaExplorer/view/metaView';
import { TypeIcon } from './strongHarmonics/SupertilePicture';
import type { Film } from './proof/film';
import { FilmView, SPEED } from './proof/FilmView';
import type { Facts, FromWorker, Grid } from './proof/proof.worker';
import '../styles/climb.css';
import '../styles/proof.css';

const BASE = import.meta.env.BASE_URL;
const href = (page: string, q: string): string => `${BASE}${page}?${q}`;
const L258 = 'rule=258&combo=001010110', L023 = 'rule=023468&combo=110000001', L012 = 'rule=01234568&combo=400420040', L128 = 'rule=128&combo=010100000';

interface Got { readonly films: ReadonlyMap<string, { film: Film; facts: Facts }>; readonly missing: ReadonlyMap<string, { none: boolean; message: string }>; readonly grid: Grid | null }

function useWorker(): Got {
  const [got, setGot] = useState<Got>({ films: new Map(), missing: new Map(), grid: null });
  useEffect(() => {
    const w = new Worker(new URL('./proof/proof.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data;
      setGot((g) => {
        if (m.type === 'film') return { ...g, films: new Map(g.films).set(m.key, { film: m.film, facts: m.facts }) };
        if (m.type === 'grid') return { ...g, grid: m.grid };
        return { ...g, missing: new Map(g.missing).set(m.key, { none: m.type === 'none', message: m.message }) };
      });
    };
    return () => w.terminate();
  }, []);
  return got;
}

const list = (x: unknown): string => (Array.isArray(x) ? x.join(', ') : String(x ?? ''));
/** An edge label with its sign turned over: `+1` to `−1`. */
const neg = (l: string): string => (l.startsWith('−') ? `+${l.slice(1)}` : `−${l.slice(1)}`);

/** One film with its caption and the page that shows it live. */
function Clip({ got, name, group, t0, caption, link, label }: { got: Got; name: string; group?: string; t0: number; caption: (f: Facts) => ReactNode; link: { page: string; q: string; text: string }; label: string }): JSX.Element {
  const x = got.films.get(name), miss = got.missing.get(name) ?? got.missing.get(group ?? '');
  return (
    <figure className={x?.film.wide ? 'pf-clip pf-clip--wide' : 'pf-clip'} data-testid="pf-clip" data-name={name} data-state={x ? 'ready' : miss ? (miss.none ? 'none' : 'error') : 'working'} data-facts={x ? JSON.stringify(x.facts) : undefined}>
      {x ? <FilmView film={x.film} name={name} t0={t0} label={label} /> : <div className="pf-wait">{miss ? (miss.none ? 'None found.' : `Could not be drawn: ${miss.message}`) : 'Working it out…'}</div>}
      <figcaption>
        <span data-testid="pf-caption">{x ? caption(x.facts) : ' '}</span>{' '}
        <a href={href(link.page, link.q)} data-testid="pf-link">{link.text}</a>
      </figcaption>
    </figure>
  );
}

function Section({ n, title, children, lead }: { n: number; title: string; lead: ReactNode; children?: ReactNode }): JSX.Element {
  return (
    <section className="pf-section" data-testid="pf-section" data-n={n}>
      <h2><span className="pf-num">{n}</span> {title}</h2>
      <p className="pf-lead">{lead}</p>
      {children}
    </section>
  );
}

/** The Meta Explorer zooming out and back: clusters of hexagons turn into one hexagon each. */
const ZOOM = [0, 1, 2, 3, 2, 1];
function MetaZoom(): JSX.Element {
  const view = useRef<MetaView | null>(null);
  const [k, setK] = useState(0);
  const [follow, setFollow] = useState(false);
  useEffect(() => {
    const id = window.setInterval(() => setK((x) => x + 1), 2600 / SPEED);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => { view.current?.zoomTo(ZOOM[k % ZOOM.length]); }, [k]);
  return (
    <figure className="pf-clip pf-clip--wide" data-testid="pf-clip" data-name="metatiles" data-state="ready">
      <div className="pf-film" data-testid="pf-film" data-name="metatiles" data-shot={k % ZOOM.length} data-shots={ZOOM.length} data-loops={Math.floor(k / ZOOM.length)}>
        <MetaCanvas rule="258" combo="001010110" follow={follow} onFollow={setFollow} viewRef={view} className="pf-meta" />
      </div>
      <figcaption>
        <span data-testid="pf-caption">Zooming out: each cluster of hexagons becomes one hexagon. 258 · 001010110.</span>{' '}
        <a href={href('meta.html', L258)} data-testid="pf-link">Meta Explorer</a>
      </figcaption>
    </figure>
  );
}

const levelName = (l: number): string => (l === 0 ? 'tile' : `L${l}`);

/** The reduced metatiles by level, level n and level n + 2 outlined in turn, equal or not. */
function RepeatGrid({ grid }: { grid: Grid | null }): JSX.Element {
  const [k, setK] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setK((x) => x + 1), 1500 / SPEED);
    return () => window.clearInterval(id);
  }, []);
  const [size, setSize] = useState(() => (window.innerWidth < 600 ? 46 : 64));
  useEffect(() => { const r = (): void => setSize(window.innerWidth < 600 ? 46 : 64); window.addEventListener('resize', r); return () => window.removeEventListener('resize', r); }, []);
  if (!grid) return <div className="pf-wait" data-testid="pf-grid" data-state="working">Working it out…</div>;
  const span = grid.states.length - 2, n = k % span, same = grid.equal[n];
  // the lowest level from which every level shown equals the one two above it
  let first = -1;
  for (let l = span - 1; l >= 0 && grid.equal[l]; l--) first = l;
  const tile = (T: string, l: number): GridTile => drawnOf(grid.states[l][T as HexType]);
  const marks = (_T: string, l: number): GridMarks | undefined => (l === n || l === n + 2 ? { ring: same ? 'var(--pf-same)' : 'var(--warn)', caption: l === n + 2 ? (same ? `= ${levelName(n)}` : `≠ ${levelName(n)}`) : undefined } : undefined);
  return (
    <figure className="pf-clip pf-clip--wide" data-testid="pf-clip" data-name="repeat" data-state="ready">
      <div className="pf-film" data-testid="pf-film" data-name="repeat" data-shot={n} data-shots={span} data-loops={Math.floor(k / span)} data-equal={same ? 'yes' : 'no'}>
        <div data-testid="pf-grid" data-n={n}>
          <LevelGrid testid="pf-level-grid" types={HEX_TYPES} levels={grid.states.map((_, l) => l)} tile={tile} marks={marks} head={(l) => <b>{levelName(l)}</b>} rowLabel={(T) => <TypeIcon type={T as HexType} size={14} />} size={size} />
        </div>
      </div>
      <figcaption>
        <span data-testid="pf-caption">{first >= 0 ? `Equal two levels up from ${levelName(first)} on, at every level shown.` : 'No two levels two apart are equal here.'} 023468 · 110000001, corner circles removed.</span>{' '}
        <a href={href('depoke.html', `${L023}&corners=1`)} data-testid="pf-link">Meta (depoke)</a>
      </figcaption>
    </figure>
  );
}

export default function ProofPage(): JSX.Element {
  const got = useWorker();
  const [t0] = useState(() => performance.now());
  const commuteCaption = (f: Facts): string => `${f.type}, ${f.equal ? 'equal' : 'not equal'}`;
  const poke = got.films.get('depoke')?.facts;
  return (
    <div className="pf-page">
      <h1>Proof</h1>
      <p className="pf-lead">Every circuit of a combination is caught, and every infinite line found, from finitely many metatiles.</p>

      <Section n={1} title="Metatiles" lead="A supertile becomes a hexagon. Its lines join crossings on its edges.">
        <MetaZoom />
      </Section>

      <Section n={2} title="Depoke" lead="Where every side of one sign turns straight back at a pair of crossings, the turns come off, and on every side of the other sign the two lines there join.">
        <Clip got={got} name="depoke" t0={t0} label="A poke taken off" link={{ page: 'depoke.html', q: poke ? `rule=${poke.rule}&combo=${poke.combo}` : L258, text: 'Meta (depoke)' }} caption={(f) => `Top: the ${f.top} ${f.label} sides, crossings ${Number(f.topPair)}–${Number(f.topPair) + 1}; bottom: the ${f.bottom} ${neg(String(f.label))} sides. ${f.rule} · ${f.combo}, level ${f.level}.`} />
        <p className="pf-lead">That pair is the only one of its class. The next poke is on other sides: the largest left once it is off.</p>
        <Clip got={got} name="depoke-next" t0={t0} label="The next poke" link={{ page: 'depoke.html', q: poke ? `rule=${poke.rule}&combo=${poke.combo}` : L258, text: 'Meta (depoke)' }} caption={(f) => `Top: ${list(f.top)}, ${f.label}; bottom: ${list(f.bottom)}.`} />
        <p className="pf-lead">And so on, the largest left each time, until no poke is left.</p>
        <Clip got={got} name="depoke-chain" t0={t0} label="Every poke in turn" link={{ page: 'depoke.html', q: poke ? `rule=${poke.rule}&combo=${poke.combo}` : L258, text: 'Meta (depoke)' }} caption={(f) => `${(f.pokes as readonly string[]).length} pokes in all, ${(f.pokes as readonly string[]).length - 1} after the first.`} />
      </Section>

      <Section n={3} title="Corner circles" lead="Three arcs round a vertex make a circle. Closed at every vertex of its class, it comes off.">
        <Clip got={got} name="corner" t0={t0} label="A corner circle taken off" link={{ page: 'depoke.html', q: `${L023}&corners=1`, text: 'Meta (depoke), corners' }} caption={(f) => `${list(f.configs)}. 023468 · 110000001, level 2.`} />
        <p className="pf-lead">Every case, tile by tile: the first tile, each tile that fits beside it, each third tile. Each case closes, so the class comes off.</p>
        <Clip got={got} name="corner-search" t0={t0} label="Every case of a class, tile by tile" link={{ page: 'depoke.html', q: `${L023}&corners=1`, text: 'Meta (depoke), corners' }} caption={(f) => `${list(f.corners)}: ${f.cases} cases, every one closes. 023468 · 110000001, level 2.`} />
        <p className="pf-lead">A class that stays: the search goes on until a case does not close.</p>
        <Clip got={got} name="corner-fail" t0={t0} label="A case that does not close" link={{ page: 'depoke.html', q: 'rule=128&combo=000100001&corners=1', text: 'Meta (depoke), corners' }} caption={(f) => `${f.closes} cases close, then ${f.fails} does not. ${f.rule} · ${f.combo}, level ${f.level}.`} />
      </Section>

      <Section n={4} title="Commutation" lead="Reduce then build up, or build up then reduce: the same metatiles. So the reduced levels build themselves, and one repeat two levels up repeats for ever.">
        {(['depoke', 'corner'] as const).map((kind) => (
          <div className="pf-pair" key={kind} data-testid="pf-pair" data-kind={kind} data-equal={got.films.get(`commute-${kind}-left`)?.facts.equal ? 'yes' : 'no'}>
            <h3>{kind === 'depoke' ? 'Depoke, 258 · 001010110, level 1 to 2' : 'Corner circles, 023468 · 110000001, level 1 to 2'}</h3>
            <div className="pf-pair__row">
              <Clip got={got} name={`commute-${kind}-left`} group={`commute-${kind}`} t0={t0} label="Reduce, then build up" link={{ page: 'depoke.html', q: kind === 'depoke' ? L258 : `${L023}&corners=1`, text: 'Meta (depoke)' }} caption={(f) => `Reduce, then build up. ${commuteCaption(f)}.`} />
              <span className="pf-eq" aria-hidden="true">=</span>
              <Clip got={got} name={`commute-${kind}-right`} group={`commute-${kind}`} t0={t0} label="Build up, then reduce" link={{ page: 'depoke.html', q: kind === 'depoke' ? L258 : `${L023}&corners=1`, text: 'Meta (depoke)' }} caption={(f) => `Build up, then reduce. ${commuteCaption(f)}.`} />
            </div>
          </div>
        ))}
        <RepeatGrid grid={got.grid} />
      </Section>

      <Section n={5} title="Every finite circuit is caught" lead="A circuit closes at some level: inside one supertile, across an edge between two, or round a vertex of three.">
        <div className="pf-grid3">
          <Clip got={got} name="inside" t0={t0} label="A circuit closing inside a supertile" link={{ page: 'meta.html', q: L258, text: 'Meta Explorer' }} caption={(f) => `Inside one supertile: ${f.circuits} circuits in a ${f.type}, level ${f.level}. 258 · 001010110.`} />
          <Clip got={got} name="across" t0={t0} label="A circuit closing across an edge" link={{ page: 'depoke.html', q: L258, text: 'Meta (depoke)' }} caption={(f) => `Across an edge, turn against turn: ${f.type}.${f.edge} and ${f.other}. 258 · 001010110, level 2.`} />
          <Clip got={got} name="vertex" t0={t0} label="A circuit closing round a vertex" link={{ page: 'depoke.html', q: `${L258}&corners=1`, text: 'Meta (depoke), corners' }} caption={(f) => `Round a vertex: ${f.config}. 258 · 001010110, level 1.`} />
        </div>
        <p className="pf-lead">One that stays in the reduced metatiles.</p>
        <div className="pf-grid3">
          <Clip got={got} name="kept" t0={t0} label="A corner circle at only some configurations" link={{ page: 'depoke.html', q: `${L012}&corners=1`, text: 'Meta (depoke), corners' }} caption={(f) => `Closes at ${f.closes}, not at ${f.open}: kept. 01234568 · 400420040, level ${f.level}.`} />
        </div>
      </Section>

      <Section n={6} title="Catalogue" lead="Once the metatiles repeat, a larger circuit is the same join one period up. The catalogue is finite, with a recurrence for the sizes.">
        <Clip got={got} name="catalogue" t0={t0} label="One circle at every second level" link={{ page: 'depoke.html', q: `${L023}&corners=1`, text: 'Meta (depoke), corners' }} caption={(f) => {
          const rows = f.rows as readonly { level: number; tiles: string; same: boolean }[];
          const same = rows.filter((r) => r.same).map((r) => `level ${r.level}`);
          return `${f.config}: ${rows.map((r) => `${r.tiles} tiles at level ${r.level}`).join(', ')}.${same.length ? ` Same metatiles at ${same.join(', ')} as two levels below.` : ''} 023468 · 110000001.`;
        }} />
      </Section>

      <Section n={7} title="Infinite lines" lead="A strand is infinite when its climb up the hierarchy never closes. Once the metatiles repeat, that is a cycle in a finite graph. A line always closes, never closes, or depends on the tiling.">
        <Clip got={got} name="infinite" t0={t0} label="An infinite line climbing" link={{ page: 'climb.html', q: L128, text: 'Climb' }} caption={(f) => `Never closes: ${list(f.cycle)}, round and round. 128 · 010100000.`} />
        <div className="pf-pair" data-testid="pf-pair" data-kind="depends">
          <h3>Depends: 258 · 001010110, Phi line 1 at level 1</h3>
          <div className="pf-pair__row">
            <Clip got={got} name="depends-closes" group="depends" t0={t0} label="A chain on which the line closes" link={{ page: 'climb.html', q: `${L258}&depoke=1`, text: 'Climb, depoked' }} caption={(f) => `${list(f.way)}: closes.`} />
            <Clip got={got} name="depends-never" group="depends" t0={t0} label="A chain on which the line never closes" link={{ page: 'climb.html', q: `${L258}&depoke=1`, text: 'Climb, depoked' }} caption={(f) => `${list(f.cycle)}, repeating: never closes.`} />
          </div>
        </div>
      </Section>
    </div>
  );
}
