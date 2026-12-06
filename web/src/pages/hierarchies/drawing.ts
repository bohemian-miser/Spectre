/**
 * Pictures for the Hierarchies page, as SVG path data.
 *
 * `originalOf` is a circuit on its tiles in one hierarchy, with every tile of
 * the level-`k` supertiles it runs through, the supertiles outlined.
 * `ringOf` is the same supertiles as tiles of the tiling `k` levels up, laid
 * over the first picture: turned, scaled and, when it fits better, mirrored,
 * so that each hexagon sits where its supertile does. A supertile keeps one
 * tone in both: its place in the order the ring first reaches it, or none
 * for a supertile whose visits all cancel.
 */
import { idOf, mul, transPt, typeAt, type Address, type Affine, type HexType, type Pt, type StrandState } from '../../core';
import { HEX_CENTRE, HEX_OUTLINE, chordD, loopsD, nodeAt, outlineSegs, pointOnEdge, strandPathD, supertileEdges, tileCentre, tilePoints, xformInRoot, type BoardWorld } from '../../lib/hexBoard';
import { boxOfPoints, expandBox, type Box } from '../../lib/viewport';
import { childOf, strandFrom, type Walker } from '../breakdowns/lift';
import { codeAbove, supertilesOf, type Visit } from '../breakdowns/starts';
import { tilesOf, type Removed, type Result, type Through } from './outcomes';

const top = (a: Address): HexType => (a.path.length ? a.path[a.path.length - 1].parent : a.leaf);
const worldOf = (a: Address): BoardWorld => ({ root: top(a), level: a.path.length, startId: '' });
const placed = (world: BoardWorld, a: Address): Affine => xformInRoot(world, idOf(a));
const outlineD = (x: Affine): string => `M${tilePoints(x).replace(/ /g, 'L')}Z`;
const below = (a: Address, n: number): Address[] => (n === 0 ? [a] : [0, 1, 2, 3, 4, 5, 6, 7].flatMap((s) => { const c = childOf(a, s); return c ? below(c, n - 1) : []; }));

/** A group of tiles drawn in one tone: an index into the ring's order, or null for the muted tone. */
export interface Toned { readonly tone: number | null; readonly d: string }

export interface Original {
  readonly strand: string;
  readonly supertiles: readonly Toned[];
  /** The supertiles' boundaries. */
  readonly boundary: string;
  readonly box: Box;
  /** Per supertile, by `codeAbove`: the mean of its tiles' centres. */
  readonly centres: ReadonlyMap<number, Pt>;
}

/** The tone of each supertile of a ring, by `codeAbove` of its address: its place in the order the ring first reaches it. */
export function tonesOf(visits: readonly Visit[]): Map<number, number> {
  const out = new Map<number, number>();
  for (const v of visits) { const code = codeAbove(v.address, 0); if (!out.has(code)) out.set(code, out.size); }
  return out;
}

export function originalOf(walker: Walker, circuit: readonly StrandState[], layers: number, visits: readonly Visit[]): Original {
  const world = worldOf(circuit[0].address);
  const tones = tonesOf(visits);
  const xforms = new Map<string, Affine>();
  const tiles: { id: string; xform: Affine; address: Address }[] = [];
  const supertiles: Toned[] = [];
  const centres = new Map<number, Pt>();
  const corners: Pt[] = [];
  for (const [code, address] of supertilesOf(circuit, layers)) {
    let d = '', x = 0, y = 0, n = 0;
    for (const a of below(address, layers)) {
      const id = idOf(a), xform = placed(world, a);
      xforms.set(id, xform);
      tiles.push({ id, xform, address: a });
      d += outlineD(xform);
      const c = tileCentre(xform);
      x += c.x; y += c.y; n++;
      corners.push(c);
    }
    centres.set(code, { x: x / n, y: y / n });
    supertiles.push({ tone: tones.get(code) ?? null, d });
  }
  const steps = circuit.map((st) => ({ type: st.address.leaf, entry: st.entry, exit: walker.exits[st.address.leaf][st.entry], xform: xforms.get(idOf(st.address))! }));
  const boundary = supertileEdges(tiles, HEX_OUTLINE, world.level).filter((e) => e.level >= layers).map((e) => `M${e.x1} ${e.y1}L${e.x2} ${e.y2}`).join('');
  return { strand: strandPathD(steps, walker.subset), supertiles, boundary, box: expandBox(boxOfPoints(corners), 1.2), centres };
}

