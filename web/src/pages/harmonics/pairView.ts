/**
 * The members of a chain shown supertile for supertile: each member over
 * the outlines of the supertiles it runs through, each two levels above the
 * member before, those holding a visit the neighbouring member's reading
 * does not share marked. A member is drawn at any level from a walk of its
 * visits (`levelWalk.ts`), every one up to `SAMPLE_ABOVE` raw visits.
 */
import { mul, transPt, type Affine, type HexType, type Pt } from '../../core';
import { outlineOf } from '../buildup/deep';
import type { BornCircuit, CircuitShapes } from '../shapes/circuitShapes';
import { arcsOf, circuitDescent, visitsIn, walkLevel, type Descent } from './levelWalk';
import { alignReadings, cancelBacktracksAt, expandVisits, pathOf, sameCyclic, topVisits, type Reading, type VisitColumns } from './readings';
import { READ_CAP } from './rows';

/** The circuit is drawn through at most this many of its crossings at the level, evenly spaced. */
export const CIRCUIT_POINTS = 20000;
/** At most this many supertiles are drawn per picture, the first the circuit enters. */
export const SUPERTILE_CAP = 600;
/** Outline points drawn per picture, about: what sets how far down the boundaries follow the tiles' edges. */
export const OUTLINE_POINTS = 300000;
/** Levels a boundary is followed down, at most. */
const FINEST = 5;
/** Places are compared between neighbours while each has at most this many raw visits at its level. */
export const PLACE_CAP = 1000000;

/** A supertile the neighbouring member runs through and this one does not, placed in this member's frame. */
export interface Ghost {
  readonly path: string;
  readonly type: string;
  readonly outline: Float64Array;
}

/** The boundaries of the supertiles in a view, followed further down than the picture's. */
export interface ViewOutlines {
  /** The level whose supertiles' edges they run straight along: 0, the tiles' own edges. */
  readonly straight: number;
  readonly list: readonly { readonly path: string; readonly type: string; readonly outline: Float64Array }[];
}

/** A member's supertiles against its neighbour's by place (slot path from the birth supertile), every one counted. */
export interface Places {
  /** Supertiles both run through, the same number of times. */
  readonly same: number;
  /** Supertiles both run through, a different number of times. */
  readonly differ: number;
  /** Supertiles only this member runs through. */
  readonly alone: number;
  /** Supertiles only the neighbour runs through; the first `SUPERTILE_CAP` are in `Side.ghosts`. */
  readonly absent: number;
}

export interface Supertile {
  /** Slot path from the birth supertile down. */
  readonly path: string;
  readonly type: string;
  /** Outline points, x, y pairs in the birth supertile's frame. */
  readonly outline: Float64Array;
  /** Whether it holds a visit the other reading does not share. */
  readonly unshared: boolean;
  /** Whether it holds a visit matched in the neighbouring member's reading, where the two are a strand and a circuit it is set against. */
  readonly matched?: boolean;
  /** The slot path it is linked by in the other members, when not its own: a strand's supertile linked to the one its visit is matched with. */
  readonly link?: string;
  /** Whether the neighbouring member runs through no supertile at this slot path (`Side.places`). */
  readonly alone?: boolean;
  /** Raw visits to it, and the neighbouring member's to the supertile at the same slot path (`Side.places`). */
  readonly passes?: readonly [number, number];
}

export interface Side {
  readonly level: number;
  /** Raw visits at this level. */
  readonly visits: number;
  /** Visits drawn: every one (1), or every `every`-th from the first (`levelWalk.ts`). */
  readonly every: number;
  /** Supertiles of the visits drawn. */
  readonly count: number;
  readonly supertiles: readonly Supertile[];
  /** The circuit at this level through the visits drawn (each arc a chord, through at most `CIRCUIT_POINTS` crossings), x, y pairs. */
  readonly circuit: Float64Array;
  /** An open strand: its line is not closed. */
  readonly open?: boolean;
  /** The level whose supertiles' edges the outlines run straight along: 0, the tiles' own edges. */
  readonly straight: number;
  /** Its supertiles against the neighbour's by place; absent when the two are born in different types or one has over `PLACE_CAP` visits. */
  readonly places?: Places;
  readonly ghosts?: readonly Ghost[];
}

export type Agreement = 'same' | 'differs' | 'long' | 'unread';

export interface ChainPicture {
  /** The level the lowest member is drawn at; member j at k plus its birth level less the lowest's. */
  readonly k: number;
  readonly sides: readonly Side[];
  /** Per member from the second: how its reading compares with the member below's: 'same', 'differs' (unshared visits marked on both), 'long' (too long to align), 'unread'. */
  readonly steps: readonly Agreement[];
}

