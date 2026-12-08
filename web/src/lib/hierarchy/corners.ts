/**
 * Corners: which supertiles meet at a vertex, the lines that cut a corner
 * off, and taking the rings they make round a vertex off the metatiles
 * (docs/research/corners/CORNERS.md).
 *
 * **Corner** c of a type is the vertex where its edge c ends and its edge
 * c + 1 starts, going round the border in position order. Three supertiles
 * meet at every vertex. A **vertex configuration** is the three (type,
 * corner) that meet, in the order in which each lies across edge c + 1 of
 * the one before: edge c + 1 of the first against edge c′ of the second,
 * whose corner is c′. `vertexAtlas()` is every configuration of the tiling,
 * the same list at every level.
 *
 * An **edge end** is one end of one edge of a type. Two edge ends that can
 * lie on each other where edges meet are of one **end class**; a crossing
 * at depth d of an end class is the (d + 1)-th crossing from that end, on
 * every edge of the class. A **corner class** is the corners joined through
 * configurations; it owns the end classes of its corners' edges.
 *
 * A **corner arc** of (T, c) is a line of T's metatile from edge c to edge
 * c + 1. A **ring** of a corner class is one crossing of each of its end
 * classes, such that in every configuration of the class at least two of
 * the three types have the corner arc between the ring's two crossings at
 * their corner. Where all three have it the three arcs are a closed
 * **circle** round the vertex. Where two have it, the strand goes round the
 * vertex through those two and comes back into the third: a poke round a
 * corner, and the third type's two lines there are joined when the ring is
 * taken off. With `joins: false` a ring needs all three arcs in every
 * configuration, so every vertex of the class has a circle.
 *
 * `cornerStep` takes off every ring it finds, skipping one that shares a
 * crossing with one already chosen. `reduceAll` alternates depoking
 * (`depokeAll`) with corner steps until neither changes anything.
 */
import { HEX_TYPES, childType, edgeParts, gluedPairs, type HexType } from '../../core';
import { adjacencies } from '../../pages/harmonicProof/adjacency';
import type { Border, State } from '../../pages/period/period';
import { takeOff } from './takeOff';
import type { DepokeIteration, StepOptions, WholeStep } from './depoke';

/** Corner `corner` of a `type`: where its edge `corner` ends and edge `corner + 1` starts. */
export interface Corner { readonly type: HexType; readonly corner: number }

/** The three corners at a vertex: each lies across edge `corner + 1` of the one before, the first across that of the third. */
export type VertexConfig = readonly [Corner, Corner, Corner];

const cornerId = (c: Corner): number => HEX_TYPES.indexOf(c.type) * 6 + c.corner;
const cornerOf = (id: number): Corner => ({ type: HEX_TYPES[Math.floor(id / 6)], corner: id % 6 });
export const cornerName = (c: Corner): string => `${c.type}.${c.corner}`;
export const configName = (g: VertexConfig): string => g.map(cornerName).join(' ');

/** Three corner ids in the same turning order, from the start that makes the list least. */
export function leastTurn(ring: readonly number[]): number[] {
  const turns = [0, 1, 2].map((k) => [ring[k], ring[(k + 1) % 3], ring[(k + 2) % 3]]);
  return turns.sort((x, y) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2])[0];
}

/** Supertiles glued along edges: the children of one, two or three parents that lie against each other. */
class Patch {
  readonly tiles: HexType[] = [];
  private readonly glue = new Map<number, number>();

  /** The children of a parent, glued as inside it; by slot, the tile's index. */
  add(parent: HexType): number[] {
    const at: number[] = [];
    for (let s = 0; s < 8; s++) {
      const t = childType(parent, s);
      if (t) { at[s] = this.tiles.length; this.tiles.push(t); }
    }
    for (const [a, b] of gluedPairs(parent)) this.join(at[a.s], a.e, at[b.s], b.e);
    return at;
  }

  private join(a: number, e: number, b: number, f: number): void {
    this.glue.set(a * 6 + e, b * 6 + f);
    this.glue.set(b * 6 + f, a * 6 + e);
  }