/**
 * What a hierarchy gives with `k` layers forgotten, drawn at tile scale in
 * the tiling `k` levels up: the circuit (`resultOf`), the supertile holding
 * the first tile of the original circuit (`base`), now a tile, the supertiles
 * the original circuit runs through after its in-and-out visits are
 * cancelled (`ring`), and the outlines of the supertiles of the top `DECIDING`
 * levels of the full stack that the circuit spreads over, whose choice
 * decides it.
 */
export interface Shifted {
  readonly key: string;
  readonly tiles: number;
  readonly base: string;
  /** Whether the base tile is among the supertiles left, or the circuit goes into it and straight back out. */
  readonly baseKept: boolean;
  readonly ring: string;
  readonly levels: readonly { readonly level: number; readonly d: string }[];
  readonly strand: string;
  readonly box: Box;
}

const DECIDING = 3;

export function shiftedOf(walker: Walker, visits: readonly Visit[], k: number, result: Result, top: number): Shifted | null {
  if (result.end !== 'circuit') return null;
  const states = strandFrom(walker, result.start, result.length + 1)!.states;
  const world = worldOf(states[0].address);
  const centres = states.map((st) => tileCentre(placed(world, st.address)));
  const steps = states.map((st) => ({ type: st.address.leaf, entry: st.entry, exit: walker.exits[st.address.leaf][st.entry], xform: placed(world, st.address) }));
  const ring = new Map<number, string>();
  for (const v of visits) { const code = codeAbove(v.address, 0); if (!ring.has(code)) ring.set(code, outlineD(placed(world, v.address))); }
  const levels: { level: number; d: string }[] = [];
  for (let level = Math.max(k + 1, top - DECIDING + 1); level <= top; level++) {
    const up = level - k;
    const ids = new Set(states.map((st) => idOf({ leaf: typeAt(st.address, up), path: st.address.path.slice(up) })));
    let d = '';
    for (const id of ids) { const { node, x } = nodeAt(world, id); d += loopsD(outlineSegs(node, x)); }
    levels.push({ level, d });
  }
  return {
    key: result.key,
    tiles: states.length,
    base: outlineD(placed(world, result.start.address)),
    baseKept: ring.has(codeAbove(result.start.address, 0)),
    ring: [...ring.values()].join(''),
    levels,
    strand: strandPathD(steps, walker.subset),
    box: expandBox(boxOfPoints(centres), 1.2),
  };
}

/** The similarity (after a flip of y, with `mirror`) that best takes `from` to `to`, and the mean distance left. */
export function fit(from: readonly Pt[], to: readonly Pt[], mirror: boolean): { by: Affine; miss: number } {
  const n = from.length, sy = mirror ? -1 : 1;
  const mf = { x: from.reduce((a, p) => a + p.x, 0) / n, y: from.reduce((a, p) => a + sy * p.y, 0) / n };
  const mt = { x: to.reduce((a, p) => a + p.x, 0) / n, y: to.reduce((a, p) => a + p.y, 0) / n };
  let re = 0, im = 0, norm = 0;
  from.forEach((p, i) => {
    const u = { x: p.x - mf.x, y: sy * p.y - mf.y }, v = { x: to[i].x - mt.x, y: to[i].y - mt.y };
    re += u.x * v.x + u.y * v.y; im += u.x * v.y - u.y * v.x; norm += u.x * u.x + u.y * u.y;
  });
  // with one point, or all in one place, there is no turn to find: keep the size and move
  const a = norm > 1e-9 ? re / norm : 1, b = norm > 1e-9 ? im / norm : 0;
  // z -> (a + ib)(z - mf) + mt, with y flipped first when mirrored
  const by: Affine = [a, -b * sy, mt.x - a * mf.x + b * mf.y, b, a * sy, mt.y - b * mf.x - a * mf.y];
  return { by, miss: from.reduce((s, p, i) => { const q = transPt(by, p); return s + Math.hypot(q.x - to[i].x, q.y - to[i].y); }, 0) / n };
}