/** Per token of each reading, whether the other shares it, in the readings' own order; null when they are too long to align. */
export function sharedTokens(a: readonly string[], b: readonly string[]): { state: 'same' | 'differs' | 'long'; a: boolean[] | null; b: boolean[] | null } {
  if (sameCyclic(a, b)) return { state: 'same', a: a.map(() => true), b: b.map(() => true) };
  const al = alignReadings(a, b);
  if (!al) return { state: 'long', a: null, b: null };
  const n = b.length;
  const inB = new Array<boolean>(n).fill(false);
  al.matchedB.forEach((m, q) => {
    const i = (al.rotation + q) % n;
    inB[al.back ? n - 1 - i : i] = m;
  });
  return { state: 'differs', a: [...al.matchedA], b: inB };
}

/** A born circuit's visits at a level, with each visited supertile's place in the birth supertile's frame, listed. */
export function visitsWithFrames(cs: CircuitShapes, c: BornCircuit, level: number): { v: VisitColumns; xform: Affine[] } {
  let v = topVisits(cs, c);
  let xform = v.slot.map((s) => cs.childOf(c.level, c.type, s).xform);
  while (v.level > level) {
    const below = expandVisits(cs, v);
    xform = below.up.map((u, i) => mul(xform[u], cs.childOf(v.level, v.type[u], below.slot[i]).xform));
    v = below;
  }
  return { v, xform };
}

/** Supertiles marked by slot path (as one number): holding a visit the neighbour lacks, matched with the neighbour's, linked to another slot path. */
export interface Marks {
  readonly unshared?: ReadonlySet<number>;
  readonly matched?: ReadonlySet<number>;
  readonly link?: ReadonlyMap<number, string>;
}

/**
 * A member drawn at a level from its descent (`levelWalk.ts`): its
 * supertiles and line from every visit, or from every `SAMPLE_EVERY`-th
 * over `SAMPLE_ABOVE`; marked by `marks`, or by what `marks` makes of
 * every visit's slot path, walked for it.
 */
export function drawSide(
  d: Descent,
  level: number,
  marks?: Marks | ((ids: Float64Array) => Marks),
  sample?: { above: number; every: number },
): Side {
  const cs = d.arcs.cs;
  const fine = fineFor(level, Math.min(SUPERTILE_CAP, visitsIn(d, level)));
  const w = walkLevel(d, level, {
    cap: SUPERTILE_CAP,
    points: CIRCUIT_POINTS,
    ids: typeof marks === 'function',
    outline: (type) => outlinePts(cs, level, type, fine),
    sampleAbove: sample?.above,
    every: sample?.every,
  });
  const m = typeof marks === 'function' ? (w.ids ? marks(w.ids) : {}) : marks ?? {};
  const depth = d.birth - level;
  const supertiles = w.met.map((x): Supertile => {
    const to = m.link?.get(x.id);
    return {
      path: pathOf(x.id, depth),
      type: x.type,
      outline: x.outline,
      unshared: m.unshared?.has(x.id) ?? false,
      ...(m.matched?.has(x.id) ? { matched: true } : {}),
      ...(to !== undefined ? { link: to } : {}),
    };
  });
  return { level, visits: w.visits, every: w.every, count: w.count, supertiles, circuit: w.line, straight: level - fine, ...(d.end ? { open: true } : {}) };
}

/** One side of the picture: the circuit's supertiles at `level`, those holding an unshared token (by `shared`, per token of its reading) marked. */
export function sideAt(cs: CircuitShapes, c: BornCircuit, level: number, shared: readonly boolean[] | null, kept?: Int32Array, descent = circuitDescent(arcsOf(cs), c)): Side {
  return drawSide(descent, level, shared ? (ids) => ({ unshared: unsharedIds(ids, kept ?? cancelBacktracksAt(ids, new Float64Array(ids.length)).keep, shared) }) : undefined);
}

/** The supertiles holding a kept visit (`keep`, indices into the visits' slot paths `ids`) that `shared` (per kept visit) says the other reading lacks. */
export function unsharedIds(ids: ArrayLike<number>, keep: Int32Array | null, shared: readonly boolean[] | null): Set<number> {
  const out = new Set<number>();
  if (keep && shared) keep.forEach((i, q) => { if (!shared[q]) out.add(ids[i]); });
  return out;
}

/**
 * The supertiles of visits `v`, each placed by its visit's frame, the first
 * `SUPERTILE_CAP` met; `depth` levels below the supertile the ids count
 * from. Ids in `unshared` and `matched` mark theirs; `link` names the slot
 * path a supertile is linked by in the other members.
 */
