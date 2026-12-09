/**
 * The circuits of one combination for the Circuits gallery: the circuit
 * classes of the cycle its reduced metatiles fall into (`catalogue.ts`,
 * in the order of `attractor-inventory.ts`), the one-off circuits closing
 * before the cycle, each class's reduced-metatile form, and real drawings
 * of the circuits from the renormalisation (`CircuitShapes`).
 *
 * The form is the metatiles that hold the circuit's lines as they are when
 * it closes (`CircuitParts`): the children of the supertile it closes in,
 * the three metatiles round the vertex of a corner circle, the two that
 * meet across the edge of two turns, or the one metatile whose joins close
 * it. They are glued edge to edge, same way round, as in the tiling.
 *
 * A drawing is a circuit of the renormalisation with the class's tile
 * count, preferring one born in the class's type at its level. The
 * renormalisation does not know the depoked classes, so classes with the
 * same count in one combination get the same drawing; for every
 * representative the circuits of the renormalisation with a class's count
 * all have one shape (`circuits-gallery.ts` checks).
 *
 * Pure: no DOM. The page's worker and `circuit-classes/circuits-gallery.ts`
 * both run it.
 */
import { childType, gluedPairs, type HexType } from '../../core';
import { attractorOf } from '../../lib/hierarchy/attractor';
import { Borders } from '../../lib/hierarchy/borders';
import { catalogue, circuitsAt, classCount, type Catalogue } from '../../lib/hierarchy/catalogue';
import { configName } from '../../lib/hierarchy/corners';
import { DepokedLevels } from '../../lib/hierarchy/depoke';
import type { Circuit, CircuitParts } from '../../lib/hierarchy/tileCount';
import type { State } from '../period/period';
import { linesOf } from '../attractors/data';
import { coarseWithin } from '../foundations/drawings';
import { SAME_SHAPE } from './groups';
import { hausdorff, normalised, sampleClosed } from '../../lib/hierarchy/shapeCompare';
import { CircuitExpansion, type CircuitRef } from '../../lib/hierarchy/expandCircuit';
import { chainNode, chainOf, childOf, type ChainSpec, type Node } from '../metaExplorer/address';
import { cycleFrom } from '../metaExplorer/view/circuitName';
import type { StrandSource } from '../metaExplorer/follow';
import { CircuitShapes, type BornCircuit } from '../shapes/circuitShapes';

const CIRCLES = { corners: 'circles' } as const;

export type Kind = Circuit['kind'];

/** A metatile: crossings per side and its lines as (side, crossing, side, crossing), as `drawMetatile` takes them. */
export interface Metatile { readonly e: readonly number[]; readonly l: readonly number[] }

/** One metatile of a form: index into `metatiles`, its placement (turned r sixths, then moved to cx, cy) and the lines of the circuit in it. */
export type FormPiece = readonly [m: number, r: number, cx: number, cy: number, hi: readonly number[]];

export interface ClassRow {
  readonly kind: Kind;
  readonly type: HexType;
  /** The vertex configuration of a corner circle, the edges of two turns; '' otherwise. */
  readonly where: string;
  /** The state of the cycle it closes from. */
  readonly step: number;
  /** The level it first closes at; again every period. */
  readonly first: number;
  /** Tiles at first, first + p, first + 2p. */
  readonly counts: readonly string[];
  /** Per level, from the counts twelve periods up. */
  readonly growth: number | null;
  readonly form: readonly FormPiece[];
}

export interface OneOffRow {
  readonly level: number;
  readonly kind: Kind;
  readonly type: HexType;
  readonly where: string;
  readonly tiles: string;
  readonly form: readonly FormPiece[];
}

/** A circuit drawn: points scaled into 0..4095 over the larger side of its box, and where it is, for the Explorer. */
export interface Shape {
  readonly level: number;
  readonly type: string;
  readonly w: number;
  readonly h: number;
  readonly pts: readonly number[];
  readonly first: { readonly path: readonly (readonly [string, number])[]; readonly chord: readonly [number, number, number, number] };
  /** One line of a circuit of this count in the reduced build, for circuit.html (`findRef`); absent when none was found. */
  readonly ref?: Omit<CircuitRef, 'rule' | 'combo'>;
}

