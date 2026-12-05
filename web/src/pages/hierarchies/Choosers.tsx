/**
 * Three ways of choosing one hierarchy out of a circuit's list, all setting
 * the same selection (a stack as text, `stacks.ts`):
 *
 *  - `LevelPicker`: one control per level, stepped left and right through
 *    the ancestors that level can have given the levels below;
 *  - `NestedStack`: the tile inside its ancestors as the tiling places them,
 *    a row per level, a level opened to its choices by clicking it;
 *  - `Stepper`: the list itself, by position.
 *
 * Changing a level keeps the levels below it, and the levels above it where
 * a hierarchy still has them (`withCell`).
 */
import { useMemo, useState } from 'react';
import { buildSystem, flatten, idOf, leafPts, levelMirror, transPt, type Address, type HexType, type Pt } from '../../core';
import { tilePoints, xformInRoot } from '../../lib/hexBoard';
import { tileColor } from '../../lib/palette';
import { childOf } from '../breakdowns/lift';
import { optionsAt, stackOf, stepIn, withCell, type Option } from './stacks';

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

const nameOf = (o: Pick<Option, 'parent' | 'slot'>): string => `${o.parent} · ${o.slot}`;
const levelsOf = (text: string): number[] => Array.from({ length: text.length / 2 }, (_, i) => i + 1);

interface ChooserProps {
  readonly texts: readonly string[];
  readonly text: string;
  onChoose(text: string): void;
}

/** One level's control: its ancestor, the list of the ones it can have, and steps through them. */
export function LevelControl({ texts, text, onChoose, level, options, lit, onLit }: ChooserProps & { level: number; options: readonly Option[]; lit?: boolean; onLit?(level: number | null): void }): JSX.Element {
  const cell = text.slice(2 * (level - 1), 2 * level);
  const at = Math.max(0, options.findIndex((o) => o.cell === cell));
  const here = options[at];
  const choose = (next: string): void => onChoose(next);
  const step = (by: number): void => choose(withCell(texts, text, level, options[(at + by + options.length) % options.length].cell));
  return (
    <div className={`hy-level${lit ? ' is-lit' : ''}`} data-testid={`hy-level-${level}`} onMouseEnter={() => onLit?.(level)} onMouseLeave={() => onLit?.(null)}>
      <span className="hy-level__name">level {level}</span>
      <SlotGlyph parent={here.parent} slot={here.slot} />
      <select value={cell} disabled={options.length < 2} onChange={(e) => choose(withCell(texts, text, level, e.target.value))} aria-label={`Level ${level}`}>
        {options.map((o) => <option key={o.cell} value={o.cell}>{nameOf(o)} ({count(o.count)})</option>)}
      </select>
      <span className="hy-level__step">
        <button type="button" disabled={options.length < 2} onClick={() => step(-1)} aria-label={`Level ${level}: previous`}>‹</button>
        <span data-testid={`hy-level-${level}-at`}>{at + 1}/{options.length}</span>
        <button type="button" disabled={options.length < 2} onClick={() => step(1)} aria-label={`Level ${level}: next`}>›</button>
      </span>
    </div>
  );
}

/** The choices of every level of `text`, bottom up. */
export function useLevelOptions(texts: readonly string[], text: string): Option[][] {
  const levels = levelsOf(text);
  return useMemo(() => levels.map((level) => optionsAt(texts, text, level)), [texts, text, levels.length]); // eslint-disable-line react-hooks/exhaustive-deps
}

