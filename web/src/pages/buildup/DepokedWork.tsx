/**
 * Build-up on the depoked metatiles: the levels built so far down the
 * left, each with the circuits closing at it and their tile counts; the
 * metatiles of every level built; and, once they repeat, every circuit the
 * combination can make (`lib/hierarchy/catalogue.ts`). A worker builds the
 * levels (`depoked.worker.ts`), as many as asked for, and Cancel stops it.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { HEX_TYPES, type HexType } from '../../core';
import { LevelGrid } from '../../components/hierarchy/LevelGrid';
import { TypeIcon } from '../strongHarmonics/SupertilePicture';
import { Ladder, type Rung } from './Ladder';
import type { DepokedLevelMsg, FromDepoked, SizeGroup, ToDepoked } from './depoked.worker';
import '../../styles/levelGrid.css';

const nf = (n: number | bigint): string => n.toLocaleString('en-US');
/** A count of up to 15 digits in full, longer ones as a power of ten. */
const big = (n: bigint): string => { const s = n.toString(); return s.length > 15 ? `${s.slice(0, 4)}…e${s.length - 1}` : nf(n); };
const KIND: Record<SizeGroup['kind'], string> = { inside: 'inside a supertile', joins: 'closed by joins while depoking', turns: 'two turns across an edge', corners: 'three arcs round a corner' };
const levelName = (l: number): string => (l === 0 ? 'Tiles' : `Level ${l}`);

type CatalogueMsg = Extract<FromDepoked, { type: 'catalogue' }>;