export interface ComboGallery {
  readonly rule: string;
  readonly combo: string;
  /** The attractor's id (`attractor.ts`). */
  readonly id: string;
  readonly L0: number;
  readonly p: number;
  readonly phase: number;
  /** The catalogue's first repeating level. */
  readonly start: number;
  readonly classes: readonly ClassRow[];
  readonly oneOffs: readonly OneOffRow[];
  readonly metatiles: readonly Metatile[];
  /** By tile count. */
  readonly shapes: Readonly<Record<string, Shape>>;
  /** Drawn counts whose outlines are near (`nearShapes`). */
  readonly near?: readonly (readonly [string, string, number])[];
}

const whereOf = (c: { kind: Kind; type: HexType; across?: Circuit['across']; round?: Circuit['round'] }): string =>
  c.across ? `${c.type}.${c.across.edge}|${c.across.type}.${c.across.toEdge}` : c.round ? configName(c.round) : '';

/** Metatiles kept once each. */
class Table {
  readonly list: Metatile[] = [];
  private readonly at = new Map<string, number>();
  add(b: State[HexType]): number {
    const key = `${b.perEdge.join(',')}/${Array.from(b.mate).join(',')}`;
    let i = this.at.get(key);
    if (i === undefined) {
      this.at.set(key, (i = this.list.length));
      this.list.push({ e: [...b.perEdge], l: linesOf(b) });
    }
    return i;
  }
}

/** The index, among a border's lines by lower end (`linesOf` order), of the line through `pos`. */
function lineIndex(b: State[HexType], pos: number): number {
  const low = Math.min(pos, b.mate[pos]);
  let k = 0;
  for (let q = 0; q < low; q++) if (b.mate[q] > q) k++;
  return k;
}

type Motion = [r: number, cx: number, cy: number];
const K = (j: number): [number, number] => [Math.cos((j * Math.PI) / 3), Math.sin((j * Math.PI) / 3)];
const place = (m: Motion, p: [number, number]): [number, number] => {
  const a = (m[0] * Math.PI) / 3, c = Math.cos(a), s = Math.sin(a);
  return [c * p[0] - s * p[1] + m[1], s * p[0] + c * p[1] + m[2]];
};

/** Piece B placed so that its side `sb` lies on side `sa` of A, the other way along, both the same way round. */
function glue(a: Motion, sa: number, sb: number): Motion {
  const r = (((sa + a[0] + 3 - sb) % 6) + 6) % 6;
  const target = place(a, K(sa + 1)), mine = place([r, 0, 0], K(sb));
  return [r, target[0] - mine[0], target[1] - mine[1]];
}

const round4 = (x: number): number => Math.round(x * 1e4) / 1e4 + 0;

/** The form of a circuit: its metatiles placed and its lines in them. */
function formOf(c: { kind: Kind; type: HexType; across?: Circuit['across']; round?: Circuit['round']; parts?: CircuitParts }, table: Table): FormPiece[] {
  const parts = c.parts;
  if (!parts) return [];
  const st = parts.state;
  const piece = (T: HexType, m: Motion, lines: readonly { pos: number }[]): FormPiece => [table.add(st[T]), m[0], round4(m[1]), round4(m[2]), lines.map((l) => lineIndex(st[T], l.pos))];
  if (c.kind === 'inside') {
    // the children of the supertile it closes in, placed by their gluing
    const kids: { slot: number; type: HexType }[] = [];
    for (let s = 0; s < 8; s++) { const t = childType(c.type, s); if (t) kids.push({ slot: s, type: t }); }
    const at = new Map<number, Motion>([[kids[0].slot, [0, 0, 0]]]);
    const glues = gluedPairs(c.type);
    for (let changed = true; changed;) {
      changed = false;
      for (const [x, y] of glues) {
        for (const [u, v] of [[x, y], [y, x]] as const) {
          const mu = at.get(u.s);
          if (mu && !at.has(v.s)) { at.set(v.s, glue(mu, u.e, v.e)); changed = true; }
        }
      }
    }
    return kids.map((k) => piece(k.type, at.get(k.slot)!, parts.lines.filter((l) => l.slot === k.slot)));
  }
  if (c.kind === 'corners' && c.round) {
    // each corner's next edge against the next corner's edge
    const g = c.round, ms: Motion[] = [[0, 0, 0]];
    for (let i = 1; i < 3; i++) ms.push(glue(ms[i - 1], g[i - 1].corner + 1, g[i].corner));
    return g.map((y, i) => piece(y.type, ms[i], [parts.lines[i]]));
  }
  if (c.kind === 'turns' && c.across) {
    const m: Motion = [0, 0, 0];
    return [piece(c.type, m, [parts.lines[0]]), piece(c.across.type, glue(m, c.across.edge, c.across.toEdge), [parts.lines[1]])];
  }
  return [piece(c.type, [0, 0, 0], parts.lines)];
}