export function LevelPicker({ texts, text, onChoose, lit = null, onLit }: ChooserProps & { lit?: number | null; onLit?(level: number | null): void }): JSX.Element {
  const options = useLevelOptions(texts, text);
  return (
    <div className="hy-picker" data-testid="hy-picker">
      {options.map((o, i) => <LevelControl key={i} texts={texts} text={text} onChoose={onChoose} level={i + 1} options={o} lit={lit === i + 1} onLit={onLit} />)}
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

export function NestedStack({ texts, text, onChoose, leaf }: ChooserProps & { leaf: HexType }): JSX.Element {
  const [open, setOpen] = useState(1);
  const levels = levelsOf(text);
  const nested = useMemo(() => nestedOf(leaf, text), [leaf, text]);
  const level = Math.min(open, levels.length);
  const options = useMemo(() => optionsAt(texts, text, level), [texts, text, level]);
  const stack = stackOf(text)!;
  return (
    <div className="hy-stack" data-testid="hy-stack">
      <figure className="hy-nested">
      <svg viewBox={nested.viewBox} role="img" aria-label={`The tile inside its ancestors up to level ${Math.min(DRAWN, levels.length)}`}>
        {nested.regions.map((r) => (
          <path
            key={r.level}
            d={r.d}
            className={`hy-nested__region${r.level === 0 ? ' is-tile' : ''}${r.level === level ? ' is-open' : ''}`}
            onClick={() => r.level > 0 && setOpen(r.level)}
            data-level={r.level}
          >
            <title>{r.level ? `level ${r.level}: ${r.type}` : `the tile: ${r.type}`}</title>
          </path>
        ))}
      </svg>
      <figcaption className="shapes-note">the tile in levels 1 to {Math.min(DRAWN, levels.length)}</figcaption>
      </figure>
      <ol className="hy-rows" reversed>
        {[...levels].reverse().map((l) => {
          const link = stack[l - 1];
          return (
            <li key={l}>
              <button type="button" className="hy-row" aria-pressed={l === level} onClick={() => setOpen(l)} data-testid={`hy-row-${l}`}>
                <SlotGlyph parent={link.parent} slot={link.slot} size={34} />
                <span>level {l}</span>
                <b>{nameOf(link)}</b>
              </button>
            </li>
          );
        })}
        <li><span className="hy-row is-tile"><span className="hy-row__dot" style={{ background: tileColor(leaf) }} /><span>tile</span><b>{leaf}</b></span></li>
      </ol>
      <div className="hy-options" data-testid="hy-options" data-level={level}>
        <span className="shapes-note">level {level}: {count(options.length)} {options.length === 1 ? 'choice' : 'choices'}</span>
        {options.map((o) => (
          <button key={o.cell} type="button" className="hy-option" data-cell={o.cell} aria-pressed={o.cell === text.slice(2 * (level - 1), 2 * level)} onClick={() => onChoose(withCell(texts, text, level, o.cell))}>
            <SlotGlyph parent={o.parent} slot={o.slot} size={40} />
            <span>{nameOf(o)}</span>
            <span className="shapes-note">{count(o.count)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** Steps through `list` (indices into the page's list, in order): the hierarchy before, the one after, any one, or one by place. */
export function Stepper(props: { id: string; label: string; at: number; list: readonly number[]; onAt(at: number): void }): JSX.Element {
  const { at, list, id: name, label } = props;
  const place = list.indexOf(at);
  const still = !list.length || (list.length < 2 && place >= 0);
  return (
    <span className="hy-stepper" data-testid={`hy-step-${name}`}>
      <button type="button" onClick={() => props.onAt(stepIn(list, at, -1))} disabled={still} aria-label={`Previous ${label}`} data-testid={`hy-prev-${name}`}>‹</button>
      <button type="button" onClick={() => props.onAt(stepIn(list, at, 1))} disabled={still} aria-label={`Next ${label}`} data-testid={`hy-next-${name}`}>›</button>
      <input
        type="range"
        min={0}
        max={Math.max(0, list.length - 1)}
        value={Math.max(0, place)}
        onChange={(e) => props.onAt(list[Number(e.target.value)])}
        disabled={list.length < 2}
        aria-label={`Place: ${label}`}
        data-testid={`hy-place-${name}`}
      />
      <button type="button" onClick={() => props.onAt(list[Math.floor(Math.random() * list.length)])} disabled={list.length < 2} data-testid={`hy-any-${name}`}>any one</button>
    </span>
  );
}

/** A stack spelt out from the tile up: `Xi in Psi·3 in Psi·1`. */
export function spelt(leaf: HexType, text: string): string {
  return [leaf, ...stackOf(text)!.map((l) => `${l.parent}·${l.slot}`)].join(' in ');
}