/** The middle of an edge of a tile, in the tile's frame. */
const midOf = (edge: number): Pt => ({ x: (HEX_OUTLINE[edge].x + HEX_OUTLINE[(edge + 1) % 6].x) / 2, y: (HEX_OUTLINE[edge].y + HEX_OUTLINE[(edge + 1) % 6].y) / 2 });

/** A visit drawn in its hexagon: from the edge it comes in by to the edge it leaves by, by way of the centre when they are one edge. */
function visitD(xform: Affine, v: Visit, subset: readonly number[]): string {
  const a = pointOnEdge(v.address.leaf, subset, v.entry) ?? midOf(v.entry);
  const b = pointOnEdge(v.address.leaf, subset, v.exit) ?? midOf(v.exit);
  if (v.entry !== v.exit) return chordD(xform, v.address.leaf, a, b);
  const p = transPt(xform, a), c = transPt(xform, HEX_CENTRE);
  return `M ${p.x} ${p.y} L ${(p.x + c.x) / 2} ${(p.y + c.y) / 2} L ${p.x} ${p.y}`;
}

export interface Ring {
  readonly hexes: readonly Toned[];
  /** Visits that leave by the edge the combination's pairing gives, and the ones that do not. */
  readonly strand: string;
  readonly off: string;
  /** The width of a hexagon's side. */
  readonly size: number;
  readonly box: Box;
  /** What the hexagons were moved by to lie on `over`: the identity without. */
  readonly by: Affine;
}

/**
 * The ring left of `circuit` with `layers` removed. `also` are supertiles to
 * draw besides the ring's (the ones whose visits cancelled), and `over` the
 * centres to lay the hexagons on (`Original.centres`); without, the
 * hexagons are drawn as the tiling `layers` levels up places them.
 */
export function ringOf(walker: Walker, visits: readonly Visit[], also: ReadonlyMap<number, Address> = new Map(), over?: ReadonlyMap<number, Pt>): Ring | null {
  if (!visits.length) return null;
  const world = worldOf(visits[0].address);
  const tones = tonesOf(visits);
  const at = new Map<number, { address: Address; xform: Affine }>();
  for (const v of visits) { const code = codeAbove(v.address, 0); if (!at.has(code)) at.set(code, { address: v.address, xform: placed(world, v.address) }); }
  for (const [code, address] of also) if (!at.has(code)) at.set(code, { address, xform: placed(world, address) });
  let by: Affine = [1, 0, 0, 0, 1, 0];
  if (over) {
    const codes = [...at.keys()].filter((c) => over.has(c));
    const from = codes.map((c) => tileCentre(at.get(c)!.xform)), to = codes.map((c) => over.get(c)!);
    const plain = fit(from, to, false), flipped = fit(from, to, true);
    const lay = flipped.miss < plain.miss ? flipped : plain;
    by = lay.by;
    for (const [code, t] of at) at.set(code, { address: t.address, xform: mul(lay.by, t.xform) });
  }
  const hexes = [...at].map(([code, t]): Toned => ({ tone: tones.get(code) ?? null, d: outlineD(t.xform) }));
  let strand = '', off = '';
  for (const v of visits) {
    const d = visitD(at.get(codeAbove(v.address, 0))!.xform, v, walker.subset);
    if (walker.exits[v.address.leaf][v.entry] === v.exit) strand += d; else off += d;
  }
  const one = at.values().next().value!.xform;
  const size = Math.hypot(one[0], one[3]);
  return { hexes, strand, off, size, by, box: expandBox(boxOfPoints([...at.values()].map((t) => tileCentre(t.xform))), 1.2 * size) };
}

/** A small picture of a strand: one path and the box it lies in. */
export interface Thumb { readonly d: string; readonly box: Box; readonly width: number }

/**
 * A strand on the tiles of its own tiling, moved by `by`: curved through each
 * tile up to `curved` tiles, tile centre to tile centre beyond, and closed
 * when `closed`.
 */
