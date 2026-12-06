/**
 * Two ways of choosing one hierarchy out of a circuit's list, both setting
 * the same selection (a stack as text, `stacks.ts`):
 *
 *  - `NestedStack`: a row per level, the tile at the bottom, and the tile
 *    inside its ancestors as the tiling places them; a row opened lists the
 *    places that level can sit in;
 *  - `Stepper`: the list itself, by position.
 *
 * Changing a level keeps the levels below it, and the levels above it where
 * a hierarchy still has them (`withCell`).
 */
import { useEffect, useMemo, useState } from 'react';
import { buildSystem, flatten, leafPts, levelMirror, mul, transPt, type Affine, type HexType, type MetaNode, type Pt, type TileNode } from '../../core';
import { HEX_OUTLINE } from '../../lib/hexBoard';
import { tileColor } from '../../lib/palette';
import { optionsAt, stackOf, stepIn, withCell } from './stacks';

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
export function SlotGlyph({ parent, slot, size = 56, colour = true }: { parent: HexType | null; slot: number; size?: number; colour?: boolean }): JSX.Element {
  if (!parent) return <svg className="hy-glyph" width={size} height={size} viewBox="0 0 1 1" aria-hidden="true"><path d="M0.3 0.5H0.7" className="hy-glyph__none" /></svg>;
  const g = glyphOf(parent);
  return (
    <svg className="hy-glyph" width={size} height={size} viewBox={g.viewBox} aria-hidden="true" style={{ ['--type' as string]: colour ? tileColor(parent) : 'var(--muted)' }}>
      {g.polys.map((points, i) => <polygon key={i} points={points} className={g.slots[i] === slot ? 'hy-glyph__slot' : 'hy-glyph__tile'} />)}
    </svg>
  );
}


interface ChooserProps {
  readonly texts: readonly string[];
  readonly text: string;
  /** The layers forgotten: the levels below this one are greyed. */
  readonly forgotten: number;
  /** Whether tile types are drawn in their colours. */
  readonly colour: boolean;
  onChoose(text: string): void;
}

type Seg = readonly [Pt, Pt];
const keyOf = (p: Pt): string => `${Math.round(p.x * 1e4)},${Math.round(p.y * 1e4)}`;
const segKey = (s: Seg): string => { const a = keyOf(s[0]), b = keyOf(s[1]); return a < b ? `${a} ${b}` : `${b} ${a}`; };
const outlines = new WeakMap<TileNode, Seg[]>();

/** The outline of a tile or supertile in its own frame, as the edges of its tiles that no two of them share. */
function outlineOf(node: TileNode): Seg[] {
  const hit = outlines.get(node);
  if (hit) return hit;
  let out: Seg[];
  if (node.kind === 'leaf') out = HEX_OUTLINE.map((p, i): Seg => [p, HEX_OUTLINE[(i + 1) % 6]]);
  else {
    const kept = new Map<string, Seg>();
    for (const child of node.children) {
      for (const [a, b] of outlineOf(child.node)) {
        const seg: Seg = [transPt(child.xform, a), transPt(child.xform, b)];
        const k = segKey(seg);
        if (kept.has(k)) kept.delete(k); else kept.set(k, seg);
      }
    }
    out = [...kept.values()];
  }
  outlines.set(node, out);
  return out;
}

/** Edges joined end to end into closed loops, as path data. */
function loopsD(segs: readonly Seg[]): string {
  const at = new Map<string, number[]>();
  segs.forEach((s, i) => { for (const p of s) { const k = keyOf(p); (at.get(k) ?? at.set(k, []).get(k)!).push(i); } });
  const used = new Uint8Array(segs.length);
  let d = '';
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const start = segs[i][0];
    let p = segs[i][1];
    d += `M${start.x.toFixed(3)} ${start.y.toFixed(3)}L${p.x.toFixed(3)} ${p.y.toFixed(3)}`;
    for (;;) {
      const next = (at.get(keyOf(p)) ?? []).find((j) => !used[j]);
      if (next === undefined) break;
      used[next] = 1;
      const s = segs[next];
      p = keyOf(s[0]) === keyOf(p) ? s[1] : s[0];
      d += `L${p.x.toFixed(3)} ${p.y.toFixed(3)}`;
    }
    d += 'Z';
  }
  return d;
}

/**
 * The tile and each of its ancestors as an outline, the largest first, all
 * the way to the top: an outline is worked out once per kind of supertile,
 * as the edges its children do not share, so no level's tiles are drawn.
 */
function nestedOf(leaf: HexType, text: string): { regions: { level: number; type: HexType; d: string }[]; viewBox: string; top: number } {
  const stack = stackOf(text)!;
  const top = stack.length;
  const typeAt = (k: number): HexType => (k ? stack[k - 1].parent : leaf);
  // the ancestors from the top down, each with its placement in the top one
  let node: TileNode = buildSystem('hex', top)[typeAt(top)];
  let x: Affine = [1, 0, 0, 0, 1, 0];
  const regions: { level: number; type: HexType; d: string }[] = [];
  let box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (let level = top; level >= 0; level--) {
    if (level < top) {
      const ch = (node as MetaNode).children.find((c) => c.pos === stack[level].slot)!;
      x = mul(x, ch.xform);
      node = ch.node;
    }
    const segs = outlineOf(node).map(([a, b]): Seg => [transPt(x, a), transPt(x, b)]);
    if (level === top) for (const [p] of segs) box = { x0: Math.min(box.x0, p.x), y0: Math.min(box.y0, p.y), x1: Math.max(box.x1, p.x), y1: Math.max(box.y1, p.y) };
    regions.push({ level, type: typeAt(level), d: loopsD(segs) });
  }
  const pad = 0.03 * Math.max(box.x1 - box.x0, box.y1 - box.y0) + 0.2;
  return { regions, top, viewBox: `${box.x0 - pad} ${box.y0 - pad} ${box.x1 - box.x0 + 2 * pad} ${box.y1 - box.y0 + 2 * pad}` };
}

