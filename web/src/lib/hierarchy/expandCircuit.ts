/**
 * A circuit of the depoked build, taken apart one level at a time from the
 * level it closes at down to the tiles, with only its own lines expanded.
 *
 * A circuit that closes at level K is a cycle of depoked lines of level
 * K − 1 (`cycleFrom`): each leaves its supertile across an edge into the
 * next. A depoked line of level l is a stretch of the strand (DEPOKE.md, T1);
 * at level l − 1 the same stretch is a run of depoked lines of the children
 * and, where the line was joined through a pair taken off, of the
 * neighbour's children that held the turn. So the level-(l − 1) cycle is
 * found by walking (`next`) from the first child line of the first line,
 * and each line of level l owns the run from its own first child line to
 * the next line's. The walk crosses into neighbours wherever level l took a
 * poke out, which puts the pokes back.
 *
 * Below level 0 the depoked tile lines are swapped for the tiles' own lines
 * (`depokedLines` at level 0), walked on the raw tiles: the circuit's tiles,
 * each pass of a tile once.
 *
 * Cost is the lines walked: no supertile is expanded beyond the lines of the
 * circuit, and the nodes are named by their links up to the chain
 * (`address.ts`), so the tile count does not enter.
 */
import { HEX_TYPES, type HexType } from '../../core';
import { baseState, compose, sameBorder, sameState, type Border, type Composition, type State } from '../../pages/period/period';
import { findMatch, linesAt, lineKey } from '../../pages/strongHarmonics/lines';
import { across, chainNode, chainOf, childOf, linkOf, nodeKey, parentOf, type Chain, type ChainSpec, type Node } from '../../pages/metaExplorer/address';
import { chainThrough, canonicalSim, hexagonInCluster, internal, linksAbove, simAfter } from '../../pages/metaExplorer/canonical';
import { next, type Line, type StrandSource } from '../../pages/metaExplorer/follow';
import { IDENTITY, SQRT3_2, compose as composeMotion, crossingOn, edgeEnds, fx, fy, inwardNormal, mod6, type Motion } from '../../pages/metaExplorer/lattice';
import { clusterShape, handAt, simInverse, type Sim } from '../../pages/metaExplorer/shape';
import { lineShape, sidesApart } from '../../pages/metaExplorer/curves';
import { depokeAll, depokedLevels, depokedLines, type DepokedLevels, type WholeStep } from './depoke';
import { circuitTilesInTiling, type Tiling } from './tileCount';
import { Borders } from './borders';
import { up } from './climb';

/**
 * Where a circuit is: the combination, the chain the nodes are named
 * against, and one line of it at the level below the one it closes at: its
 * supertile (`node`: the slots of its links up to the chain, lowest first)
 * and the border position it is walked from.
 */
export interface CircuitRef {
  readonly rule: readonly number[];
  readonly combo: string;
  readonly chain: ChainSpec;
  readonly level: number;
  readonly node: readonly number[];
  readonly a: number;
}

/** The node at a level named by its slots up to the chain. */
export function nodeFromSlots(chain: Chain, level: number, slots: readonly number[]): Node {
  let n = chainNode(chain, level + slots.length);
  for (let i = slots.length - 1; i >= 0; i--) {
    const c = childOf(chain, level + i + 1, n, slots[i]);
    if (!c) throw new Error(`slot ${slots[i]} of a ${n.type} is empty`);
    n = c;
  }
  return n;
}

/** One picture of the circuit: its pieces at one level, in order round it. */
export interface Depth {
  /** The level of its depoked lines; −1 for the tiles' own lines. */
  readonly level: number;
  readonly pieces: readonly Piece[];
  /** By piece: the piece of the depth above it is part of (0 at the first depth). */
  readonly parent: Int32Array;
}

/**
 * A line of the circuit at its own level: −1 for a tile's own line (whose
 * `Line.level` is 0). `composed`: a line of the composed metatile of its
 * level (border positions of `step` of the level below), which the
 * depoked metatile gave up; the walk puts it back where two neighbours gave
 * up turns that share a crossing.
 */
export interface Piece { readonly line: Line; readonly level: number; readonly composed?: boolean; readonly put?: Put }

/**
 * A run of pieces a step put back between two depoked lines of `level`, and
 * their children. The library counts each given-up turn in the depoked line
 * through the crossing kept beside it (`tileCount.ts`): the first turn of
 * the run in the line before it (`side` −1), the last in the line after
 * (+1). While that line is drawn, the turn's tiles are already in its count.
 */
