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
import { useEffect, useMemo, useState } from 'react';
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
  /** The layers forgotten: levels up to this one are drawn greyed. */
  readonly forgotten: number;
  onChoose(text: string): void;
}

export function LevelPicker({ texts, text, forgotten, onChoose }: ChooserProps): JSX.Element {
  const levels = levelsOf(text);
  const options = useMemo(() => levels.map((level) => optionsAt(texts, text, level)), [texts, text, levels.length]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="hy-picker" data-testid="hy-picker">
      {levels.map((level, i) => {
        const cell = text.slice(2 * (level - 1), 2 * level);
        const at = Math.max(0, options[i].findIndex((o) => o.cell === cell));
        const here = options[i][at];
        const step = (by: number): void => onChoose(withCell(texts, text, level, options[i][(at + by + options[i].length) % options[i].length].cell));
        return (
          <div key={level} className={`hy-level${level <= forgotten ? ' is-forgotten' : ''}`} data-testid={`hy-level-${level}`} data-forgotten={level <= forgotten}>
            <span className="hy-level__name">level {level}</span>
            <SlotGlyph parent={here.parent} slot={here.slot} />
            <select value={cell} disabled={options[i].length < 2} onChange={(e) => onChoose(withCell(texts, text, level, e.target.value))} aria-label={`Level ${level}`}>
              {options[i].map((o) => <option key={o.cell} value={o.cell}>{nameOf(o)} ({count(o.count)})</option>)}
            </select>
            <span className="hy-level__step">
              <button type="button" disabled={options[i].length < 2} onClick={() => step(-1)} aria-label={`Level ${level}: previous`}>‹</button>
              <span data-testid={`hy-level-${level}-at`}>{at + 1}/{options[i].length}</span>
              <button type="button" disabled={options[i].length < 2} onClick={() => step(1)} aria-label={`Level ${level}: next`}>›</button>
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** The levels drawn below the top: a level-4 supertile has 2,401 tiles, and anything smaller than its level-4 descendants is too small to see. */
const DRAWN = 4;

/**
 * The tile and its ancestors, each as the outline of every tile in it, the
 * largest first. Above `DRAWN` levels the picture is drawn in the tiling
 * `base` levels up, a level-`base` supertile standing for a tile, so the top
 * is always the whole hierarchy.
 */
function nestedOf(leaf: HexType, text: string): { regions: { level: number; type: HexType; d: string }[]; viewBox: string; base: number; top: number } {
  const stack = stackOf(text)!;
  const top = stack.length;
  const base = Math.max(0, top - DRAWN);
  const world = { root: top ? stack[top - 1].parent : leaf, level: top - base, startId: '' };
  const tile: Address = { leaf: base ? stack[base - 1].parent : leaf, path: stack.slice(base, top) };
  const below = (a: Address, n: number): Address[] => (n === 0 ? [a] : [0, 1, 2, 3, 4, 5, 6, 7].flatMap((s) => { const c = childOf(a, s); return c ? below(c, n - 1) : []; }));
  const regions: { level: number; type: HexType; d: string }[] = [];
  let box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (let level = top; level >= base; level--) {
    const type = level ? stack[level - 1].parent : leaf;
    let d = '';
    for (const a of below({ leaf: type, path: tile.path.slice(level - base) }, level - base)) {
      const points = tilePoints(xformInRoot(world, idOf(a)));
      d += `M${points.replace(/ /g, 'L')}Z`;
      if (level === top) for (const p of points.split(' ')) { const [x, y] = p.split(',').map(Number); box = { x0: Math.min(box.x0, x), y0: Math.min(box.y0, y), x1: Math.max(box.x1, x), y1: Math.max(box.y1, y) }; }
    }
    regions.push({ level, type, d });
  }
  const pad = 0.03 * Math.max(box.x1 - box.x0, box.y1 - box.y0) + 0.2;
  return { regions, base, top, viewBox: `${box.x0 - pad} ${box.y0 - pad} ${box.x1 - box.x0 + 2 * pad} ${box.y1 - box.y0 + 2 * pad}` };
}

export function NestedStack({ texts, text, forgotten, onChoose, leaf }: ChooserProps & { leaf: HexType }): JSX.Element {
  // open the lowest level that is not forgotten
  const [open, setOpen] = useState(forgotten + 1);
  useEffect(() => { setOpen((o) => (o <= forgotten ? forgotten + 1 : o)); }, [forgotten]);
  const levels = levelsOf(text);
  const nested = useMemo(() => nestedOf(leaf, text), [leaf, text]);
  const level = Math.min(open, levels.length);
  const options = useMemo(() => optionsAt(texts, text, level), [texts, text, level]);
  const stack = stackOf(text)!;
  return (
    <div className="hy-stack" data-testid="hy-stack">
      <figure className="hy-nested">
      <svg viewBox={nested.viewBox} role="img" aria-label={`Levels ${nested.base + 1} to ${nested.top} of the hierarchy`} data-testid="hy-nested" data-top={nested.top}>
        {nested.regions.map((r) => (
          <path
            key={r.level}
            d={r.d}
            className={`hy-nested__region${r.level === nested.base ? ' is-tile' : ''}${r.level === level ? ' is-open' : ''}${r.level < forgotten ? ' is-forgotten' : ''}`}
            onClick={() => r.level > 0 && setOpen(r.level)}
            data-level={r.level}
          >
            <title>{r.level ? `level ${r.level}: ${r.type}` : `the tile: ${r.type}`}</title>
          </path>
        ))}
      </svg>
      <figcaption className="shapes-note">{nested.base ? `a level-${nested.base} supertile in levels ${nested.base + 1} to ${nested.top}` : `the tile in levels 1 to ${nested.top}`}</figcaption>
      </figure>
      <ol className="hy-rows" reversed>
        {[...levels].reverse().map((l) => {
          const link = stack[l - 1];
          return (
            <li key={l}>
              <button type="button" className={`hy-row${l <= forgotten ? ' is-forgotten' : ''}`} aria-pressed={l === level} onClick={() => setOpen(l)} data-testid={`hy-row-${l}`} data-forgotten={l <= forgotten}>
                <SlotGlyph parent={link.parent} slot={link.slot} size={34} />
                <span>level {l}</span>
                <b>{nameOf(link)}</b>
              </button>
            </li>
          );
        })}
        <li><span className="hy-row is-tile is-forgotten" data-testid="hy-row-0" data-forgotten="true"><span className="hy-row__dot" style={{ background: tileColor(leaf) }} /><span>tile</span><b>{leaf}</b></span></li>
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