/** The combination's levels to the cycle, its attractor and catalogue; throws `NeighbourDependent` where counts depend on the neighbours. */
export function cycleOf(rule: readonly number[], combo: string, maxLevels = 40): { stack: DepokedLevels; borders: Borders; cat: Catalogue; L0: number; p: number; phase: number; id: string } {
  const stack = new DepokedLevels(rule, combo, CIRCLES);
  for (let l = 0; !stack.repeat() && l <= maxLevels; l++) stack.state(l);
  const at = attractorOf(stack);
  if (!at) throw new Error(`the reduced levels of ${combo} do not repeat by level ${maxLevels}`);
  const borders = new Borders(rule, combo, { depoked: true, ...CIRCLES, stack });
  const cat = catalogue(borders)!;
  return { stack, borders, cat, L0: at.L0, p: at.p, phase: at.phase, id: at.id };
}

/** Classes, one-offs and forms of a combination; no drawings yet (`drawShapes`). */
export function galleryOf(ruleText: string, combo: string): ComboGallery {
  const rule = [...ruleText].map(Number);
  const { borders, cat, L0, p, phase, id } = cycleOf(rule, combo);
  const table = new Table();
  const stateOf = (L: number): number => (L + phase) % p;
  const J = 12;
  const rows = cat.classes.map((c): ClassRow => {
    const x = classCount(cat, c, J), y = classCount(cat, c, J + 1);
    return {
      kind: c.kind,
      type: c.type,
      where: whereOf(c),
      step: stateOf(c.first - 1),
      first: c.first,
      counts: [0, 1, 2].map((j) => String(classCount(cat, c, j))),
      growth: x === 0n ? null : (Number((y * 1000000n) / x) / 1000000) ** (1 / cat.period),
      form: formOf(c, table),
    };
  });
  // the classes in the order of the cycle's states, as the inventory lists them
  const classes = rows.map((_, i) => i).sort((a, b) => rows[a].step - rows[b].step || a - b).map((i) => rows[i]);
  const oneOffs: OneOffRow[] = [];
  for (let level = 0; level <= cat.start; level++) {
    for (const c of circuitsAt(borders, level)) oneOffs.push({ level, kind: c.kind, type: c.type, where: whereOf(c), tiles: String(c.tiles), form: formOf(c, table) });
  }
  return { rule: ruleText, combo, id, L0, p, phase, start: cat.start, classes, oneOffs, metatiles: table.list, shapes: {} };
}

/** Tile counts a gallery draws: every class one period apart (j = 0, 1) and every one-off. */
export function wantedCounts(g: ComboGallery): string[] {
  const out = new Set<string>();
  for (const c of g.classes) { out.add(c.counts[0]); out.add(c.counts[1]); }
  for (const o of g.oneOffs) out.add(o.tiles);
  return [...out];
}

export const SHAPE_BUDGET = 600;

function shapeOf(cs: CircuitShapes, b: BornCircuit, budget: number): Shape {
  const { pts } = coarseWithin(cs, b, budget);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const q of pts) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); }
  const s = Math.max(x1 - x0, y1 - y0) || 1;
  const out: number[] = [];
  for (const q of pts) out.push(Math.round(((q.x - x0) / s) * 4095), Math.round(((q.y - y0) / s) * 4095));
  const first = cs.firstTile(b);
  return {
    level: b.level,
    type: b.type,
    w: round4((x1 - x0) / s),
    h: round4((y1 - y0) / s),
    pts: out,
    first: { path: first.path.map((x) => [x.type, x.pos] as const), chord: [round4(first.chord[0].x), round4(first.chord[0].y), round4(first.chord[1].x), round4(first.chord[1].y)] },
  };
}

/**
 * Drawings for the counts wanted, building the renormalisation a level at a
 * time up to `maxLevel` or until every count is found; `each` hears the
 * shapes found at each level. For a count, the circuit born in the type
 * and at the level of the first class with that count is preferred, then
 * the lowest level.
 */