export interface Put { readonly level: number; readonly id: number; readonly side: -1 | 0 | 1 }

/** How a type's composed metatile of a level becomes its depoked one: positions each way, and which composed crossings were taken off. */
interface Above {
  readonly composed: Border;
  /** By depoked position: the composed one. */
  readonly at: Int32Array;
  /** By composed position: the depoked one, −1 for a crossing taken off. */
  readonly rank: Int32Array;
}

function aboveOf(composed: Border, steps: readonly WholeStep[], type: HexType): Above {
  let at = Int32Array.from({ length: composed.mate.length }, (_, p) => p);
  for (const s of steps) at = s.types[type].from.map((q) => at[q]);
  const rank = new Int32Array(composed.mate.length).fill(-1);
  at.forEach((c, d) => { rank[c] = d; });
  return { composed, at, rank };
}

const sameLine = (x: Line, y: Line): boolean => x.a === y.a && x.b === y.b && x.node.up.length === y.node.up.length && nodeKey(x.node) === nodeKey(y.node);
const reversed = (l: Line): Line => ({ level: l.level, node: l.node, a: l.b, b: l.a });
const offsetsOf = (perEdge: readonly number[]): number[] => { const o = [0]; for (const m of perEdge) o.push(o[o.length - 1] + m); return o; };

/** Pieces walked between checks for a cancel. */
const SLICE = 4096;

/**
 * The circuit, its lines at any level and where everything is drawn. Nodes
 * are named against a chain through the circuit's own level-K supertile
 * (`chainThrough`), so the coordinates stay small however far the original
 * chain is.
 */
export class CircuitExpansion {
  readonly chain: Chain;
  readonly stack: DepokedLevels;
  /** The level the first depth is at: one below the level the circuit closes at. */
  readonly top: number;
  readonly first: Depth;
  private readonly comps = new Map<string, Composition>();
  private readonly aboves = new Map<string, Above>();
  private readonly base: State;
  private readonly baseSteps: readonly WholeStep[];
  private readonly placer: Placer;
  private readonly full = new Map<HexType, Int32Array>();

  constructor(readonly ref: CircuitRef) {
    const chain0 = chainOf(ref.chain);
    const start = nodeFromSlots(chain0, ref.level, ref.node);
    this.chain = chainThrough(chain0, ref.level, start);
    this.stack = depokedLevels(ref.rule, ref.combo);
    this.base = baseState([...ref.rule], [...ref.combo].map(Number));
    this.baseSteps = depokeAll(this.base).steps;
    this.top = ref.level;
    const node = chainNode(this.chain, ref.level);
    const mate = this.stack.state(ref.level)[node.type].mate[ref.a];
    if (mate === undefined) throw new Error(`a ${node.type} at level ${ref.level} has no border position ${ref.a}`);
    const first: Line = { level: ref.level, node, a: ref.a, b: mate };
    const pieces: Piece[] = [];
    for (let line = first; ;) {
      pieces.push({ line, level: ref.level });
      const s = this.stepTagged(line);
      pieces.push(...s.put);
      line = s.next;
      if (sameLine(line, first)) break;
    }
    this.first = { level: ref.level, pieces, parent: new Int32Array(pieces.length) };
    this.placer = new Placer(this.chain, ref.level);
  }

  /** The first depth's pieces. */
  firstPieces(): Piece[] { return [...this.first.pieces]; }

  /** The composed metatiles of a level: `step` of the depoked level below; at level 0 the tiles. */
  composedState(q: number): State { return q === 0 ? this.base : this.stack.composed(q - 1).state; }

  private above(q: number, T: HexType): Above {
    const k = `${q}.${T}`;
    let a = this.aboves.get(k);
    if (!a) this.aboves.set(k, (a = aboveOf(this.composedState(q)[T], q === 0 ? this.baseSteps : this.stack.build(q), T)));
    return a;
  }

  private composition(L: number, T: HexType): Composition {
    const k = `${L}.${T}`;
    let c = this.comps.get(k);
    if (!c) this.comps.set(k, (c = compose(this.stack.state(L), T)));
    return c;
  }