export function DepokedWork({ rule, combo, corners, level, onLevel, upTo }: { rule: readonly number[]; combo: string; corners: boolean; level: number; onLevel: (l: number) => void; upTo: number }): JSX.Element {
  const [levels, setLevels] = useState<ReadonlyMap<number, DepokedLevelMsg>>(new Map());
  const [cat, setCat] = useState<CatalogueMsg | null>(null);
  /** The level asked for; `n` counts requests, so asking again for the same level after Cancel builds again. */
  const [req, setReq] = useState({ upTo, n: 0 });
  const ask = (u: number): void => setReq((r) => ({ upTo: u, n: r.n + 1 }));
  const [target, setTarget] = useState(upTo + 4);
  const [building, setBuilding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const worker = useRef<Worker | null>(null);
  const key = `${rule.join('')}|${combo}|${corners ? 'c' : ''}`;

  // a worker per combination; Cancel ends it, and the next build starts another, which builds the levels again
  const start = (): Worker => {
    const w = new Worker(new URL('./depoked.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<FromDepoked>) => {
      const m = e.data;
      if (m.combo !== combo || m.corners !== corners) return;
      if (m.type === 'level') setLevels((prev) => new Map(prev).set(m.level.level, m.level));
      else if (m.type === 'catalogue') setCat(m);
      else if (m.type === 'idle') setBuilding(false);
      else if (m.type === 'error') { setError(`Level ${m.level}: ${m.message}`); setBuilding(false); }
    };
    w.postMessage({ type: 'combo', rule, combo, corners } satisfies ToDepoked);
    worker.current = w;
    return w;
  };
  useEffect(() => {
    setLevels(new Map()); setCat(null); setError(null);
    const w = start();
    return () => { w.terminate(); worker.current = null; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const w = worker.current ?? start();
    setBuilding(true);
    setError(null);
    w.postMessage({ type: 'build', upTo: req.upTo } satisfies ToDepoked);
  }, [req, key]); // eslint-disable-line react-hooks/exhaustive-deps

  // the levels shown stay; the next build starts a new worker from level 0
  const cancel = (): void => {
    worker.current?.terminate();
    worker.current = null;
    setBuilding(false);
  };

  const built = useMemo(() => [...levels.keys()].sort((a, b) => a - b), [levels]);
  const top = built.length ? built[built.length - 1] : -1;
  const rungs: Rung[] = built.map((l) => {
    const m = levels.get(l)!;
    return {
      level: l,
      meta: `${nf(m.crossings / 2)} lines · ${nf(m.crossings)} crossings`,
      metaTitle: 'Lines and crossings of the depoked metatiles, over the nine types',
      dim: false,
      circuits: [],
      chips: m.circuits.map((g) => ({ label: `${big(g.tiles)}${g.copies > 1 ? ` ×${g.copies}` : ''}`, title: `${nf(g.copies)} ${g.copies === 1 ? 'circuit' : 'circuits'} of ${big(g.tiles)} tiles, ${KIND[g.kind]}, in ${g.types.join(', ')}` })),
    };
  });
  const shown = levels.get(level);
  const tileAt = (T: string, l: number) => levels.get(l)?.tiles[HEX_TYPES.indexOf(T as HexType)];

  return (
    <div className="bu-work" data-testid="bu-depoked-work">
      <Ladder rungs={rungs} level={level} onLevel={onLevel} onCircuit={() => undefined}
        hint="Each level with the tile counts of the circuits closing at it. ×n: n circuits of that size."
        build={{ label: building ? `Building level ${top + 1}…` : `Build level ${top + 1}`, disabled: building, onClick: () => ask(top + 1) }} />

      <div className="bu-center">
        <div className="bu-dp-build" role="group" aria-label="Build">
          <label>Build to level <input type="number" min={0} step={1} value={target} onChange={(e) => { const v = Math.trunc(Number(e.target.value)); if (Number.isFinite(v) && v >= 0) setTarget(v); }} data-testid="bu-dp-target" /></label>
          <button type="button" disabled={building || target <= top} onClick={() => ask(target)} data-testid="bu-dp-build">Build</button>
          <button type="button" disabled={!building} onClick={cancel} data-testid="bu-dp-cancel">Cancel</button>
          <span className="bu-muted" data-testid="bu-dp-status" data-built={top}>{building ? `Building level ${top + 1}…` : `Levels 0 to ${top} built.`}</span>
        </div>
        {error && <p className="bu-error" data-testid="bu-dp-error">{error}</p>}
        <LevelGrid testid="bu-dp-grid" types={HEX_TYPES} levels={built} tile={tileAt} head={(l) => <span>{l === 0 ? 'tile' : `L${l}`}</span>}
          rowLabel={(T) => <><TypeIcon type={T as HexType} size={14} />{T}</>} size={64} onLine={(_, l) => onLevel(l)} />
      </div>

      <aside className="bu-side" data-testid="bu-catalogue">
        {shown && (
          <section className="bu-side-part">
            <h2>{levelName(level)}</h2>
            <p className="bu-muted">{nf(shown.crossings / 2)} lines. {shown.circuits.length ? 'Circuits closing here:' : 'No circuit closes here.'}</p>
            <ul className="bu-dp-sizes" data-testid="bu-dp-level-circuits">
              {shown.circuits.map((g, i) => <li key={i}><b>{big(g.tiles)}</b> tiles ×{nf(g.copies)}, {KIND[g.kind]} ({g.types.join(', ')})</li>)}
            </ul>
          </section>
        )}
        <section className="bu-side-part">
          <h3>Every circuit</h3>
          {cat ? <CatalogueView cat={cat} /> : (
            <p className="bu-muted" data-testid="bu-dp-norepeat">
              The depoked metatiles have not repeated by level {top}, so the circuits are listed level by level only.
              {built.length > 2 ? ` Crossings by level: ${built.map((l) => nf(levels.get(l)!.crossings)).join(', ')}.` : ''}
            </p>
          )}
        </section>
      </aside>
    </div>
  );
}

function CatalogueView({ cat }: { cat: CatalogueMsg }): JSX.Element {
  const { start, period, recurrence, lines } = cat.catalogue;
  const k = recurrence.length;
  const levelsOf = (first: number): string => (period === 1 ? `every level from ${first}` : `levels ${first}, ${first + period}, ${first + 2 * period}, …`);
  const rec = recurrence.map((c, i) => [c, i] as const).filter(([c]) => c !== 0n).map(([c, i], n) => {
    const abs = c < 0n ? -c : c;
    return `${c < 0n ? (n ? ' − ' : '−') : n ? ' + ' : ''}${abs === 1n ? '' : `${abs}·`}a(j${i ? ` + ${i}` : ''})`;
  }).join('') || '0';
  return (
    <div data-testid="bu-dp-catalogue" data-start={start} data-period={period} data-checked={cat.checked} data-failed={cat.failed ?? ''}>
      <p className="bu-muted">
        Level {start + period} has the depoked metatiles of level {start}, so from level {start + 1} the circuits closing at a level are those {period === 1 ? 'one level' : `${period} levels`} down, with new tile counts.
        Each count a(j), j periods on, follows a(j + {k}) = {rec} (from the {lines} lines of level {start}).
      </p>
      <p className={cat.failed === null ? 'bu-muted' : 'bu-error'} data-testid="bu-dp-checked">
        {cat.failed === null ? `Checked against the levels built, to level ${cat.checked}.` : `Differs from the levels built at level ${cat.failed}.`}
      </p>
      {cat.below.length > 0 && <>
        <h4>Up to level {start}</h4>
        <ul className="bu-dp-sizes">
          {cat.below.map((g, i) => <li key={i}>{levelName(g.level)}: <b>{big(g.tiles)}</b> ×{nf(g.copies)}, {KIND[g.kind]}</li>)}
        </ul>
      </>}
      <h4>From level {start + 1}</h4>
      <table className="bu-dp-classes" data-testid="bu-dp-classes">
        <thead><tr><th>Closes at</th><th>Circuits</th><th>Tiles, j = 0, 1, 2, …</th></tr></thead>
        <tbody>
          {cat.groups.map((g, i) => (
            <tr key={i}>
              <td>{levelsOf(g.first)}</td>
              <td title={g.types.join(', ')}>{nf(g.copies)} {KIND[g.kind]}</td>
              <td>{g.counts.every((x) => x === g.counts[0]) ? `${big(g.counts[0])} at every one` : `${g.counts.map(big).join(', ')}, …`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
