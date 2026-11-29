/**
 * The circuits of a combination with their readings at every level, and the
 * lineages among them, from the renormalisation (`shapes/circuitShapes.ts`).
 * The engine keeps the renormalisation and extends it one level at a time,
 * reading only the circuits born since; it runs in a worker
 * (`harmonics.worker.ts`) with a main-thread fallback.
 */
import type { TileFamilyId } from '../../core';
import type { Box } from '../../lib/viewport';
import { CircuitShapes, distinctCircuits, familyOf, type BornCircuit } from '../shapes/circuitShapes';
import { Geometry, walkedLine } from '../buildup/viewer';
import { chainRows, CircuitRows, READ_CAP, type ChainRows, type Fold } from './rows';
import { chainPicture, fineFor, ghostAt, outlinesIn, SUPERTILE_CAP, type Ghost, type ChainPicture, type ViewOutlines } from './pairView';
import { arcsOf, circuitDescent, levelLine, visitsIn, type Descent } from './levelWalk';
import { chainsOf, closestInFamily, harmonicLinks, nearLinks, type Chain, type Link, type Near } from './chains';
import { alignReadings, extraRuns, readDown, sameCyclic, type Alignment, type Reading } from './readings';
import { scoreAll, scorePair, type Scored } from './similarity';
import { wordKey } from '../foundations/foundations';
import type { KnownWord } from './bruteForce';
import { bornOfFound, firstTileOf, foundKey, foundDetail, foundThumb, Placed, readRows, SparseRows, thumbLevel, thumbLine, type Found } from './found';
import { SparseRoutes } from './sparseRoutes';
import { BreakdownStore, type BreakdownSets } from './breakdownStore';
import type { Side } from './pairView';

export interface HarmonicsJob {
  readonly family: TileFamilyId;
  readonly subset: readonly number[];
  readonly combo: string;
  readonly level: number;
}

export interface CircuitInfo {
  readonly level: number;
  readonly type: string;
  readonly length: number;
  /** Child slots of its birth supertile it runs through, sorted. */
  readonly family: string;
  /** Its readings, one per level from `readFrom` up to the level below its birth; lower levels are too long to read. */
  readonly readings: readonly Reading[];
  readonly readFrom: number;
  /** Its outline drawn at each level from `drawnFrom` up to the level below its birth: x, y pairs in its supertile's frame, each level-k arc a chord. */
  readonly outlines: readonly Float64Array[];
  readonly drawnFrom: number;
  /** The tile it enters first: slots from its supertile down (type, slot), and its chord across that tile. */
  readonly first: { readonly path: readonly (readonly [string, number])[]; readonly chord: readonly number[] };
}

export interface HarmonicsResult {
  readonly level: number;
  readonly circuits: readonly CircuitInfo[];
  /** Every harmonic pair (`chains.ts`), the chains they make, and near links into the chains' lowest members. */
  readonly links: readonly Link[];
  readonly chains: readonly Chain[];
  readonly near: readonly Near[];
  /** For a circuit in a chain of its own: the circuit of its family two levels away agreeing at most top levels, by circuit index. */
  readonly closest: Readonly<Record<number, { other: number; top: number }>>;
  /** For pairs that differ at the tiles: the harmonic's extra runs of visits at level 2, keyed `a-b`. */
  readonly extras: Readonly<Record<string, { unmatched: number; runs: string[][] }>>;
  /** Seconds the last level took. */
  readonly seconds: number;
}

/** Outlines are drawn at the levels where the circuit has at most this many points. */
const MAX_POINTS = 3000;
/** Levels are read downwards until one has more raw visits than this; that one is the last read. */
const LAST_VISITS = 250000;
/** Routes a circuit found above the build may work out to be read. */
const FOUND_ROUTES = 4e6;

/** A circuit found above the build, taken into the engine (`found.ts`). */
interface FoundMember {
  readonly born: BornCircuit;
  readonly rows: SparseRows;
  readonly placed: Placed;
  readonly descent: Descent;
  readonly info: CircuitInfo;
}

/** Supertiles lit for a hover in the rows, at most. */
export const TILES_LIT = 200;