  /** Edge j of parent P against edge jj of parent Q: their parts meet part for part in reverse order. */
  meet(pa: readonly number[], P: HexType, j: number, qa: readonly number[], Q: HexType, jj: number): void {
    const A = edgeParts(P, j), B = edgeParts(Q, jj);
    if (A.length !== B.length) throw new Error(`${P}.${j} has ${A.length} parts against ${B.length} of ${Q}.${jj}`);
    for (let i = 0; i < A.length; i++) {
      const x = A[i], y = B[A.length - 1 - i];
      this.join(pa[x.s], x.e, qa[y.s], y.e);
    }
  }

  /** Every vertex with all its tiles in the patch, as corner ids in turning order from its least. */
  vertices(): number[][] {
    const out: number[][] = [];
    for (let t = 0; t < this.tiles.length; t++) for (let c = 0; c < 6; c++) {
      const ring: number[] = [];
      let x = t, cc = c, whole = true;
      for (let k = 0; k < 3; k++) {
        ring.push(HEX_TYPES.indexOf(this.tiles[x]) * 6 + cc);
        const g = this.glue.get(x * 6 + (cc + 1) % 6);
        if (g === undefined) { whole = false; break; }
        x = Math.floor(g / 6);
        cc = g % 6;
      }
      if (!whole) continue;
      if (x !== t || cc !== c) throw new Error(`more than three tiles at corner ${cc} of ${this.tiles[t]}`);
      out.push(leastTurn(ring));
    }
    return out;
  }
}

let atlas: VertexConfig[] | null = null;

/**
 * Every vertex configuration of the tiling, from the substitution: the
 * vertices inside one supertile's children, those on an edge where two
 * supertiles meet (`adjacencies()`), and, for each configuration already
 * found, the vertices where its three supertiles' children meet, until
 * nothing new turns up. A vertex of level n lies inside a supertile of
 * level n + 1, on an edge of one, or at a vertex of three of them, so the
 * list is closed under the substitution and is the same at every level.
 */