export function drawShapes(g: ComboGallery, opts: { maxLevel: number; budget?: number; each?: (level: number, found: Record<string, Shape>) => void; stop?: () => boolean }): Record<string, Shape> {
  const prefer = new Map<string, { type: HexType; level: number }>();
  for (const c of g.classes) if (c.kind === 'inside' && !prefer.has(c.counts[0])) prefer.set(c.counts[0], { type: c.type, level: c.first });
  return drawCounts(shapesBuild(g.rule, g.combo), wantedCounts(g), prefer, opts);
}

/** The renormalisation drawings are taken from (`drawCounts`), from level 1. */
export const shapesBuild = (rule: string, combo: string): CircuitShapes => new CircuitShapes('hex', [...rule].map(Number), [...combo].map((d) => parseInt(d, 36)), 1, 1, true);

/**
 * Drawings of the counts `wanted` from `cs`, extended a level at a time up
 * to `maxLevel` as needed; a circuit born in the type `prefer` names for its
 * count is taken over another born at the same level. `cs` keeps the levels
 * built, for the next call.
 */
export function drawCounts(cs: CircuitShapes, wanted: Iterable<string>, prefer: ReadonlyMap<string, { type: HexType; level: number }>, opts: { maxLevel: number; budget?: number; each?: (level: number, found: Record<string, Shape>) => void; stop?: () => boolean }): Record<string, Shape> {
  const want = new Set(wanted);
  const found: Record<string, Shape> = {};
  for (let L = 1; L <= opts.maxLevel && want.size; L++) {
    if (opts.stop?.()) break;
    if (L > cs.maxLevel) cs.extend(L);
    const here = new Map<string, BornCircuit>();
    for (const b of cs.born) {
      if (b.level !== L) continue;
      const n = String(b.length);
      if (!want.has(n)) continue;
      const pf = prefer.get(n), had = here.get(n);
      if (!had || (pf && b.type === pf.type && had.type !== pf.type)) here.set(n, b);
    }
    const now: Record<string, Shape> = {};
    for (const [n, b] of here) { now[n] = found[n] = shapeOf(cs, b, opts.budget ?? SHAPE_BUDGET); want.delete(n); }
    opts.each?.(L, now);
  }
  return found;
}

/** Points per outline when outlines are compared. */
const OUTLINE = 72;

/** A drawing's outline: `OUTLINE` points evenly spaced along it, centred and scaled to unit root-mean-square radius (`shapeCompare.ts`). */
export function outlineOf(sh: Shape): Float64Array {
  const p = sh.pts, n = p.length / 2, c: number[] = [];
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; c.push(p[2 * i], p[2 * i + 1], p[2 * i], p[2 * i + 1], p[2 * j], p[2 * j + 1], p[2 * j], p[2 * j + 1]); }
  return normalised(sampleClosed(c, OUTLINE));
}

function turned(a: Float64Array, t: number, flip: boolean): Float64Array {
  const c = Math.cos(t), s = Math.sin(t), o = new Float64Array(a.length);
  for (let i = 0; i < a.length; i += 2) { const x = a[i], y = flip ? -a[i + 1] : a[i + 1]; o[i] = c * x - s * y; o[i + 1] = s * x + c * y; }
  return o;
}

/** How far apart two outlines are whatever their size, turning and mirroring: the least Hausdorff distance over turns (every 3°, then to ¼°) and both hands. */
export function outlineDistance(a: Float64Array, b: Float64Array): number {
  let best = Infinity, bt = 0, bf = false;
  for (const f of [false, true]) {
    for (let k = 0; k < 120; k++) {
      const t = (k * Math.PI) / 60, h = hausdorff(turned(a, t, f), b);
      if (h < best) { best = h; bt = t; bf = f; }
    }
  }
  for (let k = -12; k <= 12; k++) best = Math.min(best, hausdorff(turned(a, bt + (k * Math.PI) / 720, bf), b));
  return best;
}