  /**
   * From the end of a depoked line, across the edge to the depoked line the
   * strand goes on in. Where the crossing it meets was taken off on the far
   * side (an edge class that meets itself, both types giving up the turns
   * beside a shared crossing), the strand runs through those turns first:
   * they are `put` back as composed pieces, tiles' own lines at level 0.
   */
  private stepRaw(line: Line): { put: Piece[]; next: Line } {
    const q = line.level, put: Piece[] = [];
    let X = line.node, c = this.above(q, X.type).at[line.b];
    for (let guard = 0; guard < 1_000_000; guard++) {
      const ax = this.above(q, X.type), o = offsetsOf(ax.composed.perEdge);
      let j = 0;
      while (c >= o[j + 1]) j++;
      const nb = across(this.chain, q, X, j);
      if (!nb) throw new Error('the walk left the tiling');
      const ay = this.above(q, nb.node.type);
      const cy = offsetsOf(ay.composed.perEdge)[nb.edge] + (ax.composed.perEdge[j] - 1 - (c - o[j]));
      const d = ay.rank[cy];
      if (d >= 0) return { put, next: { level: q, node: nb.node, a: d, b: this.stack.state(q)[nb.node.type].mate[d] } };
      const e = ay.composed.mate[cy], l: Line = { level: q, node: nb.node, a: cy, b: e };
      put.push(q === 0 ? { line: l, level: -1 } : { line: l, level: q, composed: true });
      X = nb.node;
      c = e;
    }
    throw new Error('the strand does not come back to a crossing kept');
  }

  private puts = 0;

  /** `stepRaw`, with the pieces put back tagged by the line that counts them. */
  private stepTagged(line: Line): { put: Piece[]; next: Line } {
    const s = this.stepRaw(line), id = ++this.puts, n = s.put.length;
    return { next: s.next, put: s.put.map((p, k) => ({ ...p, put: { level: line.level, id, side: k === 0 ? -1 : k === n - 1 ? 1 : 0 } })) };
  }

  /** The line one level down that a piece starts with, walked the same way. */
  private firstBelow(p: Piece): Line {
    const l = p.line;
    if (p.level === 0) {
      let at = this.full.get(l.node.type);
      if (!at) this.full.set(l.node.type, (at = depokedLines(this.ref.rule, this.ref.combo, 0, l.node.type).at));
      const a = at[l.a];
      return { level: 0, node: l.node, a, b: this.base[l.node.type].mate[a] };
    }
    const L = p.level - 1, T = l.node.type;
    const at = p.composed ? l.a : this.above(p.level, T).at[l.a];
    const state = this.stack.state(L);
    for (const r of this.composition(L, T).routes) {
      if (r.from !== at && r.to !== at) continue;
      const e = r.from === at ? r.enters[0] : r.enters[r.enters.length - 1];
      const node = childOf(this.chain, p.level, l.node, e.slot)!;
      const mate = state[node.type].mate[e.pos];
      return r.from === at ? { level: L, node, a: e.pos, b: mate } : { level: L, node, a: mate, b: e.pos };
    }
    throw new Error(`no route of the composed ${T} at level ${p.level} ends at ${at}`);
  }

  /**
   * The pieces one level down that a piece is made of, in order: the walk
   * from the line it starts with to the line it ends with (the first of it
   * walked backwards). Where it was joined through a pair taken off, the
   * walk goes through the neighbour's lines that held the turn.
   */
  children(p: Piece): Piece[] {
    if (p.level < 0) throw new Error('a tile line has no lines below');
    const level = p.level - 1;
    const first = this.firstBelow(p), last = reversed(this.firstBelow({ ...p, line: reversed(p.line) }));
    const out: Piece[] = [{ line: first, level }];
    const done = (): Piece[] => (p.put ? out.map((c) => ({ ...c, put: c.put ?? p.put })) : out);
    if (level < 0) {
      // the tiles' own lines: nothing is taken off between tiles
      const src = { chain: this.chain, borders: { state: () => this.base }, lines: () => { throw new Error('not read'); } } as unknown as StrandSource;
      for (let line = first; !sameLine(line, last);) {
        const n = next(src, line);
        if (!n) throw new Error('the walk left the tiling');
        line = n;
        out.push({ line, level });
      }
      return done();
    }
    for (let line = first; !sameLine(line, last);) {
      const s = this.stepTagged(line);
      out.push(...s.put);
      line = s.next;
      out.push({ line, level });
    }
    return done();
  }

