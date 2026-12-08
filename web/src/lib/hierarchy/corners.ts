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
 * lie on each other where edges meet are of one **end class**. A **corner
 * class** is the corners joined through configurations; it owns the end
 * classes of its corners' edges, and every vertex of the tiling has the
 * three corners of one configuration of one class.
 *
 * A **corner arc** of (T, c) is a line of T's metatile from edge c to edge
 * c + 1; the **innermost** one joins the last crossing of edge c to the
 * first of edge c + 1. The **ring** of a corner class is the crossing
 * nearest the vertex on every edge end of the class. It is a **circle
 * ring** when every corner of the class has the innermost arc: then at
 * every vertex of the class the three arcs are a closed circle, and taking
 * the ring off removes those circles and nothing else. Once it is off, the
 * next arcs in are innermost, so nested circles go one layer a step.
 *
 * With `joins` a ring is also taken off when, in every configuration, two
 * of the three types have the arc: the strand goes round the vertex through
 * those two and back into the third, whose two lines there are joined (a
 * poke round a corner). That keeps every strand too, but the metatiles left
 * then depend on the order of steps (CORNERS.md, T4), so it is not the
 * default.
 *
 * `cornerStep` takes off every ring there is. `reduceWith` alternates
 * depoking (`depokeAll`) with corner steps until neither changes anything.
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
  /** The class's end classes, each as its edge ends. The ring is the crossing nearest the vertex on each. */
  readonly ends: readonly (readonly EdgeEnd[])[];
}

let prepared: CornerClass[] | null = null;

function prepare(): CornerClass[] {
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
  const out: CornerClass[] = [];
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
    for (const c of corners) { idx(c.type, c.corner, 1); idx(c.type, (c.corner + 1) % 6, 0); }
    for (let e = 0; e < 108; e++) {
      const k = local.get(find(e));
      if (k !== undefined) ends[k].push({ type: HEX_TYPES[Math.floor(e / 12)], edge: Math.floor(e / 2) % 6, end: e % 2 ? 'end' : 'start' });
    }
    // the start of edge c + 1 of each tile of a configuration lies on the end of edge c of the next
    for (const g of mine) g.forEach((c, i) => {
      const d = g[(i + 1) % 3];
      if (idx(d.type, d.corner, 1) !== idx(c.type, (c.corner + 1) % 6, 0)) throw new Error(`${configName(g)}: the edges of a configuration do not meet`);
    });
    out.push({ corners, configs: mine, ends });
  }
  // an end class belongs to one corner class: every edge end is at a corner, and ends that meet are at one vertex
  const owner = new Map<number, number>();
  out.forEach((p, k) => p.ends.forEach((es) => es.forEach((e) => {
    const r = find(endId(e.type, e.edge, e.end === 'end' ? 1 : 0));
    if (owner.has(r) && owner.get(r) !== k) throw new Error('an end class in two corner classes');
    owner.set(r, k);
  })));
  return (prepared = out);
}

/** The corner classes of the tiling. */
export function cornerClasses(): readonly CornerClass[] {
  return prepare();
}

const offsetsOf = (b: Border): number[] => {
  const o = [0];
  for (const m of b.perEdge) o.push(o[o.length - 1] + m);
  return o;
};

/**
 * The corner arcs of corner c of a metatile, from the corner outwards: each
 * as its crossing on edge c and on edge c + 1 (border positions) and how
 * far each is from the corner (0 for the crossing next to it).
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
  /** The last crossing of edge `corner` and the first of edge `corner + 1`. */
  readonly at: readonly [number, number];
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
  /** Also take a ring off where, in some configuration, one of the three types has no arc and joins its two lines instead. */
  readonly joins?: boolean;
  /** Remove at most this many rings. */
  readonly limit?: number;
}

type Offsets = Readonly<Record<HexType, number[]>>;

/** The ring's two crossings at one corner: the last of edge c and the first of edge c + 1. Null when either edge has none. */
function ringAt(state: State, offs: Offsets, T: HexType, c: number): [number, number] | null {
  const b = state[T], o = offs[T], c1 = (c + 1) % 6;
  if (!b.perEdge[c] || !b.perEdge[c1]) return null;
  return [o[c + 1] - 1, o[c1]];
}