/**
 * The tile inside its ancestors, as `nestedOf` draws it, for the stack
 * `text` read from level `from` up: the full stack from 0, or the stack with
 * its bottom levels dropped, the level-`from` supertile as the tile. Levels
 * are named as in the full stack, so both maps light the same row.
 */
function NestedMap({ leaf, text, from, open, forgotten, onOpen, testId }: { leaf: HexType; text: string; from: number; open: number; forgotten: number; onOpen(level: number): void; testId: string }): JSX.Element {
  const nested = useMemo(() => nestedOf(leaf, text), [leaf, text]);
  const top = from + nested.top;
  return (
    <figure className="hy-nested">
      <svg viewBox={nested.viewBox} role="img" aria-label={`Levels ${from} to ${top}, nested, L${from} as the tile`} data-testid={testId} data-top={top} data-from={from}>
        {nested.regions.map((r) => {
          const level = from + r.level;
          return (
            <path
              key={r.level}
              d={r.d}
              className={`hy-nested__region${r.level === 0 ? ' is-tile' : ''}${level === open ? ' is-open' : ''}${level < forgotten ? ' is-forgotten' : ''}`}
              onClick={() => level < top && onOpen(level)}
              data-level={level}
            >
              <title>{`L${level}: ${r.type}`}</title>
            </path>
          );
        })}
      </svg>
      <figcaption className="shapes-note">from L{from}</figcaption>
    </figure>
  );
}

/**
 * The hierarchy as a stack, one row per level from the top down: the type
 * at that level and the slot it sits in one level up, so the bottom row is
 * the tile's type and its slot in its level-1 supertile. Forgetting `k`
 * layers drops the bottom `k` rows, greyed here, and the type in the next
 * row up becomes the tile. Opening a row lists the other places that level
 * can sit in (the type above it and the slot), given the rows below.
 */
export function NestedStack({ texts, text, forgotten, colour, onChoose, leaf }: ChooserProps & { leaf: HexType }): JSX.Element {
  const stack = stackOf(text)!;
  const top = stack.length;
  // the row whose place is open: the lowest kept, at first
  const [open, setOpen] = useState(Math.min(forgotten, top - 1));
  useEffect(() => { setOpen((o) => (o < forgotten ? Math.min(forgotten, top - 1) : Math.min(o, top - 1))); }, [forgotten, top]);
  const cell = open + 1;
  const options = useMemo(() => optionsAt(texts, text, cell), [texts, text, cell]);
  const typeAt = (k: number): HexType => (k ? stack[k - 1].parent : leaf);
  const rows = Array.from({ length: top + 1 }, (_, i) => top - i);
  return (
    <div className="hy-stack" data-testid="hy-stack">
      <ol className="hy-rows">
        {rows.map((k) => {
          const gone = k < forgotten;
          const here = k < top ? stack[k] : null;
          return (
            <li key={k}>
              <button
                type="button"
                className={`hy-row${gone ? ' is-forgotten' : ''}${k === forgotten ? ' is-base' : ''}`}
                aria-pressed={k === open}
                disabled={!here}
                onClick={() => setOpen(k)}
                data-testid={`hy-row-${k}`}
                data-forgotten={gone}
                data-type={typeAt(k)}
              >
                <span className="hy-row__level">L{k}</span>
                {colour && <span className="hy-row__dot" style={{ background: tileColor(typeAt(k)) }} />}
                <b>{typeAt(k)}</b>
                {here && <span className="hy-row__slot">in slot {here.slot}</span>}
              </button>
            </li>
          );
        })}
      </ol>
      <div className="hy-options" data-testid="hy-options" data-level={cell}>
        <span className="shapes-note">L{open} {typeAt(open)} sits in: {count(options.length)} {options.length === 1 ? 'choice' : 'choices'}</span>
        {options.map((o) => (
          <button key={o.cell} type="button" className="hy-option" data-cell={o.cell} aria-pressed={o.cell === text.slice(2 * (cell - 1), 2 * cell)} onClick={() => onChoose(withCell(texts, text, cell, o.cell))}>
            <SlotGlyph parent={o.parent} slot={o.slot} size={36} colour={colour} />
            <span>{o.parent}, slot {o.slot}</span>
            <span className="shapes-note">{count(o.count)}</span>
          </button>
        ))}
      </div>
      <div className="hy-maps">
        <NestedMap leaf={leaf} text={text} from={0} open={open} forgotten={forgotten} onOpen={setOpen} testId="hy-nested" />
        <NestedMap leaf={typeAt(forgotten)} text={text.slice(2 * forgotten)} from={forgotten} open={open} forgotten={forgotten} onOpen={setOpen} testId="hy-nested-shifted" />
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