  /**
   * Every piece of a depth taken one level down, each one's run in turn.
   * `stop` is asked every few thousand pieces with the count so far; true
   * abandons the walk (null).
   */
  async expand(depth: Depth, stop: (walked: number) => boolean | Promise<boolean> = () => false): Promise<Depth | null> {
    if (depth.level < 0) throw new Error('the tiles have no lines below');
    const pieces: Piece[] = [], parent: number[] = [];
    let mark = SLICE;
    for (let i = 0; i < depth.pieces.length; i++) {
      const p = depth.pieces[i];
      // a tile's own line put back at level 0 stays as it is
      for (const c of p.level < 0 ? [p] : this.children(p)) { pieces.push(c); parent.push(i); }
      if (pieces.length >= mark) { mark += SLICE; if (await stop(pieces.length)) return null; }
    }
    return { level: depth.level - 1, pieces, parent: Int32Array.from(parent) };
  }

  /**
   * The circuit's tiles, exact: its first depth's pieces once round, counted
   * in this tiling (`circuitTilesInTiling`), so a turn a line takes in is
   * counted in the supertile that lies across here.
   */
  tiles(): bigint { return this.tilesOf(this.first.pieces); }

  /**
   * The tiles of each piece of the circuit, in order round it, counted in
   * this tiling: a tile's own line is one, a depoked line its count with
   * the real neighbours (`circuitTilesInTiling`), a composed piece its
   * children's; a piece put back is none while the line that counts it is
   * drawn (`Put`).
   */
  pieceCounts(pieces: readonly Piece[]): bigint[] {
    const chain = this.chain, n = pieces.length;
    const tiling: Tiling<Node> = {
      key: nodeKey,
      type: (m) => m.type,
      across: (level, m, j) => across(chain, level, m, j),
      child: (level, m, slot) => childOf(chain, level, m, slot)!,
    };
    const absorbed = (k: number): boolean => {
      const put = pieces[k].put;
      if (!put || put.side === 0) return false;
      let i = k;
      do i = (i + put.side + n) % n; while (pieces[i].put?.id === put.id && i !== k);
      const by = pieces[i];
      return !by.composed && by.level === put.level;
    };
    return pieces.map((p, k) => {
      if (absorbed(k)) return 0n;
      if (p.level < 0) return 1n;
      if (p.composed) return this.pieceCounts(this.children(p).map((c) => ({ ...c, put: undefined }))).reduce((x, y) => x + y, 0n);
      return circuitTilesInTiling(this.ref.rule, this.ref.combo, tiling, [{ level: p.level, node: p.line.node, pos: p.line.a }]);
    });
  }

  /** The tiles of the whole circuit drawn as these pieces. */
  tilesOf(pieces: readonly Piece[]): bigint { return this.pieceCounts(pieces).reduce((x, y) => x + y, 0n); }

  /** The border state a level's lines are lines of; −1: the tiles' own. */
  state(level: number): State { return level < 0 ? this.base : this.stack.state(level); }

