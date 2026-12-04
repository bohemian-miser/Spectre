/**
 * The Breakdowns page's data (`public/data/breakdowns/`, written by
 * `circuit-classes/breakdown-sweep.ts`): the circuits found in the
 * combinations of one rule, and the tree they sort into: by symmetry, then by
 * the template of the breakdown at depth 1, then at depth 2
 * (`template.ts`).
 *
 * Pure: no React, no DOM.
 */
import { simplify, spanOf } from '../../lib/simplify';
import { DRAWINGS } from '../repeats/repeats';
import { symmetryLabel, type Symmetry } from './template';

/** The deepest template the page sorts by. */
export const DEPTH = 2;

export interface CircuitRow {
  /** Combination. */
  readonly c: string;
  /** The lowest level it was found at. */
  readonly l: number;
  /** Tiles. */
  readonly n: number;
  /** The largest k with word = unit*k. */
  readonly k: number;
  /** The other drawings that give the same ring: bit i for `DRAWINGS[i]`. */
  readonly s: number;
  /** A ring with slices all alike but one: how many slices, and the tiles that one differs in. */
  readonly d?: readonly [slices: number, differs: number];
  /** Templates at depths 0 to `DEPTH`, as indices into `templates`. */
  readonly t: readonly number[];
  /** The unit of the ring form, packed (`packWord`); left out of long circuits. */
  readonly w?: string;
}

export interface BreakdownData {
  readonly rule: string;
  /** Levels every combination was sampled at. */
  readonly levels: readonly number[];
  /** A further level, sampled in the `deep` combinations alone. */
  readonly deepLevel: number | null;
  readonly deep: readonly string[];
  /** Circuits longer than this were not followed. */
  readonly cap: number;
  /** Combinations the rule has, and how many of them were swept. */
  readonly combinations: number;
  readonly swept: number;
  readonly templates: readonly string[];
  readonly circuits: readonly CircuitRow[];
}

export interface Circuit {
  readonly combo: string;
  readonly level: number;
  readonly tiles: number;
  readonly symmetry: Symmetry;
  /** Templates at depths 0 to `DEPTH`. */
  readonly templates: readonly string[];
  /** The unit of the ring form: the word is `symmetry.repeat` of it. */
  readonly unit: string | null;
}

const LETTERS = 'LSR';

/** A word of L, S and R at two bits a letter, base64; any other word as it is, after `!`. */
export function packWord(word: string): string {
  if (/[^LSR]/.test(word)) return `!${word}`;
  let bin = '';
  for (let i = 0; i < word.length; i += 4) {
    let b = 0;
    for (let j = 0; j < 4 && i + j < word.length; j++) b |= LETTERS.indexOf(word[i + j]) << (2 * j);
    bin += String.fromCharCode(b);
  }
  return btoa(bin);
}

/** The first `length` letters packed in `packed`. */
export function unpackWord(packed: string, length: number): string {
  if (packed.startsWith('!')) return packed.slice(1);
  const bin = atob(packed);
  let out = '';
  for (let i = 0; i < length; i++) out += LETTERS[(bin.charCodeAt(i >> 2) >> (2 * (i & 3))) & 3];
  return out;
}

export function circuitsOf(data: BreakdownData): Circuit[] {
  return data.circuits.map((r) => ({
    combo: r.c,
    level: r.l,
    tiles: r.n,
    symmetry: { repeat: r.k, same: DRAWINGS.filter((_, i) => (r.s >> i) & 1), ...(r.d && { near: { slices: r.d[0], differs: r.d[1] } }) },
    templates: r.t.map((i) => data.templates[i]),
    unit: r.w === undefined ? null : unpackWord(r.w, r.n / r.k),
  }));
}

export interface Family {
  /** 0: a symmetry; d: a template at depth d. */
  readonly depth: number;
  /** The symmetry's label, or the template. */
  readonly text: string;
  readonly circuits: readonly Circuit[];
  readonly combinations: number;
  /** The shortest circuit with a word, for the picture. */
  readonly example: Circuit | null;
  readonly families: readonly Family[];
}

