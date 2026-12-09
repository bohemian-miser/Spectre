/**
 * The circuits that have closed as the Meta (depoke) board zoomed out: the
 * circuits closing at each level passed (`circuitsAt`, from the page's
 * worker), one entry per shape as the Circuits gallery groups them
 * (`shapeGroups` over the outlines' distances), each with its drawing, how
 * many circuits of the levels passed have that shape and the tile counts
 * they closed with.
 */
import { CircuitDrawing } from '../circuitsGallery/draw';
import type { Shape } from '../circuitsGallery/gallery';
import { shapeGroups } from '../circuitsGallery/groups';
import { circuitHref } from '../circuit/circuitUrl';
import type { ClosedCircuit, ClosedRef } from './depoke.worker';

/** The circuits closing at a level. */
export interface ClosedLevel { readonly level: number; readonly circuits: readonly ClosedCircuit[] }

export interface ClosedEntry {
  readonly key: string;
  /** Circuits with this shape among the levels passed. */
  readonly times: number;
  /** Each count once, least first, with the levels it closed at. */
  readonly sizes: readonly { readonly tiles: string; readonly levels: readonly number[] }[];
  /** The count whose drawing is shown: the largest drawn. */
  readonly picture: string | null;
  /** The largest count with a line to open circuit.html on. */
  readonly link: string | null;
}

const cmp = (a: string, b: string): number => { const x = BigInt(a), y = BigInt(b); return x < y ? -1 : x > y ? 1 : 0; };

/** Entries by shape, the entry with the least count first. */
export function closedEntries(levels: readonly ClosedLevel[], shapes: Readonly<Record<string, Shape>>, near: readonly (readonly [string, string, number])[], refs: Readonly<Record<string, ClosedRef>>): ClosedEntry[] {
  const drawn = [...new Set(levels.flatMap((l) => l.circuits.map((c) => c.drawn)))].filter((n) => shapes[n]);
  const group = shapeGroups(drawn, near);
  const by = new Map<string, { level: number; c: ClosedCircuit }[]>();
  for (const l of levels) {
    for (const c of l.circuits) {
      const key = group.get(c.drawn) ?? `undrawn ${c.tiles}`;
      (by.get(key) ?? by.set(key, []).get(key)!).push({ level: l.level, c });
    }
  }
  const out = [...by].map(([key, its]): ClosedEntry => {
    const at = new Map<string, Set<number>>();
    for (const { level, c } of its) (at.get(c.tiles) ?? at.set(c.tiles, new Set()).get(c.tiles)!).add(level);
    const sizes = [...at].map(([tiles, ls]) => ({ tiles, levels: [...ls].sort((a, b) => a - b) })).sort((a, b) => cmp(a.tiles, b.tiles));
    const pictures = [...new Set(its.map((x) => x.c.drawn))].filter((n) => shapes[n]).sort(cmp);
    const linked = sizes.filter((s) => refs[s.tiles]);
    return { key, times: its.length, sizes, picture: pictures[pictures.length - 1] ?? null, link: linked.length ? linked[linked.length - 1].tiles : null };
  });
  return out.sort((a, b) => cmp(a.sizes[0].tiles, b.sizes[0].tiles));
}

const big = (s: string): string => BigInt(s).toLocaleString('en-US');

export function ClosedPanel(props: { rule: string; combo: string; levels: readonly ClosedLevel[]; waiting: number | null; shapes: Readonly<Record<string, Shape>>; near: readonly (readonly [string, string, number])[]; refs: Readonly<Record<string, ClosedRef>>; onClear: () => void }): JSX.Element {
  const { levels, shapes, refs } = props;
  const entries = closedEntries(levels, shapes, props.near, refs);
  const total = levels.reduce((n, l) => n + l.circuits.length, 0);
  const upTo = levels.length ? Math.max(...levels.map((l) => l.level)) : null;
  const rule = [...props.rule].map(Number);
  return (
    <aside className="dp-closed" data-testid="dp-closed" data-total={total} data-upto={upTo ?? ''} data-waiting={props.waiting ?? ''}>
      <div className="dp-closed__head">
        <b>Circuits closed</b>
        <button type="button" className="dp-close" data-testid="dp-closed-clear" disabled={levels.length === 0} onClick={props.onClear}>Clear</button>
      </div>
      <p className="dp-closed__total" data-testid="dp-closed-total">
        {total.toLocaleString('en-US')} {total === 1 ? 'kind' : 'kinds'} of circuit{upTo !== null ? `, up to level ${upTo}` : ''}
        {props.waiting !== null ? <small> · level {props.waiting}…</small> : null}
      </p>
      <ul className="dp-closed__list">
        {entries.map((e) => {
          const body = (
            <>
              <CircuitDrawing shape={e.picture ? shapes[e.picture] : undefined} size={52} />
              <span className="dp-closed__text">
                <b data-testid="dp-closed-times" title={`${e.times} ${e.times === 1 ? 'kind' : 'kinds'} of circuit with this shape`}>×{e.times}</b>
                <span className="dp-closed__sizes">{e.sizes.map((s) => `${big(s.tiles)} · level${s.levels.length > 1 ? 's' : ''} ${s.levels.join(', ')}`).join('; ')}</span>
              </span>
            </>
          );
          const ref = e.link ? refs[e.link] : null;
          return (
            <li key={e.key} data-testid="dp-closed-entry" data-times={e.times} data-sizes={e.sizes.flatMap((s) => s.levels.map((l) => `${s.tiles}@${l}`)).join(' ')}>
              {ref ? <a className="dp-closed__entry" data-testid="dp-closed-link" href={circuitHref(import.meta.env.BASE_URL, { rule, combo: props.combo, ...ref })} title={`A ${big(e.link!)}-tile circuit in the circuit viewer`}>{body}</a> : <div className="dp-closed__entry">{body}</div>}
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
