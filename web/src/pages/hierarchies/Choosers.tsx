/**
 * Three ways of choosing one hierarchy out of a circuit's list, all setting
 * the same selection (a stack as text, `stacks.ts`):
 *
 *  - `LevelPicker`: one control per level, stepped left and right through
 *    the ancestors that level can have given the levels below;
 *  - `NestedStack`: the tile inside its ancestors as the tiling places them,
 *    a row per level, a level opened to its choices by clicking it;
 *  - `Scroller`: the list itself, by position, with a filter on what a
 *    hierarchy gives.
 */
import { useMemo, useState } from 'react';
import { buildSystem, flatten, idOf, leafPts, levelMirror, transPt, type Address, type HexType, type Pt } from '../../core';
import { tilePoints, xformInRoot } from '../../lib/hexBoard';
import { tileColor } from '../../lib/palette';
import { childOf } from '../breakdowns/lift';
import { AncestorFlow } from '../walker/AncestorFlow';
import type { World } from '../walker/possible';
import { optionsAt, stackOf, stepIn, withCell, type Filter, type Option } from './stacks';

const count = (n: number): string => n.toLocaleString('en-US');

const glyphs = new Map<HexType, { polys: string[]; slots: number[]; viewBox: string }>();
/** A supertile of one type as its rule draws it: a hexagon per slot. */
function glyphOf(parent: HexType): { polys: string[]; slots: number[]; viewBox: string } {
  let g = glyphs.get(parent);
  if (g) return g;
  const base = leafPts('hex', 'Delta');
  const insts = flatten(buildSystem('hex', 1)[parent], levelMirror(1));
  const pts = insts.map((i) => base.map((p): Pt => transPt(i.xform, p)));
  const xs = pts.flat().map((p) => p.x), ys = pts.flat().map((p) => p.y);
  const side = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + 0.4;
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2;
  g = {
    polys: pts.map((poly) => poly.map((p) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`).join(' ')),
    slots: insts.map((i) => Number(i.id)),
    viewBox: `${cx - side / 2} ${cy - side / 2} ${side} ${side}`,
  };
  glyphs.set(parent, g);
  return g;
}

/** An ancestor: its type in the type's colour, the slot the level below sits in filled. */
export function SlotGlyph({ parent, slot, size = 56 }: { parent: HexType | null; slot: number; size?: number }): JSX.Element {
  if (!parent) return <svg className="hy-glyph" width={size} height={size} viewBox="0 0 1 1" aria-hidden="true"><path d="M0.3 0.5H0.7" className="hy-glyph__none" /></svg>;
  const g = glyphOf(parent);
  return (
    <svg className="hy-glyph" width={size} height={size} viewBox={g.viewBox} aria-hidden="true" style={{ ['--type' as string]: tileColor(parent) }}>
      {g.polys.map((points, i) => <polygon key={i} points={points} className={g.slots[i] === slot ? 'hy-glyph__slot' : 'hy-glyph__tile'} />)}
    </svg>
  );
}

const nameOf = (o: Pick<Option, 'parent' | 'slot'>): string => (o.parent ? `${o.parent} · ${o.slot}` : 'ends');
/** What stands in a level's slot: the tile for level 1, the level below otherwise. */
const levelsOf = (text: string, highest: number): number[] => Array.from({ length: Math.min(highest, text.length / 2 + 1) }, (_, i) => i + 1);

interface ChooserProps {
  readonly texts: readonly string[];
  readonly text: string;
  readonly highest: number;
  onChoose(text: string): void;
}

export function LevelPicker({ texts, text, highest, onChoose }: ChooserProps): JSX.Element {
  const levels = levelsOf(text, highest);
  const options = useMemo(() => levels.map((level) => optionsAt(texts, text, level)), [texts, text, levels.length]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="hy-picker" data-testid="hy-picker">
      {levels.map((level, i) => {
        const cell = text.slice(2 * (level - 1), 2 * level);
        const at = Math.max(0, options[i].findIndex((o) => o.cell === cell));
        const here = options[i][at];
        const step = (by: number): void => onChoose(withCell(texts, text, level, options[i][(at + by + options[i].length) % options[i].length].cell));
        return (
          <div key={level} className="hy-level" data-testid={`hy-level-${level}`}>
            <span className="hy-level__name">level {level}</span>
            <SlotGlyph parent={here.parent} slot={here.slot} />
            <select value={cell} onChange={(e) => onChoose(withCell(texts, text, level, e.target.value))} aria-label={`Level ${level}`}>
              {options[i].map((o) => <option key={o.cell} value={o.cell}>{nameOf(o)} ({count(o.count)})</option>)}
            </select>
            <span className="hy-level__step">
              <button type="button" disabled={options[i].length < 2} onClick={() => step(-1)} aria-label={`Level ${level}: previous`}>‹</button>
              <span>{at + 1}/{options[i].length}</span>
              <button type="button" disabled={options[i].length < 2} onClick={() => step(1)} aria-label={`Level ${level}: next`}>›</button>
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** Ancestors are drawn on the tiling up to this level; a level-5 supertile has 16,807 tiles. */
const DRAWN = 4;

/** The tile and its ancestors up to `DRAWN`, each as the outline of every tile in it, the largest first. */
function nestedOf(leaf: HexType, text: string): { regions: { level: number; type: HexType; d: string }[]; viewBox: string } {
  const stack = stackOf(text)!;
  const top = Math.min(DRAWN, stack.length);
  const world = { root: top ? stack[top - 1].parent : leaf, level: top, startId: '' };
  const tile: Address = { leaf, path: stack.slice(0, top) };
  const below = (a: Address, n: number): Address[] => (n === 0 ? [a] : [0, 1, 2, 3, 4, 5, 6, 7].flatMap((s) => { const c = childOf(a, s); return c ? below(c, n - 1) : []; }));
  const regions: { level: number; type: HexType; d: string }[] = [];
  let box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (let level = top; level >= 0; level--) {
    const type = level ? stack[level - 1].parent : leaf;
    let d = '';
    for (const a of below({ leaf: type, path: tile.path.slice(level) }, level)) {
      const points = tilePoints(xformInRoot(world, idOf(a)));
      d += `M${points.replace(/ /g, 'L')}Z`;
      if (level === top) for (const p of points.split(' ')) { const [x, y] = p.split(',').map(Number); box = { x0: Math.min(box.x0, x), y0: Math.min(box.y0, y), x1: Math.max(box.x1, x), y1: Math.max(box.y1, y) }; }
    }
    regions.push({ level, type, d });
  }
  const pad = 0.03 * Math.max(box.x1 - box.x0, box.y1 - box.y0) + 0.2;
  return { regions, viewBox: `${box.x0 - pad} ${box.y0 - pad} ${box.x1 - box.x0 + 2 * pad} ${box.y1 - box.y0 + 2 * pad}` };
}

export function NestedStack({ texts, text, highest, onChoose, leaf }: ChooserProps & { leaf: HexType }): JSX.Element {
  const [open, setOpen] = useState(1);
  const levels = levelsOf(text, highest);
  const nested = useMemo(() => nestedOf(leaf, text), [leaf, text]);
  const level = Math.min(open, levels.length);
  const options = useMemo(() => optionsAt(texts, text, level), [texts, text, level]);
  const worlds = useMemo(() => texts.map((t): World => ({ chain: stackOf(t)!, at: { leaf, path: [] }, entry: 0 })), [texts, leaf]);
  const shown = useMemo(() => [{ chain: stackOf(text)!, at: { leaf, path: [] }, entry: 0 }], [text, leaf]);
  const stack = stackOf(text)!;
  return (
    <div className="hy-stack" data-testid="hy-stack">
      <svg className="hy-nested" viewBox={nested.viewBox} role="img" aria-label="The tile inside its ancestors">
        {nested.regions.map((r) => (
          <path
            key={r.level}
            d={r.d}
            className={`hy-nested__region${r.level === 0 ? ' is-tile' : ''}${r.level === level ? ' is-open' : ''}`}
            onClick={() => r.level > 0 && setOpen(r.level)}
          >
            <title>{r.level ? `level ${r.level}: ${r.type}` : `the tile: ${r.type}`}</title>
          </path>
        ))}
      </svg>
      <ol className="hy-rows" reversed>
        {[...levels].reverse().map((l) => {
          const link = stack[l - 1];
          return (
            <li key={l}>
              <button type="button" className="hy-row" aria-pressed={l === level} onClick={() => setOpen(l)} title={l > DRAWN ? 'Above the levels drawn' : undefined} data-testid={`hy-row-${l}`}>
                <SlotGlyph parent={link?.parent ?? null} slot={link?.slot ?? -1} size={34} />
                <span>level {l}</span>
                <b>{link ? `${link.parent} · ${link.slot}` : 'ends'}</b>
              </button>
            </li>
          );
        })}
        <li><span className="hy-row is-tile"><span className="hy-row__dot" style={{ background: tileColor(leaf) }} /><span>tile</span><b>{leaf}</b></span></li>
      </ol>
      <div className="hy-options" data-testid="hy-options">
        <span className="shapes-note">level {level}</span>
        {options.map((o) => (
          <button key={o.cell} type="button" className="hy-option" aria-pressed={o.cell === text.slice(2 * (level - 1), 2 * level)} onClick={() => onChoose(withCell(texts, text, level, o.cell))}>
            <SlotGlyph parent={o.parent} slot={o.slot} size={40} />
            <span>{nameOf(o)}</span>
            <span className="shapes-note">{count(o.count)}</span>
          </button>
        ))}
      </div>
      <AncestorFlow start={leaf} shown={shown} behind={worlds} />
    </div>
  );
}

export interface FilterChoice { readonly filter: Filter; readonly label: string; readonly count: number }

export function Scroller(props: {
  texts: readonly string[];
  at: number;
  /** The indices the filter passes, in order. */
  list: readonly number[];
  filter: Filter | null;
  /** How many hierarchies have outcomes worked out: the filter passes none of the others. */
  worked: number;
  choices: readonly FilterChoice[];
  onAt(at: number): void;
  onFilter(f: Filter | null): void;
}): JSX.Element {
  const { texts, at, list, filter, choices } = props;
  const place = list.indexOf(at);
  const value = filter ? `${filter.layers}:${filter.key}` : '';
  return (
    <div className="hy-scroller" data-testid="hy-scroller">
      <button type="button" onClick={() => props.onAt(stepIn(list, at, -1))} disabled={!list.length} aria-label="Previous hierarchy">‹ previous</button>
      <button type="button" onClick={() => props.onAt(stepIn(list, at, 1))} disabled={!list.length} aria-label="Next hierarchy">next ›</button>
      <button type="button" onClick={() => props.onAt(list[Math.floor(Math.random() * list.length)])} disabled={!list.length}>random</button>
      <input
        type="range"
        min={0}
        max={Math.max(0, list.length - 1)}
        value={Math.max(0, place)}
        onChange={(e) => props.onAt(list[Number(e.target.value)])}
        disabled={list.length < 2}
        aria-label="Position in the list"
      />
      <span data-testid="hy-position">{place >= 0 ? count(place + 1) : '–'} of {count(list.length)}{filter && props.worked < texts.length ? `, among the ${count(props.worked)} worked out` : ''}</span>
      <label>
        only{' '}
        <select value={value} onChange={(e) => props.onFilter(choices.find((c) => `${c.filter.layers}:${c.filter.key}` === e.target.value)?.filter ?? null)} data-testid="hy-filter">
          <option value="">all {count(texts.length)}</option>
          {filter && !choices.some((c) => `${c.filter.layers}:${c.filter.key}` === value) && <option value={value}>{value}</option>}
          {choices.map((c) => <option key={`${c.filter.layers}:${c.filter.key}`} value={`${c.filter.layers}:${c.filter.key}`}>{c.label} ({count(c.count)})</option>)}
        </select>
      </label>
    </div>
  );
}

/** A stack spelt out from the tile up: `Xi in Psi·3 in Psi·1`. */
export function spelt(leaf: HexType, text: string): string {
  return [leaf, ...stackOf(text)!.map((l) => `${l.parent}·${l.slot}`)].join(' in ');
}