  /**
   * Each piece as a cubic in the frame of the first depth (the level-`top`
   * hexagons, side 1): x, y of its start, two control points and its end,
   * eight numbers per piece. Lines leave each side at a right angle, as the
   * Meta Explorer draws them (`curves.ts`), so one runs on smoothly into
   * the next at the same level.
   */
  pieceCurves(pieces: readonly Piece[]): Float64Array {
    const out = new Float64Array(8 * pieces.length);
    const P = [0, 0], Q = [0, 0];
    const offs = new Map<string, number[]>();
    pieces.forEach((p, k) => {
      const l = p.line, level = Math.max(0, p.level), hand = handAt(level), state = p.composed ? this.composedState(p.level) : this.state(p.level);
      const toWorld = this.placer.frame(level);
      const ok = `${p.level}.${p.composed ? 1 : 0}.${l.node.type}`;
      let o = offs.get(ok);
      if (!o) { o = [0]; for (const m of state[l.node.type].perEdge) o.push(o[o.length - 1] + m); offs.set(ok, o); }
      const at = this.placer.at(level, l.node), perEdge = state[l.node.type].perEdge;
      const end = (pos: number, xy: number[]): { x: number; y: number; j: number } => {
        let j = 0;
        while (pos >= o![j + 1]) j++;
        const e = edgeEnds(at, hand, j);
        crossingOn(e.start, e.end, pos - o![j], perEdge[j], xy, 0);
        const nrm = inwardNormal(e.start, e.end, at);
        return { x: nrm.x, y: nrm.y, j };
      };
      const a = end(l.a, P), b = end(l.b, Q);
      const s = lineShape(P[0], P[1], Q[0], Q[1], a.x, a.y, b.x, b.y, sidesApart(a.j, b.j));
      const pts = [s.px, s.py, s.c[0], s.c[1], s.c[2], s.c[3], s.qx, s.qy];
      for (let i = 0; i < 8; i += 2) {
        const x = pts[i], y = pts[i + 1];
        out[8 * k + i] = toWorld.re * x - toWorld.im * y + toWorld.cx;
        out[8 * k + i + 1] = toWorld.im * x + toWorld.re * y + toWorld.cy;
      }
    });
    // where a piece meets one of a lower level, a crossing of its supertile is not quite where the
    // same crossing of the child is: the coarser piece's end is moved onto the finer one's, its
    // control point with it, so the chain stays closed
    const n = pieces.length;
    for (let k = 0; k < n; k++) {
      const m = (k + 1) % n;
      // a composed piece is finer than a depoked one of its level
      const rank = (p: Piece): number => 2 * p.level + (p.composed ? 0 : 1);
      if (rank(pieces[k]) === rank(pieces[m])) continue;
      const [coarse, end, fine, fend] = rank(pieces[k]) > rank(pieces[m]) ? [k, 6, m, 0] : [m, 0, k, 6];
      const dx = out[8 * fine + fend] - out[8 * coarse + end], dy = out[8 * fine + fend + 1] - out[8 * coarse + end + 1];
      const ctl = end === 6 ? 4 : 2;
      out[8 * coarse + end] += dx; out[8 * coarse + end + 1] += dy;
      out[8 * coarse + ctl] += dx; out[8 * coarse + ctl + 1] += dy;
    }
    return out;
  }

  /** The pieces of a depth as cubics (`pieceCurves`). */
  curves(depth: Depth): Float64Array { return this.pieceCurves(depth.pieces); }

  /** The hexagon of a level-`level` node in the first depth's frame: six corners, x, y each. */
  hexagon(level: number, node: Node): number[] {
    const at = this.placer.at(level, node), hand = handAt(level), w = this.placer.frame(level);
    const out: number[] = [];
    for (let j = 0; j < 6; j++) {
      const c = edgeEnds(at, hand, j).start;
      out.push(w.re * fx(c) - w.im * fy(c) + w.cx, w.im * fx(c) + w.re * fy(c) + w.cy);
    }
    return out;
  }
}

/**
 * Where supertiles sit, from their links alone. A node is placed in its
 * level's frame (`layout.ts`: the chain's node at the origin, unturned) by
 * its parent: the parent's cluster (its children's frame) is the parent's
 * placement followed by the level's similarity and the inverse of the
 * hexagon's place over its cluster (`hexagonInCluster`, CANONICAL.md), and
 * the child sits in it as `clusterShape` says.
 */
export class Placer {
  private readonly ats = new Map<string, Motion>();
  private readonly frames = new Map<number, Sim>();

  constructor(readonly chain: Chain, readonly top: number) {}

  /** From the frame of `level` to the frame of `top`. */
  frame(level: number): Sim {
    let f = this.frames.get(level);
    if (!f) {
      f = level >= this.top ? { re: 1, im: 0, cx: 0, cy: 0 } : simAfter(this.frame(level + 1), simInverse(canonicalSim(this.chain, level + 1)));
      this.frames.set(level, f);
    }
    return f;
  }

  at(level: number, node: Node): Motion {
    const key = `${level}|${nodeKey(node)}`;
    let m = this.ats.get(key);
    if (m) return m;
    if (node.up.length === 0) m = IDENTITY;
    else {
      const parent = parentOf(this.chain, level, node);
      const cluster = this.cluster(level + 1, parent);
      m = composeMotion(cluster, clusterShape(parent.type, handAt(level)).child[linkOf(this.chain, level, node).slot]!);
    }
    this.ats.set(key, m);
    return m;
  }