export function circuitThumb(walker: Walker, states: readonly StrandState[], curved = 1500, by?: Affine, closed = true): Thumb {
  const world = worldOf(states[0].address);
  const steps = states.map((st) => ({ type: st.address.leaf, entry: st.entry, exit: walker.exits[st.address.leaf][st.entry], xform: by ? mul(by, placed(world, st.address)) : placed(world, st.address) }));
  const centres = steps.map((s) => tileCentre(s.xform));
  const d = steps.length <= curved ? strandPathD(steps, walker.subset) : `M${centres.map((c) => `${c.x.toFixed(2)} ${c.y.toFixed(2)}`).join('L')}${closed ? 'Z' : ''}`;
  const box = expandBox(boxOfPoints(centres), 1);
  return { d, box, width: Math.max(box.max.x - box.min.x, box.max.y - box.min.y) };
}

/** One tile of a strand as `strandPathD` takes it. */
interface Step { readonly type: HexType; readonly entry: number; readonly exit: number; readonly xform: Affine }

/** The strands of one kind through a ring. */
export interface Passing {
  readonly key: string;
  readonly end: Through['end'];
  /** A circuit's tiles. */
  readonly length: number;
  /** The most of the ring's supertiles one of them runs through. */
  readonly on: number;
  /** The runs of up to `OUTLINED` tiles, curved through each tile. */
  readonly d: string;
  /** The longer runs tile centre to tile centre: right while a tile is a few pixels wide, and no closer. */
  readonly coarse: string;
  /** The tiles of the longer runs, for `detailOf`. */
  readonly long: readonly { readonly steps: readonly Step[]; readonly centres: readonly Pt[] }[];
  /** The outlines of the tiles of the runs in `d`. */
  readonly tiles: string;
  readonly box: Box;
}

/** Runs longer than this are drawn whole only centre to centre, and without their tiles. */
const OUTLINED = 4000;

/** The strands through a ring, one entry per key, laid where `ringOf` laid the ring (`Ring.by`). */
export function passingOf(walker: Walker, removed: Removed, by: Affine): Passing[] {
  const out = new Map<string, { key: string; end: Through['end']; length: number; on: number; d: string; coarse: string; long: { steps: Step[]; centres: Pt[] }[]; tiles: string; box: Box }>();
  for (const t of removed.through) {
    for (const run of tilesOf(walker, t)) {
      const world = worldOf(run.states[0].address);
      const steps = run.states.map((st): Step => ({ type: st.address.leaf, entry: st.entry, exit: walker.exits[st.address.leaf][st.entry], xform: mul(by, placed(world, st.address)) }));
      const centres = steps.map((st) => tileCentre(st.xform));
      const short = steps.length <= OUTLINED;
      const box = expandBox(boxOfPoints(centres), 1);
      let p = out.get(t.key);
      if (!p) out.set(t.key, p = { key: t.key, end: t.end, length: t.length, on: t.on, d: '', coarse: '', long: [], tiles: '', box });
      else {
        p.on = Math.max(p.on, t.on);
        p.box = { min: { x: Math.min(p.box.min.x, box.min.x), y: Math.min(p.box.min.y, box.min.y) }, max: { x: Math.max(p.box.max.x, box.max.x), y: Math.max(p.box.max.y, box.max.y) } };
      }
      if (short) {
        p.d += `${strandPathD(steps, walker.subset)} `;
        p.tiles += steps.map((st) => outlineD(st.xform)).join('');
      } else {
        p.coarse += `M${centres.map((c) => `${c.x.toFixed(2)} ${c.y.toFixed(2)}`).join('L')}${run.closed ? 'Z' : ''}`;
        p.long.push({ steps, centres });
      }
    }
  }
  return [...out.values()];
}

/** The longer runs of `p` inside `box`, curved through each tile: what `coarse` stands for, at the detail a close view needs. */
export function detailOf(p: Passing, subset: readonly number[], box: Box): string {
  let d = '';
  for (const run of p.long) {
    const inside = run.steps.filter((_, i) => { const c = run.centres[i]; return c.x >= box.min.x && c.x <= box.max.x && c.y >= box.min.y && c.y <= box.max.y; });
    if (inside.length) d += `${strandPathD(inside, subset)} `;
  }
  return d;
}