export function vertexAtlas(): readonly VertexConfig[] {
  if (atlas) return atlas;
  const seen = new Map<string, number[]>();
  const queue: number[][] = [];
  const take = (p: Patch): void => {
    for (const v of p.vertices()) {
      const k = v.join(',');
      if (!seen.has(k)) { seen.set(k, v); queue.push(v); }
    }
  };
  for (const a of adjacencies()) {
    const p = new Patch();
    const x = p.add(a.T), y = p.add(a.U);
    p.meet(x, a.T, a.j, y, a.U, a.jj);
    take(p);
  }
  while (queue.length) {
    const v = queue.pop()!.map(cornerOf);
    const p = new Patch();
    const at = v.map((c) => p.add(c.type));
    for (let k = 0; k < 3; k++) {
      const a = v[k], b = v[(k + 1) % 3];
      p.meet(at[k], a.type, (a.corner + 1) % 6, at[(k + 1) % 3], b.type, b.corner);
    }
    take(p);
  }
  const sorted = [...seen.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  return (atlas = sorted.map((v) => [cornerOf(v[0]), cornerOf(v[1]), cornerOf(v[2])] as const));
}

/** One end of an edge of a type: `start` is crossing 0's end. */
export interface EdgeEnd { readonly type: HexType; readonly edge: number; readonly end: 'start' | 'end' }

/** The corners joined through configurations, with everything a ring of the class touches. */
export interface CornerClass {
  readonly corners: readonly Corner[];
  readonly configs: readonly VertexConfig[];
  /** The class's end classes, each as its edge ends. A ring has one depth for each. */
  readonly ends: readonly (readonly EdgeEnd[])[];
}

/** A class as the step uses it: everything by index. */
interface Prepared {
  readonly cls: CornerClass;
  /** Per configuration: the three types and corners, and `X[i]`, the end class of the edge between tile i and tile i + 1. */
  readonly cfg: readonly { readonly T: readonly HexType[]; readonly c: readonly number[]; readonly X: readonly number[] }[];
  /** Per corner: the end class of the end of its edge c, and of the start of its edge c + 1. */
  readonly corners: readonly { readonly T: HexType; readonly c: number; readonly inEnd: number; readonly outEnd: number }[];
}

let prepared: Prepared[] | null = null;

function prepare(): Prepared[] {
  if (prepared) return prepared;
  // end classes: the start of edge j of T lies on the end of edge jj of U when the two edges meet
  const endId = (T: HexType, j: number, end: 0 | 1): number => (HEX_TYPES.indexOf(T) * 6 + j) * 2 + end;
  const up = Array.from({ length: 108 }, (_, i) => i);
  const find = (x: number): number => { while (up[x] !== x) x = up[x] = up[up[x]]; return x; };
  for (const a of adjacencies()) {
    up[find(endId(a.T, a.j, 0))] = find(endId(a.U, a.jj, 1));
    up[find(endId(a.T, a.j, 1))] = find(endId(a.U, a.jj, 0));
  }
  // corner classes
  const cup = Array.from({ length: 54 }, (_, i) => i);
  const cfind = (x: number): number => { while (cup[x] !== x) x = cup[x] = cup[cup[x]]; return x; };
  const configs = vertexAtlas();
  for (const g of configs) { cup[cfind(cornerId(g[0]))] = cfind(cornerId(g[1])); cup[cfind(cornerId(g[1]))] = cfind(cornerId(g[2])); }
  const out: Prepared[] = [];
  const roots = [...new Set(Array.from({ length: 54 }, (_, i) => cfind(i)))];
  for (const root of roots) {
    const corners = Array.from({ length: 54 }, (_, i) => i).filter((i) => cfind(i) === root).map(cornerOf);
    const mine = configs.filter((g) => cfind(cornerId(g[0])) === root);
    const local = new Map<number, number>();
    const ends: EdgeEnd[][] = [];
    const idx = (T: HexType, j: number, end: 0 | 1): number => {
      const r = find(endId(T, j, end));
      let k = local.get(r);
      if (k === undefined) { k = ends.length; local.set(r, k); ends.push([]); }
      return k;
    };
    const cs = corners.map((c) => ({ T: c.type, c: c.corner, inEnd: idx(c.type, c.corner, 1), outEnd: idx(c.type, (c.corner + 1) % 6, 0) }));
    for (let e = 0; e < 108; e++) {
      const k = local.get(find(e));
      if (k !== undefined) ends[k].push({ type: HEX_TYPES[Math.floor(e / 12)], edge: Math.floor(e / 2) % 6, end: e % 2 ? 'end' : 'start' });
    }
    const cfg = mine.map((g) => {
      const X = g.map((c) => idx(c.type, (c.corner + 1) % 6, 0));
      g.forEach((c, i) => { if (idx(g[(i + 1) % 3].type, g[(i + 1) % 3].corner, 1) !== X[i]) throw new Error(`${configName(g)}: the edges of a configuration do not meet`); });
      return { T: g.map((c) => c.type), c: g.map((c) => c.corner), X };
    });
    out.push({ cls: { corners, configs: mine, ends }, cfg, corners: cs });
  }
  // an end class belongs to one corner class: every edge end is at a corner, and ends that meet are at one vertex
  const owner = new Map<number, number>();
  out.forEach((p, k) => p.cls.ends.forEach((es) => es.forEach((e) => {
    const r = find(endId(e.type, e.edge, e.end === 'end' ? 1 : 0));
    if (owner.has(r) && owner.get(r) !== k) throw new Error('an end class in two corner classes');
    owner.set(r, k);
  })));
  return (prepared = out);
}

/** The corner classes of the tiling. */
export function cornerClasses(): readonly CornerClass[] {
  return prepare().map((p) => p.cls);
}

const offsetsOf = (b: Border): number[] => {
  const o = [0];
  for (const m of b.perEdge) o.push(o[o.length - 1] + m);
  return o;
};

/**
 * The corner arcs of corner c of a metatile, innermost first: each as its
 * crossing on edge c and on edge c + 1 (border positions) and how far each
 * is from the corner (0 for the crossing next to it).
 */
export function cornerArcs(b: Border, c: number): { readonly p: number; readonly q: number; readonly depth: readonly [number, number] }[] {
  const o = offsetsOf(b), c1 = (c + 1) % 6;
  const out: { p: number; q: number; depth: readonly [number, number] }[] = [];
  for (let p = o[c + 1] - 1; p >= o[c]; p--) {
    const q = b.mate[p];
    if (q >= o[c1] && q < o[c1 + 1]) out.push({ p, q, depth: [o[c + 1] - 1 - p, q - o[c1]] });
  }
  return out;
}

/** What one configuration has at a ring. */
export interface CornerCase {
  readonly config: VertexConfig;
  /** By tile of the configuration: the ring's crossing on its edge c and on its edge c + 1 (border positions before the step). */
  readonly at: readonly (readonly [number, number])[];
  /** By tile: whether it has the corner arc between the two. */
  readonly arcs: readonly boolean[];
  /** All three have it: a closed circle round the vertex. */
  readonly circle: boolean;
}

/** A ring's two crossings taken off one corner of one type. Positions and lines are those of the metatile before the step. */
export interface CornerRemoval {
  readonly corner: number;
  /** The crossing on edge `corner` and the one on edge `corner + 1`. */
  readonly at: readonly [number, number];
  /** How far each is from the corner. */
  readonly depth: readonly [number, number];
  /** `arc`: the type's own corner arc is removed. `join`: its two lines there become one. */
  readonly kind: 'arc' | 'join';
  /** The lines ending at the two crossings, each by its lower border position; equal for an arc. */
  readonly lines: readonly [number, number];
  /** Every configuration this corner takes part in, and `me`, which of its three tiles this corner is. */
  readonly cases: readonly (CornerCase & { readonly me: number })[];
}

/** A circle a corner step removes: one for every vertex of this configuration in the tiling. */
export interface CornerCircle {
  readonly config: VertexConfig;
  /** By tile of the configuration: its arc, as the two border positions before the step. */
  readonly at: readonly (readonly [number, number])[];
  /** Tile passes of the three arcs together (`chords`). */
  readonly chords: number;
}

/** One type's part of a corner step: a `DepokeIteration` whose `removed` is empty and whose `corners` lists what went. */
export interface CornerIteration extends DepokeIteration { readonly corners: readonly CornerRemoval[] }

export interface CornerStep extends WholeStep {
  readonly kind: 'corner';
  readonly types: Readonly<Record<HexType, CornerIteration>>;
  /** Rings removed. */
  readonly rings: number;
  /** The circles among them, one per configuration with all three arcs. */
  readonly circles: readonly CornerCircle[];
}

export interface CornerOptions {
  /** Take a ring off where one of the three types has no arc and joins its two lines instead. Default true; false removes whole circles only. */
  readonly joins?: boolean;
  /** Remove at most this many rings. */
  readonly limit?: number;
}

type Offsets = Readonly<Record<HexType, number[]>>;

/** The depth of every end class of the ring through one crossing, or null if the arcs do not lead round every configuration. */
function ringThrough(state: State, offs: Offsets, k: Prepared, end: number, d: number): Int32Array | null {
  const depth = new Int32Array(k.cls.ends.length).fill(-1);
  depth[end] = d;
  const queue = [end];
  let left = depth.length - 1;
  const set = (x: number, v: number): void => { if (depth[x] < 0) { depth[x] = v; left--; queue.push(x); } };
  while (queue.length) {
    const X = queue.pop()!;
    for (const g of k.cfg) for (let i = 0; i < 3; i++) {
      if (g.X[i] !== X) continue;
      // tile i has the crossing at the start of its edge c + 1; an arc from it ends on its edge c
      {
        const b = state[g.T[i]], o = offs[g.T[i]], c = g.c[i], c1 = (c + 1) % 6;
        if (depth[X] >= b.perEdge[c1]) return null;
        const r = b.mate[o[c1] + depth[X]];
        if (r >= o[c] && r < o[c + 1]) set(g.X[(i + 2) % 3], o[c + 1] - 1 - r);
      }
      // tile i + 1 has it at the end of its edge c; an arc from it ends on its edge c + 1
      {
        const j = (i + 1) % 3, b = state[g.T[j]], o = offs[g.T[j]], c = g.c[j], c1 = (c + 1) % 6;
        if (depth[X] >= b.perEdge[c]) return null;
        const r = b.mate[o[c + 1] - 1 - depth[X]];
        if (r >= o[c1] && r < o[c1 + 1]) set(g.X[j], r - o[c1]);
      }
    }
  }
  return left === 0 ? depth : null;
}

/** The two crossings of a ring at one corner: on edge c, and on edge c + 1. Null when an edge has too few. */
function ringAt(state: State, offs: Offsets, T: HexType, c: number, dIn: number, dOut: number): [number, number] | null {
  const b = state[T], o = offs[T], c1 = (c + 1) % 6;
  if (dIn >= b.perEdge[c] || dOut >= b.perEdge[c1]) return null;
  return [o[c + 1] - 1 - dIn, o[c1] + dOut];
}

function casesOf(state: State, offs: Offsets, k: Prepared, depth: Int32Array): CornerCase[] | null {
  const out: CornerCase[] = [];
  for (let n = 0; n < k.cfg.length; n++) {
    const g = k.cfg[n];
    const at: [number, number][] = [];
    const arcs: boolean[] = [];
    for (let i = 0; i < 3; i++) {
      const x = ringAt(state, offs, g.T[i], g.c[i], depth[g.X[(i + 2) % 3]], depth[g.X[i]]);
      if (!x) return null;
      at.push(x);
      arcs.push(state[g.T[i]].mate[x[0]] === x[1]);
    }
    out.push({ config: k.cls.configs[n], at, arcs, circle: arcs.every(Boolean) });
  }
  return out;
}

/** A ring of a state: its corner class, the depth of each of the class's end classes, and what each configuration has there. */
export interface Ring {
  readonly cls: number;
  readonly depth: readonly number[];
  readonly cases: readonly CornerCase[];
}

/** Every ring of a state. With `joins: false`, those that are a circle in every configuration. */
export function rings(state: State, opts: CornerOptions = {}): Ring[] {
  const offs = Object.fromEntries(HEX_TYPES.map((T) => [T, offsetsOf(state[T])])) as Record<HexType, number[]>;
  const need = opts.joins === false ? 3 : 2;
  const out: Ring[] = [];
  prepare().forEach((k, cls) => {
    const seen = new Set<string>();
    k.cls.ends.forEach((es, end) => {
      const m = state[es[0].type].perEdge[es[0].edge];
      for (const e of es) if (state[e.type].perEdge[e.edge] !== m) throw new Error('edges that meet differ in crossings');
      for (let d = 0; d < m; d++) {
        const depth = ringThrough(state, offs, k, end, d);
        if (!depth) continue;
        if (process.env.CORNERS_INNERMOST && depth.some((x) => x !== 0)) continue;
        const key = depth.join(',');
        if (seen.has(key)) continue;
        seen.add(key);
        const cases = casesOf(state, offs, k, depth);
        if (!cases || !cases.every((c) => c.arcs.filter(Boolean).length >= need)) continue;
        // no crossing twice: an edge short enough that the rings of its two ends share a crossing is left alone
        const used = new Set<string>();
        let clash = false;
        for (const c of k.corners) {
          const x = ringAt(state, offs, c.T, c.c, depth[c.inEnd], depth[c.outEnd])!;
          for (const p of x) { if (used.has(`${c.T}.${p}`)) clash = true; used.add(`${c.T}.${p}`); }
        }
        if (!clash) out.push({ cls, depth: Array.from(depth), cases });
      }
    });
  });
  return out;
}

/** One corner step on all nine metatiles, or null when there is no ring. */
export function cornerStep(state: State, opts: CornerOptions = {}): CornerStep | null {
  const offs = Object.fromEntries(HEX_TYPES.map((T) => [T, offsetsOf(state[T])])) as Record<HexType, number[]>;
  const partner = Object.fromEntries(HEX_TYPES.map((T) => [T, new Int32Array(state[T].mate.length).fill(-1)])) as Record<HexType, Int32Array>;
  const removed = Object.fromEntries(HEX_TYPES.map((T) => [T, [] as CornerRemoval[]])) as Record<HexType, CornerRemoval[]>;
  const circles: CornerCircle[] = [];
  const ks = prepare();
  let count = 0;
  for (const ring of rings(state, opts)) {
    if (count >= (opts.limit ?? Infinity)) break;
    const k = ks[ring.cls];
    const at = k.corners.map((c) => ringAt(state, offs, c.T, c.c, ring.depth[c.inEnd], ring.depth[c.outEnd])!);
    if (k.corners.some((c, i) => partner[c.T][at[i][0]] >= 0 || partner[c.T][at[i][1]] >= 0)) continue;
    count++;
    k.corners.forEach((c, i) => {
      const [p, q] = at[i], b = state[c.T];
      partner[c.T][p] = q;
      partner[c.T][q] = p;
      const cases = ring.cases.flatMap((x) => x.config.flatMap((y, me) => (y.type === c.T && y.corner === c.c ? [{ ...x, me }] : [])));
      removed[c.T].push({
        corner: c.c, at: [p, q], depth: [ring.depth[c.inEnd], ring.depth[c.outEnd]],
        kind: b.mate[p] === q ? 'arc' : 'join', lines: [Math.min(p, b.mate[p]), Math.min(q, b.mate[q])], cases,
      });
    });
    for (const x of ring.cases) {
      if (x.circle) circles.push({ config: x.config, at: x.at, chords: x.config.reduce((a, y, i) => a + state[y.type].chords[x.at[i][0]], 0) });
    }
  }
  if (count === 0) return null;
  const types = {} as Record<HexType, CornerIteration>;
  const next = {} as Record<HexType, Border>;
  for (const T of HEX_TYPES) {
    const t = takeOff(state[T], offs[T], partner[T]);
    next[T] = t.state;
    types[T] = { state: t.state, removed: [], corners: removed[T].sort((x, y) => x.corner - y.corner || x.depth[0] - y.depth[0]), closed: t.closed, from: t.from, into: t.into };
  }
  return { kind: 'corner', types, state: next, orbits: 0, rings: count, circles };
}

export const isCornerStep = (s: WholeStep): s is CornerStep => (s as CornerStep).kind === 'corner';

/**
 * Depoking and corner steps in turn until no orbit is removable and there
 * is no ring: every step in order (`isCornerStep` tells them apart), and
 * the state left. `depokeAll` is passed in so this file does not depend on
 * `depoke.ts`.
 */
export function reduceWith(depokeAll: (state: State, opts?: StepOptions) => { steps: WholeStep[]; state: State }, state: State, opts: Pick<CornerOptions, 'joins'> & Pick<StepOptions, 'order'> = {}): { steps: WholeStep[]; state: State } {
  const steps: WholeStep[] = [];
  for (;;) {
    const d = depokeAll(state, { order: opts.order });
    steps.push(...d.steps);
    state = d.state;
    const c = cornerStep(state, { joins: opts.joins });
    if (!c) return { steps, state };
    steps.push(c);
    state = c.state;
  }
}

/** One configuration a corner takes part in, with what each of the three metatiles has there. */
export interface CornerView {
  readonly config: VertexConfig;
  /** Which of the three tiles the inspected corner is. */
  readonly me: number;
  /** By tile: its corner arcs at the vertex, innermost first (`cornerArcs`). */
  readonly arcs: readonly (readonly { readonly p: number; readonly q: number; readonly depth: readonly [number, number] }[])[];
  /** Closed circles round the vertex: by tile, which of its arcs is on the circle. */
  readonly circles: readonly (readonly [number, number, number])[];
}

/**
 * A corner of a type against every pair of types that can meet it at a
 * vertex: the three metatiles' corner arcs and the circles they close, per
 * configuration, and the rings of the corner's class (`rings`), which are
 * what a corner step would take off.
 */
export function inspectCorner(state: State, type: HexType, corner: number, opts: CornerOptions = {}): { readonly views: readonly CornerView[]; readonly rings: readonly Ring[] } {
  const ks = prepare();
  const cls = ks.findIndex((k) => k.corners.some((c) => c.T === type && c.c === corner));
  const views: CornerView[] = [];
  for (const g of ks[cls].cls.configs) g.forEach((y, me) => {
    if (y.type !== type || y.corner !== corner) return;
    const arcs = g.map((x) => cornerArcs(state[x.type], x.corner));
    const circles: [number, number, number][] = [];
    arcs[0].forEach((a, i) => {
      const j = arcs[1].findIndex((b) => b.depth[0] === a.depth[1]);
      if (j < 0) return;
      const k = arcs[2].findIndex((c) => c.depth[0] === arcs[1][j].depth[1] && c.depth[1] === a.depth[0]);
      if (k >= 0) circles.push([i, j, k]);
    });
    views.push({ config: g, me, arcs, circles });
  });
  return { views, rings: rings(state, opts).filter((r) => r.cls === cls) };
}