export function supertilesOf(
  cs: CircuitShapes,
  v: VisitColumns,
  xform: readonly Affine[],
  depth: number,
  unshared: ReadonlySet<number>,
  matched?: ReadonlySet<number>,
  link?: ReadonlyMap<number, string>,
): { count: number; supertiles: Supertile[] } {
  const first = new Map<number, number>();
  v.id.forEach((id, i) => { if (!first.has(id)) first.set(id, i); });
  const supertiles: Supertile[] = [];
  for (const [id, i] of first) {
    if (supertiles.length === SUPERTILE_CAP) break;
    const pts = outlinePts(cs, v.level, v.type[i], fineFor(v.level, Math.min(SUPERTILE_CAP, v.id.length)));
    const outline = new Float64Array(2 * pts.length);
    pts.forEach((p, j) => {
      const q = transPt(xform[i], p);
      outline[2 * j] = q.x;
      outline[2 * j + 1] = q.y;
    });
    const s: Supertile = { path: pathOf(id, depth), type: v.type[i], outline, unshared: unshared.has(id) };
    const to = link?.get(id);
    supertiles.push(matched?.has(id) || to !== undefined ? { ...s, ...(matched?.has(id) ? { matched: true } : {}), ...(to !== undefined ? { link: to } : {}) } : s);
  }
  return { count: first.size, supertiles };
}

/** How many levels down the boundaries of `count` level-n supertiles are followed: as far as `OUTLINE_POINTS` allows (an edge has about 4.3 times the points a level further down), at most `FINEST`, at least two. */
export function fineFor(n: number, count: number, finest = FINEST): number {
  let f = Math.min(n, 2);
  while (f < Math.min(n, finest) && 6 * 4.3 ** (f + 1) * Math.max(1, count) <= OUTLINE_POINTS) f++;
  return f;
}

const outlines = new WeakMap<CircuitShapes, Map<string, Pt[]>>();

/**
 * A level-n supertile's boundary in its frame: the edges of its descendants
 * `fine` levels down that lie on it (`buildup/deep.ts`). With `fine` = n
 * those are the tiles' own edges; short of that, each level n − `fine`
 * supertile's edge is one straight line between its corners.
 */
export function outlinePts(cs: CircuitShapes, n: number, type: string, fine = 3): Pt[] {
  const f = Math.min(n, fine);
  const key = `${n} ${type} ${f}`;
  const cache = outlines.get(cs) ?? outlines.set(cs, new Map()).get(cs)!;
  let hit = cache.get(key);
  if (!hit) {
    const xy = outlineOf(cs, n, type as HexType, f);
    hit = Array.from({ length: xy.length / 2 - 1 }, (_, j) => ({ x: xy[2 * j], y: xy[2 * j + 1] }));
    cache.set(key, hit);
  }
  return hit;
}

/** Every supertile a member runs through at a level, by slot path as one number, with its raw visits there; null over `PLACE_CAP` visits. */
function placesOf(d: Descent, level: number): Map<number, number> | null {
  if (visitsIn(d, level) > PLACE_CAP) return null;
  const w = walkLevel(d, level, { cap: 0, points: 0, ids: true });
  if (!w.ids) return null;
  const out = new Map<number, number>();
  for (const id of w.ids) out.set(id, (out.get(id) ?? 0) + 1);
  return out;
}

/**
 * The supertiles of a member at a level that meet a view, their boundaries
 * followed down as far as `OUTLINE_POINTS` allows for that many (to the
 * tiles' edges when few are in view); null when over `SUPERTILE_CAP` are in
 * view or the level has over `PLACE_CAP` visits.
 */
export function outlinesIn(d: Descent, level: number, view: { min: Pt; max: Pt }): ViewOutlines | null {
  if (visitsIn(d, level) > PLACE_CAP) return null;
  const cs = d.arcs.cs;
  const v = [view.min.x, view.min.y, view.max.x, view.max.y];
  const corners = (type: string) => outlinePts(cs, level, type, 0);
  const n = walkLevel(d, level, { cap: 0, points: 0, ids: true, view: v, corners }).count;
  if (!n || n > SUPERTILE_CAP) return null;
  const fine = fineFor(level, n, level);
  const w = walkLevel(d, level, { cap: SUPERTILE_CAP, points: 0, view: v, corners, outline: (type) => outlinePts(cs, level, type, fine) });
  return { straight: level - fine, list: w.met.map((x) => ({ path: pathOf(x.id, d.birth - level), type: x.type, outline: x.outline })) };
}