function casesOf(state: State, offs: Offsets, k: CornerClass): CornerCase[] | null {
  const out: CornerCase[] = [];
  for (const config of k.configs) {
    const at: [number, number][] = [];
    const arcs: boolean[] = [];
    for (const y of config) {
      const x = ringAt(state, offs, y.type, y.corner);
      if (!x) return null;
      at.push(x);
      arcs.push(state[y.type].mate[x[0]] === x[1]);
    }
    out.push({ config, at, arcs, circle: arcs.every(Boolean) });
  }
  return out;
}

/** A ring that can be taken off: its corner class, and what each configuration of the class has there. */
export interface Ring {
  readonly cls: number;
  readonly cases: readonly CornerCase[];
}

/** The rings of a state that can be taken off: the circle rings, and with `joins` those with two arcs or three in every configuration. */
export function rings(state: State, opts: CornerOptions = {}): Ring[] {
  const offs = Object.fromEntries(HEX_TYPES.map((T) => [T, offsetsOf(state[T])])) as Record<HexType, number[]>;
  const need = opts.joins ? 2 : 3;
  const out: Ring[] = [];
  prepare().forEach((k, cls) => {
    const cases = casesOf(state, offs, k);
    if (!cases || !cases.every((c) => c.arcs.filter(Boolean).length >= need)) return;
    // an edge with one crossing and both its ends in the class would lose it twice
    const used = new Set<string>();
    for (const c of k.corners) for (const p of ringAt(state, offs, c.type, c.corner)!) {
      if (used.has(`${c.type}.${p}`)) return;
      used.add(`${c.type}.${p}`);
    }
    out.push({ cls, cases });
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
    const at = k.corners.map((c) => ringAt(state, offs, c.type, c.corner)!);
    // two rings of different classes on an edge with one crossing: the first found is taken
    if (k.corners.some((c, i) => partner[c.type][at[i][0]] >= 0 || partner[c.type][at[i][1]] >= 0)) continue;
    count++;
    k.corners.forEach((c, i) => {
      const [p, q] = at[i], b = state[c.type];
      partner[c.type][p] = q;
      partner[c.type][q] = p;
      const cases = ring.cases.flatMap((x) => x.config.flatMap((y, me) => (y.type === c.type && y.corner === c.corner ? [{ ...x, me }] : [])));
      removed[c.type].push({ corner: c.corner, at: [p, q], kind: b.mate[p] === q ? 'arc' : 'join', lines: [Math.min(p, b.mate[p]), Math.min(q, b.mate[q])], cases });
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
    types[T] = { state: t.state, removed: [], corners: removed[T].sort((x, y) => x.corner - y.corner), closed: t.closed, from: t.from, into: t.into };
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

/** What one configuration has at one layer: the crossings at depth d from the vertex on its three edges. */
export interface LayerCase {
  /** By tile: its crossing at this depth on edge c and on edge c + 1 (border positions), or null when an edge is too short. */
  readonly at: readonly (readonly [number, number] | null)[];
  /** By tile: whether it has the arc between the two. */
  readonly arcs: readonly boolean[];
  readonly circle: boolean;
}

/**
 * A layer of a corner class: the crossings at one depth from the vertex on
 * every edge end of the class. `removable`: every configuration of the
 * class has the whole circle at this depth and at every depth inside it, so
 * corner steps take it off (the innermost first). `some`: at least one
 * configuration has the circle here, but not all, or a layer inside it is
 * in the way. `none`: no configuration has it.
 */
export interface CornerLayer {
  readonly depth: number;
  readonly verdict: 'removable' | 'some' | 'none';
  /** Configurations of the class, those with the whole circle at this depth, and those with exactly two of the three arcs. */
  readonly configs: number;
  readonly circles: number;
  readonly twoOfThree: number;
  /** Every configuration has two arcs or three at this depth and at every depth inside it: a ring with joins (C10). */
  readonly ring: boolean;
}

function layerCase(state: State, g: VertexConfig, d: number): LayerCase {
  const at = g.map((y): readonly [number, number] | null => {
    const b = state[y.type], o = offsetsOf(b), c1 = (y.corner + 1) % 6;
    return d < b.perEdge[y.corner] && d < b.perEdge[c1] ? [o[y.corner + 1] - 1 - d, o[c1] + d] : null;
  });
  const arcs = g.map((y, i) => at[i] !== null && state[y.type].mate[at[i]![0]] === at[i]![1]);
  return { at, arcs, circle: arcs.every(Boolean) };
}

/** The layers of a corner class in a state, from the vertex outwards, as far as some corner of the class has an arc at that depth. */
export function cornerLayers(state: State, cls: number): CornerLayer[] {
  const k = prepare()[cls];
  const deepest = Math.max(...k.corners.map((c) => Math.min(state[c.type].perEdge[c.corner], state[c.type].perEdge[(c.corner + 1) % 6])));
  const out: CornerLayer[] = [];
  let whole = true, ring = true, last = 0;
  for (let d = 0; d < deepest; d++) {
    const cases = k.configs.map((g) => layerCase(state, g, d));
    const circles = cases.filter((c) => c.circle).length;
    const twoOfThree = cases.filter((c) => c.arcs.filter(Boolean).length === 2).length;
    whole = whole && circles === cases.length;
    ring = ring && circles + twoOfThree === cases.length;
    out.push({ depth: d, verdict: whole ? 'removable' : circles ? 'some' : 'none', configs: cases.length, circles, twoOfThree, ring });
    if (cases.some((c) => c.arcs.some(Boolean))) last = d + 1;
  }
  return out.slice(0, last);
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
  /** What this configuration has at each layer of the class (`cornerLayers`), in the same order. */
  readonly layers: readonly LayerCase[];
}

/** A corner against everything that can meet it at a vertex. */
export interface CornerInspection {
  /** The corner's class (index into `cornerClasses()`). */
  readonly cls: number;
  /** Every configuration of the atlas that has the corner, once for each place it has it. */
  readonly views: readonly CornerView[];
  /** The class's layers, from the vertex outwards. */
  readonly layers: readonly CornerLayer[];
  /** The rings a corner step would take off now. */
  readonly rings: readonly Ring[];
  /** Configurations listed, layers, and how many of them are removable. */
  readonly summary: { readonly configs: number; readonly layers: number; readonly removable: number; readonly circlesPerLayer: readonly number[] };
}

/**
 * A corner of a type against every pair of types that can meet it at a
 * vertex: the three metatiles' corner arcs and the circles they close, per
 * configuration; the layers of the corner's class with a verdict each; and
 * the rings of the class (`rings`), which are what a corner step would take
 * off. `summary.circlesPerLayer` counts, per layer, the listed
 * configurations with the whole circle.
 */
export function inspectCorner(state: State, type: HexType, corner: number, opts: CornerOptions = {}): CornerInspection {
  const ks = prepare();
  const cls = ks.findIndex((k) => k.corners.some((c) => c.type === type && c.corner === corner));
  const views: CornerView[] = [];
  const layers = cornerLayers(state, cls);
  for (const g of ks[cls].configs) g.forEach((y, me) => {
    if (y.type !== type || y.corner !== corner) return;
    const arcs = g.map((x) => cornerArcs(state[x.type], x.corner));
    const circles: [number, number, number][] = [];
    arcs[0].forEach((a, i) => {
      const j = arcs[1].findIndex((b) => b.depth[0] === a.depth[1]);
      if (j < 0) return;
      const k = arcs[2].findIndex((c) => c.depth[0] === arcs[1][j].depth[1] && c.depth[1] === a.depth[0]);
      if (k >= 0) circles.push([i, j, k]);
    });
    views.push({ config: g, me, arcs, circles, layers: layers.map((l) => layerCase(state, g, l.depth)) });
  });
  const summary = { configs: views.length, layers: layers.length, removable: layers.filter((l) => l.verdict === 'removable').length, circlesPerLayer: layers.map((_, d) => views.filter((v) => v.layers[d].circle).length) };
  return { cls, views, layers, rings: rings(state, opts).filter((r) => r.cls === cls), summary };
}