  /** The placement of a level-M node's cluster in the frame of M − 1. */
  cluster(M: number, node: Node): Motion {
    const at = this.at(M, node);
    const hex = hexagonInCluster(internal(linksAbove(this.chain, M, node)), handAt(M - 1));
    const rot = { re: Math.cos((at.r * Math.PI) / 3), im: Math.sin((at.r * Math.PI) / 3) };
    const s = simAfter(simAfter(canonicalSim(this.chain, M), { re: rot.re, im: rot.im, cx: fx(at), cy: fy(at) }), simInverse(hex));
    const r = mod6(Math.round(Math.atan2(s.im, s.re) / (Math.PI / 3)));
    const b = s.cy / SQRT3_2, a = s.cx - b / 2;
    const out = { r, a: Math.round(a) + 0, b: Math.round(b) + 0 };
    if (Math.abs(Math.hypot(s.re, s.im) - 1) > 1e-6 || Math.abs(out.a - a) > 1e-6 || Math.abs(out.b - b) > 1e-6) throw new Error(`level ${M}: a cluster off the lattice`);
    return out;
  }
}

/**
 * The strong-harmonic test of the Strong harmonics page (`findMatch`,
 * `strongHarmonics/lines.ts`) on the lines a circuit uses at level k:
 * whether one match of the level-k crossings to the level-(k + 2) ones
 * lifts every one of them, so that the circuit's strand two levels up is
 * the same lines in the same order. `states` holds the borders the lines
 * are lines of (depoked here, full on that page), at least to k + 2. Types
 * whose level-k metatile is the same two levels up (their pairing, and the
 * level below theirs) are held to crossing i for crossing i, as the page
 * holds types `repeatingTypes` finds.
 */
export function strongAt(states: (level: number) => State, k: number, used: Iterable<{ readonly type: HexType; readonly low: number }>): boolean {
  const lo = states(k), hi = states(k + 2);
  const arr: State[] = [];
  arr[k] = lo;
  arr[k + 2] = hi;
  const want = new Set<string>();
  for (const u of used) want.add(lineKey(u.type, u.low, lo[u.type].mate[u.low]));
  const lines = linesAt(arr, k).filter((l) => want.has(lineKey(l.type, l.p, l.q)));
  if (lines.length !== want.size) throw new Error('a line used is not a line of the level');
  const identity = new Set<HexType>();
  if (k >= 1 && sameState(states(k - 1), states(k + 1))) for (const T of HEX_TYPES) if (sameBorder(lo[T], hi[T])) identity.add(T);
  return findMatch(arr, k, lines, [], undefined, 400, identity) !== null;
}

/** The depoked lines of some pieces, each once: its supertile's type and the line's lower border position. Composed pieces are left out. */
export function linesUsed(pieces: readonly Piece[]): { type: HexType; low: number }[] {
  const seen = new Map<string, { type: HexType; low: number }>();
  for (const p of pieces) {
    if (p.composed) continue;
    const low = Math.min(p.line.a, p.line.b), key = `${p.line.node.type}|${low}`;
    if (!seen.has(key)) seen.set(key, { type: p.line.node.type, low });
  }
  return [...seen.values()];
}

/**
 * The lines of the full metatiles the circuit uses at each level, from its
 * tiles (`depth` at level −1) climbed one level at a time on the full
 * borders (`climb.ts`, `up`), up to the level it closes at there. Index 0 is
 * the tiles' own lines.
 */
export function fullLinesUsed(x: CircuitExpansion, tiles: Depth): { readonly borders: Borders; readonly levels: { type: HexType; low: number }[][] } {
  if (tiles.level !== -1) throw new Error('climbed from the tiles only');
  const borders = new Borders(x.ref.rule, x.ref.combo);
  const levels: { type: HexType; low: number }[][] = [];
  let lines: Line[] = tiles.pieces.map((p) => ({ ...p.line }));
  for (let level = 0; ; level++) {
    levels.push(linesUsed(lines.map((line) => ({ line, level }))));
    const above: Line[] = [];
    for (const l of lines) {
      const u = up(borders, level, l.node.type, l.a, linkOf(x.chain, level, l.node));
      if (u.closes) return { borders, levels };
      const node = parentOf(x.chain, level, l.node);
      const last = above[above.length - 1];
      if (last && last.a === u.low && nodeKey(last.node) === nodeKey(node)) continue;
      above.push({ level: level + 1, node, a: u.low, b: borders.state(level + 1)[node.type].mate[u.low] });
    }
    // the run round the end may be the run it began with
    if (above.length > 1 && sameLine(above[0], above[above.length - 1])) above.pop();
    lines = above;
  }
}