/** The supertile at slot path `id` (`depth` slots) under a born circuit's birth supertile: its type and its outline in the birth frame. */
export function ghostAt(d: Descent, c: BornCircuit, id: number, depth: number, fine: number): Ghost | null {
  const { arcs } = d;
  const cs = arcs.cs;
  const slots: number[] = [];
  for (let q = 0, x = id; q < depth; q++, x = Math.floor(x / 8)) slots.unshift(x % 8);
  let type: string = c.type;
  let a = 1, b = 0, e = 0, f = 0, g = 1, h = 0;
  for (let q = 0; q < depth; q++) {
    const n = c.level - q;
    const child = cs.childTypes(n, type).find((ch) => ch.pos === slots[q]);
    if (!child) return null;
    const k = arcs.kids(n, arcs.typeOf(type));
    const x = 6 * slots[q];
    [a, b, e, f, g, h] = [a * k[x] + b * k[x + 3], a * k[x + 1] + b * k[x + 4], a * k[x + 2] + b * k[x + 5] + e, f * k[x] + g * k[x + 3], f * k[x + 1] + g * k[x + 4], f * k[x + 2] + g * k[x + 5] + h];
    type = child.type;
  }
  const pts = outlinePts(cs, c.level - depth, type, fine);
  const outline = new Float64Array(2 * pts.length);
  pts.forEach((p, j) => {
    outline[2 * j] = a * p.x + b * p.y + e;
    outline[2 * j + 1] = f * p.x + g * p.y + h;
  });
  return { path: slots.join('.'), type, outline };
}

/** A side with its supertiles set against the neighbour's by place: `mine` and `other` the supertiles each runs through. */
function withPlaces(side: Side, d: Descent, c: BornCircuit, mine: ReadonlyMap<number, number>, other: ReadonlyMap<number, number>): Side {
  const depth = c.level - side.level;
  const idOf = (path: string) => path.split('.').reduce((x, sl) => x * 8 + Number(sl), 0);
  let alone = 0, differ = 0;
  for (const [id, n] of mine) {
    const m = other.get(id);
    if (m === undefined) alone++;
    else if (m !== n) differ++;
  }
  const ghosts: Ghost[] = [];
  let absent = 0;
  for (const id of other.keys()) {
    if (mine.has(id)) continue;
    absent++;
    if (ghosts.length < SUPERTILE_CAP) {
      const g = ghostAt(d, c, id, depth, side.level - side.straight);
      if (g) ghosts.push(g);
    }
  }
  return {
    ...side,
    supertiles: side.supertiles.map((s) => {
      const id = idOf(s.path);
      const m = other.get(id) ?? 0;
      return { ...s, passes: [mine.get(id) ?? 0, m] as const, ...(m ? {} : { alone: true }) };
    }),
    places: { same: mine.size - alone - differ, differ, alone, absent },
    ghosts,
  };
}

/** Points as x, y pairs, at most `CIRCUIT_POINTS` of them, evenly spaced. */
export function lineOf(all: readonly Pt[]): Float64Array {
  const pts = all.length <= CIRCUIT_POINTS ? all : Array.from({ length: CIRCUIT_POINTS }, (_, j) => all[Math.floor((j * all.length) / CIRCUIT_POINTS)]);
  const out = new Float64Array(2 * pts.length);
  pts.forEach((p, j) => { out[2 * j] = p.x; out[2 * j + 1] = p.y; });
  return out;
}

/**
 * The members of a chain over their supertiles, the lowest at level k and
 * each member two levels above the one before; a member's supertiles holding
 * a visit the member below does not share are marked (the lowest member's,
 * against the member above).
 */
export function chainPicture(
  cs: CircuitShapes,
  members: readonly { circuit: BornCircuit; readings: readonly Reading[]; keep?: (level: number) => Int32Array; descent?: Descent }[],
  k: number,
): ChainPicture {
  const base = Math.min(...members.map((m) => m.circuit.level));
  const reading = (j: number) => members[j].readings.find((r) => r.level === k + members[j].circuit.level - base);
  const steps: Agreement[] = [];
  const shared: (boolean[] | null)[] = members.map(() => null);
  for (let j = 1; j < members.length; j++) {
    const lo = reading(j - 1), hi = reading(j);
    if (!lo || !hi) { steps.push('unread'); continue; }
    const m = sharedTokens(lo.tokens, hi.tokens);
    steps.push(m.state);
    shared[j] = m.b;
    if (j === 1) shared[0] = m.a;
  }
  const sides = members.map((m, j) => {
    const level = k + m.circuit.level - base;
    const r = reading(j);
    return sideAt(cs, m.circuit, level, shared[j], m.keep && r && r.raw <= READ_CAP ? m.keep(level) : undefined, m.descent);
  });
  // by place: each member against the one before (the lowest against the one above), where both are born in the same type
  const descents = members.map((m) => m.descent ?? circuitDescent(arcsOf(cs), m.circuit));
  const places = members.map((m, j) => (members.length > 1 ? placesOf(descents[j], k + m.circuit.level - base) : null));
  const placed = sides.map((side, j) => {
    const nb = j ? j - 1 : 1;
    const mine = places[j], other = places[nb];
    if (!mine || !other || members[j].circuit.type !== members[nb].circuit.type) return side;
    try {
      return withPlaces(side, descents[j], members[j].circuit, mine, other);
    } catch {
      return side;
    }
  });
  return { k, sides: placed, steps };
}