export type Order = 'circuits' | 'combinations';

/**
 * The circuits sorted into symmetries, then templates at depths 1 to `DEPTH`;
 * the largest families first. A symmetry of slices all alike but one comes
 * straight after the symmetry with every slice alike.
 */
export function familiesOf(circuits: readonly Circuit[], order: Order = 'circuits', depth = 0): Family[] {
  const by = new Map<string, Circuit[]>();
  for (const c of circuits) {
    const key = depth === 0 ? symmetryLabel(c.symmetry) : c.templates[depth];
    const g = by.get(key);
    if (g) g.push(c); else by.set(key, [c]);
  }
  const out = [...by].map(([text, members]): Family => {
    let example: Circuit | null = null;
    for (const c of members) if (c.unit !== null && (!example || c.tiles < example.tiles)) example = c;
    return {
      depth,
      text,
      circuits: members,
      combinations: new Set(members.map((c) => c.combo)).size,
      example,
      families: depth < DEPTH ? familiesOf(members, order, depth + 1) : [],
    };
  });
  const size = (f: Family): number => (order === 'circuits' ? f.circuits.length : f.combinations);
  out.sort((a, b) => size(b) - size(a) || b.circuits.length - a.circuits.length || (a.text < b.text ? -1 : 1));
  if (depth > 0) return out;
  const exact = (f: Family): string | null => { const s = f.circuits[0].symmetry; return s.near ? symmetryLabel({ repeat: s.near.slices, same: s.same }) : null; };
  const whole = out.filter((f) => exact(f) === null);
  const near = out.filter((f) => exact(f) !== null);
  return whole.flatMap((f) => [f, ...near.filter((g) => exact(g) === f.text)]).concat(near.filter((g) => !whole.some((f) => f.text === exact(g))));
}

const TURN: Record<string, number> = { L: 2, l: 1, S: 0, r: -1, R: -2 };

/**
 * The path a turn word draws, as an SVG path with its bounding box: a step
 * of one after each turn, in sixths of a turn, y down the page. The path
 * joins the middles of the edges it crosses, as a strand does. With more
 * than `detail` steps across, points that do not change the shape at that
 * detail are left out (`lib/simplify.ts`).
 */
export function pathOf(unit: string, repeat: number, detail = 240): { d: string; box: [number, number, number, number] } {
  const n = unit.length * repeat;
  const pts = new Float64Array(2 * n);
  let h = 0, x = 0, y = 0;
  for (let i = 0; i < n; i++) {
    h = (h + TURN[unit[i % unit.length]] + 6) % 6;
    const dx = Math.cos((h * Math.PI) / 3), dy = -Math.sin((h * Math.PI) / 3);
    pts[2 * i] = x + dx / 2;
    pts[2 * i + 1] = y + dy / 2;
    x += dx;
    y += dy;
  }
  const kept = simplify(pts, spanOf(pts) / detail);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, d = '';
  for (let i = 0; i < kept.length; i += 2) {
    const px = kept[i], py = kept[i + 1];
    if (px < x0) x0 = px;
    if (px > x1) x1 = px;
    if (py < y0) y0 = py;
    if (py > y1) y1 = py;
    d += `${i ? 'L' : 'M'}${+px.toFixed(2)} ${+py.toFixed(2)}`;
  }
  return { d: `${d}Z`, box: [x0, y0, x1 - x0, y1 - y0] };
}

/** Pairs of circuits of one combination at consecutive levels, the longer `lo` to `hi` times the shorter. */
export function chainLinks(circuits: readonly Circuit[], lo = 6, hi = 8): [Circuit, Circuit][] {
  const out: [Circuit, Circuit][] = [];
  const by = new Map<string, Circuit[]>();
  for (const c of circuits) {
    const g = by.get(c.combo);
    if (g) g.push(c); else by.set(c.combo, [c]);
  }
  for (const g of by.values()) {
    for (const a of g) for (const b of g) if (b.level === a.level + 1 && b.tiles >= lo * a.tiles && b.tiles <= hi * a.tiles) out.push([a, b]);
  }
  return out;
}