export class HarmonicsEngine {
  /** The renormalisation, built up level by level. */
  readonly cs: CircuitShapes;
  private readonly cache = new Map<string, CircuitInfo>();
  /** The circuits of the level last read, in the order of the result. */
  private circuits: { level: number; list: CircuitInfo[]; born: BornCircuit[] } | null = null;
  private last: HarmonicsResult | null = null;
  private seconds = 0;

  constructor(readonly job: HarmonicsJob) {
    const t0 = Date.now();
    this.cs = new CircuitShapes(job.family, job.subset, [...job.combo].map((ch) => parseInt(ch, 36)), job.level, 1, true);
    this.seconds = (Date.now() - t0) / 1000;
  }

  get level(): number {
    return this.cs.maxLevel;
  }

  /** One more level of the renormalisation. */
  next(): void {
    const t0 = Date.now();
    this.cs.extend(this.cs.maxLevel + 1);
    this.routes = null;
    this.foundBy.clear();
    this.extra = [];
    this.seconds = (Date.now() - t0) / 1000;
  }

  private info(c: BornCircuit): CircuitInfo {
    const key = `${c.level}/${c.type}/${c.length}/${c.steps[0]}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const { readings, readFrom } = readDown(this.cs, c, LAST_VISITS);
    const outlines: Float64Array[] = [];
    let drawnFrom = c.level - 1;
    for (let k = c.level - 1; k >= 0; k--) {
      const raw = readings.find((r) => r.level === k)?.raw;
      if (raw === undefined || raw > MAX_POINTS) break;
      const pts = this.cs.shape(c, k);
      const o = new Float64Array(2 * pts.length);
      pts.forEach((p, i) => { o[2 * i] = p.x; o[2 * i + 1] = p.y; });
      outlines.unshift(o);
      drawnFrom = k;
    }
    const { path, chord } = this.cs.firstTile(c);
    const info: CircuitInfo = {
      level: c.level,
      type: c.type,
      length: c.length,
      family: familyOf(c),
      readings,
      readFrom,
      outlines,
      drawnFrom,
      first: { path: path.map((p) => [p.type, p.pos] as [string, number]), chord: chord.flatMap((p) => [p.x, p.y]) },
    };
    this.cache.set(key, info);
    return info;
  }

  /** The distinct circuits up to the level built, shortest first, worked out once per level. */
  private list(): CircuitInfo[] {
    if (this.circuits?.level !== this.cs.maxLevel) {
      const pairs = distinctCircuits(this.cs, 1)
        .map((d) => ({ info: this.info(d.circuit), born: d.circuit }))
        .sort((a, b) => a.info.length - b.info.length || a.info.level - b.info.level);
      this.circuits = { level: this.cs.maxLevel, list: pairs.map((p) => p.info), born: pairs.map((p) => p.born) };
    }
    return this.circuits.list;
  }

  /** The routes above the level built, for circuits found there. */
  private routes: SparseRoutes | null = null;
  private readonly foundBy = new Map<string, FoundMember>();
  /** The circuits found, in the order last given: circuit `list().length + j` is the j-th. */
  private extra: FoundMember[] = [];

  /**
   * Circuits found above the build (`found.ts`), taken in after the last
   * result's circuits (the j-th is circuit `circuits.length + j` in every
   * other request): each read from the level below its birth down, as a
   * built circuit is, and drawn small as a built one is, `budget` points at
   * most.
   */
  found(list: readonly Found[], budget: number): { info: CircuitInfo; stop: number; pts: Float64Array }[] {
    if (!this.routes) {
      this.routes = new SparseRoutes(this.cs, this.cs.maxLevel);
      this.routes.limit = FOUND_ROUTES;
    }
    const R = this.routes;
    this.extra = list.map((f) => {
      const key = foundKey(f);
      const hit = this.foundBy.get(key);
      if (hit) return hit;
      const born = bornOfFound(R, f);
      const rows = new SparseRows(this.cs, R, born);
      const { readings, readFrom } = readRows(rows, LAST_VISITS);
      const first = firstTileOf(this.cs, R, born);
      const info: CircuitInfo = { level: f.level, type: f.type, length: f.length, family: f.family, readings, readFrom, outlines: [], drawnFrom: f.level, first };
      const m = { born, rows, placed: new Placed(this.cs, rows), descent: circuitDescent(arcsOf(this.cs, R), born), info };
      this.foundBy.set(key, m);
      return m;
    });
    return this.extra.map((m) => ({ info: m.info, ...foundThumb(m.placed, m.info.readings, budget) }));
  }

  /** A circuit found, by its index after the last result's circuits; null for a built one. */
  private extraOf(ci: number): FoundMember | null {
    const n = this.list().length;
    if (ci < n) return null;
    const m = this.extra[ci - n];
    if (!m) throw new Error(`no circuit ${ci}`);
    return m;
  }

  /** A circuit of the last result, or one found after them. */
  private infoOf(ci: number): CircuitInfo {
    return this.extraOf(ci)?.info ?? this.list()[ci];
  }

  /** Circuits of the last result (a chain's members, by level) over their supertiles, the lowest at level k. */
  picture(members: readonly number[], k: number, fold: Fold = 'fixpoint'): ChainPicture {
    const descent = (i: number) => this.descentOf(i);
    if (fold === 'fixpoint') return chainPicture(this.cs, members.map((i) => ({ circuit: this.bornOf(i), readings: this.infoOf(i).readings, descent: descent(i) })), k);
    // the readings under another fold, at the level drawn, from the rows
    const base = Math.min(...members.map((i) => this.bornOf(i).level));
    return chainPicture(
      this.cs,
      members.map((i) => {
        const level = k + this.bornOf(i).level - base;
        const raw = this.infoOf(i).readings.find((r) => r.level === level)?.raw ?? Infinity;
        const rows = this.circuitRows(i);
        const readings = raw <= READ_CAP ? [{ level, raw, tokens: rows.fold(level, fold).tokens, tiles: [] }] : [];
        return { circuit: this.bornOf(i), readings, keep: (l: number) => rows.fold(l, fold).keep, descent: descent(i) };
      }),
      k,
    );
  }

  private readonly descents = new Map<BornCircuit, Descent>();

  /** Where circuit `ci`'s visits come from: the tables, or for a circuit found the routes above them. */
  private descentOf(ci: number): Descent {
    const m = this.extraOf(ci);
    if (m) return m.descent;
    const c = this.bornOf(ci);
    let d = this.descents.get(c);
    if (!d) this.descents.set(c, (d = circuitDescent(arcsOf(this.cs), c)));
    return d;
  }

  private geometry: Geometry | null = null;
  private readonly rowsOf = new Map<BornCircuit, CircuitRows>();

  private wordsAt: { level: number; list: KnownWord[] } | null = null;

  /** Every circuit of the last result by its word key (`foundations.ts`'s `wordKey`), with its tiles and birth level. */
  words(): KnownWord[] {
    const list = this.list();
    if (this.wordsAt?.level !== this.cs.maxLevel) {
      this.wordsAt = { level: this.cs.maxLevel, list: list.map((c, i) => ({ key: wordKey(this.cs, this.bornOf(i)), length: c.length, level: c.level })) };
    }
    return this.wordsAt.list;
  }

  /** The born circuit behind circuit `ci` of the last result (or found after them). */
  bornOf(ci: number): BornCircuit {
    this.list();
    return this.extraOf(ci)?.born ?? this.circuits!.born[ci];
  }

  private circuitRows(ci: number): CircuitRows {
    const m = this.extraOf(ci);
    if (m) return m.rows;
    const c = this.bornOf(ci);
    let r = this.rowsOf.get(c);
    if (!r) this.rowsOf.set(c, (r = new CircuitRows(this.cs, c)));
    return r;
  }

  /** Circuits of the last result (a chain's members, by level) read row by row down to level k for the lowest (`rows.ts`). */
  rows(members: readonly number[], k: number, fold: Fold = 'fixpoint'): ChainRows {
    return chainRows(members.map((i) => this.circuitRows(i)), k, SUPERTILE_CAP, fold);
  }

  /** Raw visits of circuit `ci` at a level below its birth: read, or carried on from the two lowest levels read by their ratio. */
  private visitsAt(ci: number, level: number): number {
    const rs = this.infoOf(ci).readings;
    const at = (k: number) => rs.find((r) => r.level === k)?.raw;
    const got = at(level);
    if (got !== undefined) return got;
    const lo = Math.min(...rs.map((r) => r.level));
    const a = at(lo)!, b = at(lo + 1) ?? a;
    return a * Math.pow(Math.max(1, a / b), lo - level);
  }

  /**
   * Circuit `ci` drawn down to a level for a view (y up, its birth frame):
   * the lowest level, down to the tiles, whose crossings in view stay within
   * about `budget`, children out of view passed over (`buildup/viewer.ts`). At
   * `level` itself it is thinned to `budget` points when over, and `capped`.
   */
  detail(ci: number, level: number, view: Box | null, budget: number): { stop: number; pts: Float64Array; capped: boolean; outlines?: ViewOutlines } {
    const line = this.detailLine(ci, level, view, budget);
    const outlines = view ? outlinesIn(this.descentOf(ci), level, view) : null;
    return outlines ? { ...line, outlines } : line;
  }

  /**
   * The supertiles circuit `ci` runs through in visits [from, to) of its
   * row at a level (`rows.ts`), each once, the first `TILES_LIT` of them,
   * with their boundaries: what a visit hovered in the rows is, whatever
   * level is drawn. None for a member whose visits are not placed under a
   * birth supertile.
   */
  tiles(ci: number, level: number, ranges: readonly (readonly [number, number])[]): Ghost[] {
    const rows = this.circuitRows(ci);
    if (!rows.placed()) return [];
    const c = this.bornOf(ci);
    const ids = rows.visits(level).id;
    const seen = new Set<number>();
    for (const [a, b] of ranges) for (let i = a; i < b && seen.size < TILES_LIT; i++) seen.add(ids[i]);
    const fine = fineFor(level, seen.size, level);
    const d = this.descentOf(ci);
    return [...seen].flatMap((id) => ghostAt(d, c, id, c.level - level, fine) ?? []);
  }

  private detailLine(ci: number, level: number, view: Box | null, budget: number): { stop: number; pts: Float64Array; capped: boolean } {
    const m = this.extraOf(ci);
    if (m) return foundDetail(m.placed, m.descent, level, view, budget);
    const c = this.bornOf(ci);
    const d = this.descentOf(ci);
    const g = (this.geometry ??= new Geometry(this.cs));
    let share = 1;
    if (view) {
      const o = this.cs.outline(c.level, c.type);
      const x0 = Math.min(...o.map((p) => p.x)), x1 = Math.max(...o.map((p) => p.x)), y0 = Math.min(...o.map((p) => p.y)), y1 = Math.max(...o.map((p) => p.y));
      const w = Math.max(0, Math.min(x1, view.max.x) - Math.max(x0, view.min.x)), h = Math.max(0, Math.min(y1, view.max.y) - Math.max(y0, view.min.y));
      share = Math.min(1, (4 * w * h) / ((x1 - x0) * (y1 - y0) || 1));
    }
    for (let s = 0; s <= level; s++) {
      if (s < level && visitsIn(d, s) * share > budget) continue;
      if (s === level && !view) return { stop: s, ...levelLine(d, s, budget) };
      const got = walkedLine(
        (out) => {
          for (const st of c.steps) {
            const ch = this.cs.childOf(c.level, c.type, st);
            g.walk(c.level - 1, ch.type, ch.k, ch.xform, s, view, out);
          }
        },
        null,
        budget,
        s === level,
      );
      if (got) return { stop: s, ...got };
    }
    throw new Error('no level to draw at');
  }

  /**
   * Thumbnails of circuits: each drawn at the lowest level with at most
   * `THUMB_VISITS` visits (`found.ts`'s `thumbLevel`), its line simplified
   * to the pixel and thinned to `budget` points while still over
   * (`thumbLine`); closed, in the birth frame.
   */
  thumbs(cis: readonly number[], budget: number): { stop: number; pts: Float64Array }[] {
    return cis.map((ci) => {
      const c = this.bornOf(ci);
      const s = thumbLevel(c.level, (k) => this.visitsAt(ci, k));
      const all = this.cs.shape(c, s);
      const pts = new Float64Array(2 * all.length + 2);
      all.forEach((p, j) => { pts[2 * j] = p.x; pts[2 * j + 1] = p.y; });
      pts[2 * all.length] = all[0].x;
      pts[2 * all.length + 1] = all[0].y;
      return { stop: s, pts: thumbLine(pts, budget) };
    });
  }

  private readonly scoredBy = new Map<string, Scored[]>();

  /**
   * Every pair of the last result two levels apart in one family, scored by
   * how alike they read under a fold (`similarity.ts`). Under `fixpoint` the
   * readings are the circuits' own; under another fold a level is read from
   * the rows while it has at most `READ_CAP` raw visits.
   */
  similarities(fold: Fold = 'fixpoint'): Scored[] {
    const circuits = this.list();
    const key = `${this.cs.maxLevel} ${fold}`;
    const hit = this.scoredBy.get(key);
    if (hit) return hit;
    const tokens = (i: number, level: number): readonly string[] | null => {
      const r = circuits[i].readings.find((x) => x.level === level);
      if (!r) return null;
      if (fold === 'fixpoint') return r.tokens;
      return r.raw <= READ_CAP ? this.circuitRows(i).fold(level, fold).tokens : null;
    };
    const out = scoreAll(circuits, tokens);
    this.scoredBy.set(key, out);
    return out;
  }

  private store: BreakdownStore | null = null;

  /** Circuits of the last result (one, or two compared) read in every placement (`breakdownStore.ts`). */
  breakdowns(cis: readonly number[]): BreakdownSets {
    this.store ??= new BreakdownStore(this.job.family, this.job.subset, this.job.combo);
    return this.store.sets(cis.map((ci) => this.bornOf(ci)), this.cs.maxLevel);
  }

  /** Breakdown `index` at level k of circuit `ci` of the last result, drawn over its supertiles. */
  breakdownPicture(ci: number, k: number, index: number): Side {
    this.store ??= new BreakdownStore(this.job.family, this.job.subset, this.job.combo);
    return this.store.picture(this.bornOf(ci), this.cs.maxLevel, k, index);
  }

  /** Circuits `ai` and `bi` of the last result lined up, B's level k + offset against A's level k. */
  compare(ai: number, bi: number): Comparison {
    return { a: ai, b: bi, ...lineUp(this.infoOf(ai), this.infoOf(bi)) };
  }

  /** How alike circuit `ai` and circuit `bi`, two levels above it, read under a fold (`similarity.ts`), as `similarities` scores the built pairs. */
  score(ai: number, bi: number, fold: Fold = 'fixpoint'): Scored {
    const tokens = (i: number, level: number): readonly string[] | null => {
      const r = this.infoOf(i).readings.find((x) => x.level === level);
      if (!r) return null;
      if (fold === 'fixpoint') return r.tokens;
      return r.raw <= READ_CAP ? this.circuitRows(i).fold(level, fold).tokens : null;
    };
    return { a: ai, b: bi, ...scorePair(this.infoOf(ai), (w, l) => tokens(w === 'a' ? ai : bi, l)) };
  }

  /** The circuits, their chains and extra runs up to the level built; the seconds count the level's build and its reading. */
  result(): HarmonicsResult {
    if (this.last?.level === this.cs.maxLevel) return this.last;
    const t0 = Date.now();
    const circuits = this.list();
    const links = harmonicLinks(circuits);
    const chains = chainsOf(circuits, links);
    const near = nearLinks(circuits, chains);
    const closest: Record<number, { other: number; top: number }> = {};
    for (const ch of chains) {
      if (ch.members.length > 1) continue;
      const c = closestInFamily(circuits, ch.members[0]);
      if (c) closest[ch.members[0]] = c;
    }
    const extras: Record<string, { unmatched: number; runs: string[][] }> = {};
    for (const l of links) {
      if (l.from === 0) continue;
      const a = circuits[l.a].readings.find((r) => r.level === 0);
      const b = circuits[l.b].readings.find((r) => r.level === 2);
      const e = a && b ? extraRuns(a.tokens, b.tokens) : null;
      if (e) extras[`${l.a}-${l.b}`] = e;
    }
    this.last = { level: this.cs.maxLevel, circuits, links, chains, near, closest, extras, seconds: this.seconds + (Date.now() - t0) / 1000 };
    return this.last;
  }
}

export { sameCyclic };

/** B's readings lined up with A's: B's level k + offset against A's level k, offset being the difference of their birth levels. */
export function lineUp(a: CircuitInfo, b: CircuitInfo): { offset: number; rows: Comparison['rows'] } {
  const offset = b.level - a.level;
  const rows: Comparison['rows'][number][] = [];
  for (let k = 0; k < a.level; k++) {
    const ra = a.readings.find((r) => r.level === k);
    const rb = b.readings.find((r) => r.level === k + offset);
    if (!ra || !rb) { rows.push({ level: k, state: 'unread' }); continue; }
    if (sameCyclic(ra.tokens, rb.tokens)) { rows.push({ level: k, state: 'same' }); continue; }
    const alignment = alignReadings(ra.tokens, rb.tokens);
    rows.push(alignment ? { level: k, state: 'differs', alignment } : { level: k, state: 'long' });
  }
  return { offset, rows };
}

/** Two circuits lined up level by level: B at level k + offset against A at level k. */
export interface Comparison {
  readonly a: number;
  readonly b: number;
  readonly offset: number;
  readonly rows: readonly {
    readonly level: number;
    /** 'same', 'differs' (with the alignment), 'unread' (a level one of them was not read at), or 'long' (too long to align). */
    readonly state: 'same' | 'differs' | 'unread' | 'long';
    readonly alignment?: Alignment;
  }[];
}

export type WorkerMessage =
  | { type: 'start'; job: HarmonicsJob }
  | { type: 'next' }
  | { type: 'compare'; a: number; b: number }
  | { type: 'picture'; members: readonly number[]; k: number; fold: Fold }
  | { type: 'rows'; members: readonly number[]; k: number; fold: Fold }
  | { type: 'detail'; c: number; level: number; view: Box | null; budget: number }
  | { type: 'tiles'; c: number; level: number; ranges: readonly (readonly [number, number])[] }
  | { type: 'thumbs'; cs: readonly number[]; budget: number }
  | { type: 'similarities'; fold: Fold }
  | { type: 'breakdowns'; cs: readonly number[] }
  | { type: 'breakdownPicture'; c: number; k: number; index: number }
  | { type: 'born'; c: number }
  | { type: 'words' }
  | { type: 'found'; list: readonly Found[]; budget: number }
  | { type: 'score'; a: number; b: number; fold: Fold };

export interface HarmonicsClient {
  /** Starts a combination afresh. */
  start(job: HarmonicsJob): Promise<HarmonicsResult>;
  /** One level more of the combination started. */
  next(): Promise<HarmonicsResult>;
  /** Two circuits of the last result lined up. */
  compare(a: number, b: number): Promise<Comparison>;
  /** Two circuits of the last result over their supertiles, A at level k. */
  picture(members: readonly number[], k: number, fold?: Fold): Promise<ChainPicture>;
  /** A supertile of a circuit of the last result, picked by its visit, with the visit circuit `other` pairs it with. */
  /** Circuits of the last result read row by row (`rows.ts`). */
  rows(members: readonly number[], k: number, fold?: Fold): Promise<ChainRows>;
  /** A circuit of the last result drawn for a view, as fine as its budget allows. */
  detail(c: number, level: number, view: Box | null, budget: number): Promise<{ stop: number; pts: Float64Array; capped: boolean; outlines?: ViewOutlines }>;
  /** The supertiles a circuit runs through in some visits of its row at a level, with their boundaries. */
  tiles(c: number, level: number, ranges: readonly (readonly [number, number])[]): Promise<Ghost[]>;
  /** Thumbnails of circuits of the last result. */
  thumbs(cs: readonly number[], budget: number): Promise<{ stop: number; pts: Float64Array }[]>;
  /** Every pair of the last result two levels apart in one family, scored under a fold (`similarity.ts`). */
  similarities(fold: Fold): Promise<Scored[]>;
  /** Circuits of the last result read in every placement, and two compared. */
  breakdowns(cs: readonly number[]): Promise<BreakdownSets>;
  /** One breakdown of a circuit of the last result over its supertiles. */
  breakdownPicture(c: number, k: number, index: number): Promise<Side>;
  /** The born circuit behind a circuit of the last result: its supertile and the child crossings it enters. */
  born(c: number): Promise<BornCircuit>;
  /** Every circuit of the last result by its word, for the brute force to know a closed walk with that word as the circuit closing again. */
  words(): Promise<KnownWord[]>;
  /** Circuits found above the build, taken in after the last result's circuits: read, with their thumbnails. */
  found(list: readonly Found[], budget: number): Promise<{ info: CircuitInfo; stop: number; pts: Float64Array }[]>;
  /** How alike a circuit and one two levels above it read under a fold. */
  score(a: number, b: number, fold: Fold): Promise<Scored>;
  dispose(): void;
}

export function createHarmonicsClient(opts: { forceSync?: boolean } = {}): HarmonicsClient {
  let worker: Worker | null = null;
  if (!opts.forceSync && typeof Worker !== 'undefined') {
    try {
      worker = new Worker(new URL('./harmonics.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      worker = null;
    }
  }
  let engine: HarmonicsEngine | null = null;
  let id = 1;
  const waiting = new Map<number, { resolve: (r: unknown) => void; reject: (e: Error) => void }>();
  if (worker)
    worker.onmessage = (e: MessageEvent<{ id: number; result?: unknown; error?: string }>) => {
      const h = waiting.get(e.data.id);
      if (!h) return;
      waiting.delete(e.data.id);
      if (e.data.result !== undefined) h.resolve(e.data.result);
      else h.reject(new Error(e.data.error ?? 'failed'));
    };
  const sync = <T,>(f: () => T): Promise<T> =>
    new Promise((resolve, reject) =>
      setTimeout(() => {
        try {
          resolve(f());
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      }, 0),
    );
  const ask = <T,>(message: WorkerMessage): Promise<T> => {
    const n = id++;
    return new Promise((resolve, reject) => {
      waiting.set(n, { resolve: resolve as (r: unknown) => void, reject });
      worker!.postMessage({ id: n, ...message });
    });
  };
  const need = (): HarmonicsEngine => { if (!engine) throw new Error('no combination started'); return engine; };
  return {
    start(job) {
      if (!worker) return sync(() => { engine = new HarmonicsEngine(job); return engine.result(); });
      return ask({ type: 'start', job });
    },
    next() {
      if (!worker) return sync(() => { need().next(); return need().result(); });
      return ask({ type: 'next' });
    },
    compare(a, b) {
      if (!worker) return sync(() => need().compare(a, b));
      return ask({ type: 'compare', a, b });
    },
    picture(members, k, fold = 'fixpoint') {
      if (!worker) return sync(() => need().picture(members, k, fold));
      return ask({ type: 'picture', members, k, fold });
    },
    rows(members, k, fold = 'fixpoint') {
      if (!worker) return sync(() => need().rows(members, k, fold));
      return ask({ type: 'rows', members, k, fold });
    },
    detail(c, level, view, budget) {
      if (!worker) return sync(() => need().detail(c, level, view, budget));
      return ask({ type: 'detail', c, level, view, budget });
    },
    tiles(c, level, ranges) {
      if (!worker) return sync(() => need().tiles(c, level, ranges));
      return ask({ type: 'tiles', c, level, ranges });
    },
    thumbs(cs, budget) {
      if (!worker) return sync(() => need().thumbs(cs, budget));
      return ask({ type: 'thumbs', cs, budget });
    },
    similarities(fold) {
      if (!worker) return sync(() => need().similarities(fold));
      return ask({ type: 'similarities', fold });
    },
    breakdowns(cs) {
      if (!worker) return sync(() => need().breakdowns(cs));
      return ask({ type: 'breakdowns', cs });
    },
    breakdownPicture(c, k, index) {
      if (!worker) return sync(() => need().breakdownPicture(c, k, index));
      return ask({ type: 'breakdownPicture', c, k, index });
    },
    born(c) {
      if (!worker) return sync(() => need().bornOf(c));
      return ask({ type: 'born', c });
    },
    words() {
      if (!worker) return sync(() => need().words());
      return ask({ type: 'words' });
    },
    found(list, budget) {
      if (!worker) return sync(() => need().found(list, budget));
      return ask({ type: 'found', list, budget });
    },
    score(a, b, fold) {
      if (!worker) return sync(() => need().score(a, b, fold));
      return ask({ type: 'score', a, b, fold });
    },
    dispose() {
      worker?.terminate();
      worker = null;
      waiting.clear();
    },
  };
}

/** A closed line thinned to about `n` of its points, evenly spaced, still closed. */
export function thin(pts: Float64Array, n: number): Float64Array {
  const m = pts.length / 2 - 1;
  const out = new Float64Array(2 * n + 2);
  for (let j = 0; j < n; j++) {
    const i = Math.floor((j * m) / n);
    out[2 * j] = pts[2 * i];
    out[2 * j + 1] = pts[2 * i + 1];
  }
  out[2 * n] = out[0];
  out[2 * n + 1] = out[1];
  return out;
}