/** Pairs of drawn counts whose outlines are closer than `within`, with their distance; with `fresh`, only pairs with at least one of those counts. */
export function nearShapes(shapes: Readonly<Record<string, Shape>>, within = 2 * SAME_SHAPE, fresh?: ReadonlySet<string>): [string, string, number][] {
  const counts = Object.keys(shapes), outs = counts.map((n) => outlineOf(shapes[n]));
  const out: [string, string, number][] = [];
  for (let i = 0; i < counts.length; i++) for (let j = i + 1; j < counts.length; j++) {
    if (fresh && !fresh.has(counts[i]) && !fresh.has(counts[j])) continue;
    const d = outlineDistance(outs[i], outs[j]);
    if (d < within) out.push([counts[i], counts[j], Math.round(d * 1e4) / 1e4]);
  }
  return out;
}

/** The levels' lines walked, in the reduced build (the depoked one without `corners`), along a chain. */
function walker(rule: readonly number[], combo: string, spec: ChainSpec, corners: boolean): { src: StrandSource; chain: ReturnType<typeof chainOf> } {
  const chain = chainOf(spec), stack = new DepokedLevels(rule, combo, corners ? CIRCLES : {});
  return {
    chain,
    src: { chain, borders: { state: (l: number) => stack.state(l), composition: () => { throw new Error('not read'); } } as unknown as StrandSource['borders'], lines: () => { throw new Error('not read'); } },
  };
}

/**
 * A line of a circuit closing at `level` with `tiles` tiles, in the reduced
 * build along the default chain: the lines of the level below under the
 * chain's supertile two levels up, each walked until it closes, the first
 * whose circuit has that many tiles. Null if none there. Without `corners`,
 * in the depoked build with the corner circles left in.
 */
export function findRef(ruleText: string, combo: string, level: number, tiles: string, most = 400, corners = true): Omit<CircuitRef, 'rule' | 'combo'> | null {
  const rule = [...ruleText].map(Number), spec: ChainSpec = { leaf: 'Delta', links: [], seed: 7 };
  const { chain, src } = walker(rule, combo, spec, corners);
  const below = level - 1;
  for (const up of [2, 3]) {
    let nodes: Node[] = [chainNode(chain, below + up)];
    for (let l = below + up; l > below; l--) nodes = nodes.flatMap((n) => Array.from({ length: 8 }, (_, s) => childOf(chain, l, n, s)).filter((c): c is Node => c !== null));
    const seen = new Set<string>();
    for (const node of nodes) {
      const mate = (src.borders.state(below) as State)[node.type].mate;
      for (let a = 0; a < mate.length; a++) {
        if (mate[a] < a) continue;
        const key = `${node.up.map((x) => x.slot).join('.')}:${a}`;
        if (seen.has(key)) continue;
        const cycle = cycleFrom(src, { level: below, node, a, b: mate[a] }, most);
        if (!cycle) continue;
        for (const l of cycle) seen.add(`${l.node.up.map((x) => x.slot).join('.')}:${Math.min(l.a, l.b)}`);
        const ref = { chain: spec, level: below, node: node.up.map((x) => x.slot), a, ...(corners && { corners: 'circles' as const }) };
        try {
          const t = new CircuitExpansion({ rule, combo, ...ref }).tiles();
          if (t !== null && String(t) === tiles) return ref;
        } catch {
          // a line whose walk leaves the chain's reach
        }
      }
    }
  }
  return null;
}

/** The level each count first closes at in a gallery. */
function levelsOf(g: ComboGallery): Map<string, number> {
  const out = new Map<string, number>();
  const put = (n: string, l: number): void => { if (!out.has(n) || out.get(n)! > l) out.set(n, l); };
  for (const c of g.classes) { put(c.counts[0], c.first); put(c.counts[1], c.first + g.p); }
  // a class's own level first; a one-off's where no class has its count
  for (const o of g.oneOffs) if (!out.has(o.tiles)) put(o.tiles, o.level);
  return out;
}

/** The drawings with a line of each in the reduced build (`findRef`), for counts whose circuits close at or below `maxLevel`. */
export function withRefs(g: ComboGallery, shapes: Readonly<Record<string, Shape>>, maxLevel = 6): Record<string, Shape> {
  const levels = levelsOf(g), out: Record<string, Shape> = {};
  for (const [n, sh] of Object.entries(shapes)) {
    const level = levels.get(n);
    const ref = level !== undefined && level >= 1 && level <= maxLevel ? findRef(g.rule, g.combo, level, n) : null;
    out[n] = ref ? { ...sh, ref } : sh;
  }
  return out;
}
