/**
 * Following a strand: a trail that grows along it from a clicked line, at
 * any level, and stays the same piece of strand when the level changes.
 *
 * A **line** is a strand through one supertile of a level: the supertile
 * and the two border positions it joins, in the direction walked. A
 * **position** is a line and how far along it (the parameter of the line's
 * curve, `curves.ts`).
 *
 *  - `next` walks to the line across the edge the line leaves by (`across`
 *    of `address.ts` and the borders' own pairing). This is the only walk.
 *  - `up` gives the parent's line through a line, and the same point on it;
 *    `down` the child line under a position. Both read the cluster's strand
 *    (`MorphLine.pieces` and `along`), so a position is the same point of
 *    the picture either side of a level switch.
 *  - `Trail` holds the start, the head and the lines between, and answers
 *    what part of any supertile's lines is on the trail (`litIn`).
 *
 * No DOM and no drawing. A line that closes inside its parent has no line
 * a level up: `up` returns null there, and so does the trail above it.
 */
import type { HexType } from '../../core';
import { offsets } from '../harmonicProof/simulation';
import type { Composition } from '../period/period';
import { across, childOf, linkOf, nodeKey, parentOf, type Chain, type Node } from './address';
import type { Borders } from './borders';
import type { MorphLine } from './cluster';

export interface StrandSource {
  readonly chain: Chain;
  readonly borders: Pick<Borders, 'state' | 'composition'>;
  /** The strands and closed circuits of a level-(level + 1) supertile of a type, as `buildCluster` gives them; only `pieces`, `starts` and `along` are read. */
  lines(level: number, type: HexType): { readonly strands: readonly MorphLine[]; readonly loops: readonly MorphLine[] };
  /**
   * For a line on circuit `index` of a level-(level + 1) supertile that does
   * not close there (a turn given up when depoking, whose strand runs on in
   * the supertile across): the point of the parent level it goes up to.
   * Left out, or null, it goes up to nothing.
   */
  turnUp?(level: number, parent: Node, index: number): Pos | null;
}

/** A strand through a level-`level` supertile, walked from border position a to b. */
export interface Line { readonly level: number; readonly node: Node; readonly a: number; readonly b: number }
/** A point of a line: u is the parameter of its curve from a (0) to b (1). */
export interface Pos extends Line { readonly u: number }

/** Names a line among those of its level, whichever way it is walked. */
export const lineKey = (l: Line): string => `${nodeKey(l.node)}|${Math.min(l.a, l.b)}`;
export const reversed = (l: Line): Line => ({ level: l.level, node: l.node, a: l.b, b: l.a });
const sameLine = (x: Line, y: Line): boolean => x.a === y.a && x.b === y.b && nodeKey(x.node) === nodeKey(y.node);

/** The line the strand continues as across the edge it leaves by; null where the tiling has nothing across that edge. */
export function next(src: StrandSource, line: Line): Line | null {
  const here = src.borders.state(line.level)[line.node.type];
  const o = offsets(here);
  let j = 0;
  while (line.b >= o[j + 1]) j++;
  const i = line.b - o[j];
  const nb = across(src.chain, line.level, line.node, j);
  if (!nb) return null;
  const there = src.borders.state(line.level)[nb.node.type];
  // the two supertiles run along the edge in opposite directions
  const a = offsets(there)[nb.edge] + (here.perEdge[j] - 1 - i);
  return { level: line.level, node: nb.node, a, b: there.mate[a] };
}

/** Where a child line sits in its parent: on a strand through it or a circuit closed inside, which one, and which piece. */
interface Place { readonly loop: boolean; readonly index: number; readonly k: number }
const places = new WeakMap<Composition, Map<number, Place>>();
const routeOf = new WeakMap<Composition, Map<number, number>>();

function placeIn(comp: Composition, slot: number, pos: number): Place | undefined {
  let m = places.get(comp);
  if (!m) {
    m = new Map();
    comp.routes.forEach((r, index) => r.enters.forEach((e, k) => m!.set(e.slot * 16777216 + e.pos, { loop: false, index, k })));
    comp.circuits.forEach((w, index) => w.forEach((e, k) => m!.set(e.slot * 16777216 + e.pos, { loop: true, index, k })));
    places.set(comp, m);
  }
  return m.get(slot * 16777216 + pos);
}

function routeFrom(comp: Composition, from: number): number {
  let m = routeOf.get(comp);
  if (!m) {
    m = new Map(comp.routes.map((r, i) => [r.from, i]));
    routeOf.set(comp, m);
  }
  const i = m.get(from);
  if (i === undefined) throw new Error('no strand of the supertile starts at that border position');
  return i;
}

/** Where a position is drawn in the morph of its level: the parent supertile, which of its strands or circuits, and the point index along that (fractional). */
export interface Seat {
  readonly parent: Node;
  readonly loop: boolean;
  readonly index: number;
  readonly f: number;
  /** Which child line of that strand or circuit the position is on. */
  readonly k: number;
  /** Whether the position's direction is the direction the strand's points run in. */
  readonly forward: boolean;
}

export function seat(src: StrandSource, pos: Pos): Seat {
  const parent = parentOf(src.chain, pos.level, pos.node);
  const slot = linkOf(src.chain, pos.level, pos.node).slot;
  const comp = src.borders.composition(pos.level, parent.type);
  const fwd = placeIn(comp, slot, pos.a);
  const place = fwd ?? placeIn(comp, slot, pos.b);
  if (!place) throw new Error('a line is on no strand or circuit of its parent');
  const forward = fwd !== undefined;
  const lines = src.lines(pos.level, parent.type);
  const { starts } = (place.loop ? lines.loops : lines.strands)[place.index];
  const f = starts[place.k] + (forward ? pos.u : 1 - pos.u) * (starts[place.k + 1] - starts[place.k]);
  return { parent, loop: place.loop, index: place.index, k: place.k, f, forward };
}

/** The position at point index f of a strand or circuit of a level-(level + 1) supertile, walked the way its points run. */
export function posAt(src: StrandSource, level: number, parent: Node, loop: boolean, index: number, f: number): Pos {
  const lines = src.lines(level, parent.type);
  const { pieces, starts } = (loop ? lines.loops : lines.strands)[index];
  let k = 0;
  while (k + 1 < pieces.length && f >= starts[k + 1]) k++;
  const piece = pieces[k];
  const node = childOf(src.chain, level + 1, parent, piece.slot);
  if (!node) throw new Error('a piece in an empty slot');
  return { level, node, a: piece.p, b: piece.q, u: Math.min(1, Math.max(0, (f - starts[k]) / (starts[k + 1] - starts[k]))) };
}

const valueAt = (xs: Float64Array, f: number): number => {
  const i = Math.min(xs.length - 2, Math.max(0, Math.floor(f)));
  return xs[i] + (xs[i + 1] - xs[i]) * (f - i);
};

/** The fractional index at which a non-decreasing array has the value v. */
function indexOfValue(xs: Float64Array, v: number): number {
  let lo = 0, hi = xs.length - 1;
  if (v <= xs[0]) return 0;
  if (v >= xs[hi]) return hi;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= v) lo = mid; else hi = mid;
  }
  const span = xs[hi] - xs[lo];
  return lo + (span > 0 ? (v - xs[lo]) / span : 0);
}

/** The same point on the parent's line; null if the line is on a circuit that closes inside the parent. */
export function up(src: StrandSource, pos: Pos): Pos | null {
  const s = seat(src, pos);
  if (s.loop) return src.turnUp?.(pos.level, s.parent, s.index) ?? null;
  const strand = src.lines(pos.level, s.parent.type).strands[s.index];
  const share = valueAt(strand.along!, s.f);
  const { p, q } = strand.ends!;
  return s.forward ? { level: pos.level + 1, node: s.parent, a: p, b: q, u: share } : { level: pos.level + 1, node: s.parent, a: q, b: p, u: 1 - share };
}

/** The same point on the child line under it. */
export function down(src: StrandSource, pos: Pos): Pos {
  const level = pos.level - 1;
  const comp = src.borders.composition(level, pos.node.type);
  const index = routeFrom(comp, Math.min(pos.a, pos.b));
  const strand = src.lines(level, pos.node.type).strands[index];
  const forward = pos.a < pos.b;
  const p = posAt(src, level, pos.node, false, index, indexOfValue(strand.along!, forward ? pos.u : 1 - pos.u));
  return forward ? p : { level, node: p.node, a: p.b, b: p.a, u: 1 - p.u };
}

/** A line of a metatile: the supertile's type and the line's lower border position. */
export interface TypeLine { readonly type: HexType; readonly low: number }
const pieceLines = new WeakMap<Composition, Map<number, readonly TypeLine[]>>();

/** The child lines a strand through a level-(level + 1) supertile of a type is made of, from the substitution alone. */
function piecesOf(borders: StrandSource['borders'], level: number, type: HexType, low: number): readonly TypeLine[] {
  const comp = borders.composition(level, type);
  let m = pieceLines.get(comp);
  if (!m) pieceLines.set(comp, (m = new Map()));
  let out = m.get(low);
  if (!out) {
    const state = borders.state(level);
    const kid = new Map(comp.kids.map((k) => [k.slot, k.type]));
    out = comp.routes[routeFrom(comp, low)].enters.map((e) => {
      const t = kid.get(e.slot)!;
      return { type: t, low: Math.min(e.pos, state[t].mate[e.pos]) };
    });
    m.set(low, out);
  }
  return out;
}

/** The parent's line a line is a piece of, from the substitution alone; null if it is on a circuit that closes inside the parent. */
function lineAbove(src: StrandSource, line: Line): Line | null {
  const parent = parentOf(src.chain, line.level, line.node);
  const slot = linkOf(src.chain, line.level, line.node).slot;
  const comp = src.borders.composition(line.level, parent.type);
  const place = placeIn(comp, slot, line.a) ?? placeIn(comp, slot, line.b);
  if (!place || place.loop) return null;
  const r = comp.routes[place.index];
  return { level: line.level + 1, node: parent, a: r.from, b: r.to };
}

/** Overlaps shorter than this, in point indices, are where two lines meet. */
const TOUCH = 1e-9;

/** Part of a line on the trail: from u0 to u1 in the direction walked, and the trail coordinate at each. */
interface Cover { readonly a: number; readonly b: number; readonly u0: number; readonly u1: number; readonly tau0: number; readonly tau1: number }

/** A lit run of one of a supertile's strands or circuits: point indices f0 to f1 (f0 < f1) and the trail coordinate at each. */
export interface Lit { readonly loop: boolean; readonly index: number; readonly f0: number; readonly f1: number; readonly tau0: number; readonly tau1: number }

export type TrailStatus = 'walking' | 'closed' | 'end';

/** A line of the record: its key and the key of the supertile it is a child of. */
interface Entry { readonly line: Line; readonly key: string; readonly parent: string }

export class Trail {
  status: TrailStatus = 'walking';
  /** Lines the head has entered, each counted at the level it was walked at. */
  lines = 0;
  /** Most lines kept behind the head, at the level being walked; null or 0 keeps them all. */
  hold: number | null = null;

  /** Start, head and tail, each at the level it was last set at; the start stays at the level clicked. */
  private start: Pos;
  private head: Pos;
  private tail: Pos;
  /** The level the record is kept at, and the trail's lines there from tail to head. */
  private top: number;
  private record: Entry[];
  /** How many entries have been dropped from the front of the record. */
  private dropped = 0;
  private readonly index = new Map<string, number>();
  /** By parent supertile: the record's lines inside it, as places in the record, oldest first. */
  private readonly inParent = new Map<string, number[]>();
  /** The head is back in the start's line of the record's level, a lap later: that line is in the record twice. */
  private lapped = false;
  /** The highest level at which the head has been seen off the start's line; it can only come back to that line by going round. */
  private awayAt = -1;
  /** Lines between the tail's and the head's at `spanLevel`. */
  private span = 0;
  private spanLevel = -1;
  /** Start, head and tail at other levels than their own, by level: carried up with `up` and down with `down`. */
  private readonly moved = { start: new Map<number, Pos | null>(), head: new Map<number, Pos | null>(), tail: new Map<number, Pos | null>() };
  private readonly covers = new Map<string, readonly Cover[]>();
  /** By supertile (level, key): whether any of its lines can be on the trail (`mayHold`). */
  private readonly holds = new Map<string, boolean>();
  /** By turn (level, supertile, index): the point it goes up to (`turnUp`). */
  private readonly ups = new Map<string, Pos | null>();

  /**
   * A trail over whole lines of one level, in order along the strand, that
   * is not walked: an open run ends there, a circuit's lines are once round
   * (`closed`). `start` is the place of the line it is named from.
   */
  static over(src: StrandSource, lines: readonly Line[], start: number, closed: boolean): Trail {
    const t = new Trail(src, { ...lines[start], u: 0 });
    t.setRecord(lines.map((l) => t.entry(l)));
    if (closed) {
      t.status = 'closed';
    } else {
      t.status = 'end';
      t.tail = { ...lines[0], u: 0 };
      t.head = { ...lines[lines.length - 1], u: 1 };
    }
    t.lines = lines.length;
    return t;
  }

  /** Keep the record at `level` from now on, if the strand has lines there; trail coordinates are counted in its lines. */
  keepAt(level: number): void {
    this.raise(level);
  }

  /** A trail of no length at `pick`, to be walked from a toward b. */
  constructor(private readonly src: StrandSource, pick: Pos) {
    this.top = pick.level;
    this.start = this.head = this.tail = pick;
    this.record = [];
    this.setRecord([this.entry(pick)]);
  }

  private entry(line: Line): Entry {
    return { line, key: lineKey(line), parent: nodeKey(parentOf(this.src.chain, line.level, line.node)) };
  }

  /** Start, head or tail at a level: one level at a time from its own, each level kept until it moves. */
  private at(which: 'start' | 'head' | 'tail', level: number): Pos | null {
    const own = this[which];
    if (level === own.level) return own;
    const memo = this.moved[which];
    const step = level > own.level ? 1 : -1;
    let p: Pos | null = own;
    for (let l = own.level + step; ; l += step) {
      let q = memo.get(l);
      if (q === undefined) memo.set(l, (q = p === null ? null : step > 0 ? up(this.src, p) : down(this.src, p)));
      p = q;
      if (l === level) return p;
    }
  }

  /** The head on its line of a level; null above the level the strand closes in. */
  headAt(level: number): Pos | null { return this.at('head', level); }
  startAt(level: number): Pos | null { return this.at('start', level); }

  private set(which: 'head' | 'tail', pos: Pos): void {
    this[which] = pos;
    this.moved[which].clear();
    this.covers.clear();
    this.holds.clear();
  }

  /** Keep the record at `level` if the strand has lines there: true if it does. */
  private raise(level: number): boolean {
    while (this.top < level) {
      const out: Entry[] = [];
      for (const e of this.record) {
        const P = up(this.src, { ...e.line, u: 0.5 });
        if (!P) return false;
        if (out.length === 0 || out[out.length - 1].key !== lineKey(P)) out.push(this.entry(P));
      }
      // a closed circuit's record ends where it began
      if (this.status === 'closed' && out.length > 1 && out[0].key === out[out.length - 1].key) out.pop();
      this.top++;
      this.setRecord(out);
      this.noteAway(this.top);
    }
    return true;
  }

  private setRecord(entries: Entry[]): void {
    this.record = entries;
    this.dropped = 0;
    this.index.clear();
    this.inParent.clear();
    this.lapped = false;
    entries.forEach((e, i) => {
      if (this.index.has(e.key)) this.lapped = true;
      else this.index.set(e.key, i);
      this.file(e, i);
    });
    this.covers.clear();
    this.holds.clear();
  }

  /** The head has moved at `level`: note the highest level, from there to the record's, at which it is off the start's line. */
  private noteAway(level: number): void {
    for (let l = this.top; l >= level && l > this.awayAt; l--) {
      const h = this.at('head', l), s = this.at('start', l);
      if (h && s && !sameLine(h, s)) { this.awayAt = l; return; }
    }
  }

  private file(e: Entry, place: number): void {
    const list = this.inParent.get(e.parent);
    if (list) list.push(place); else this.inParent.set(e.parent, [place]);
  }

  /** The head has moved: note its line at the record's level. */
  private noteHead(): void {
    const h = this.at('head', this.top)!;
    const key = lineKey(h);
    const last = this.record[this.record.length - 1];
    if (last.key === key) return;
    if (this.index.has(key)) this.lapped = true;
    else this.index.set(key, this.dropped + this.record.length);
    const e = this.entry(h);
    this.file(e, this.dropped + this.record.length);
    this.record.push(e);
  }

  /** The tail has moved: drop the record's lines behind it. */
  private noteTail(): void {
    const key = lineKey(this.at('tail', this.top)!);
    while (this.record.length > 1 && this.record[0].key !== key) {
      const gone = this.record.shift()!;
      if (this.index.get(gone.key) === this.dropped) this.index.delete(gone.key);
      // the oldest line of the record is the oldest of its parent's
      const list = this.inParent.get(gone.parent)!;
      list.shift();
      if (list.length === 0) this.inParent.delete(gone.parent);
      this.dropped++;
    }
    if (this.lapped && this.index.get(key) !== this.dropped) {
      // the first line was the start's and is gone: the copy the head is in is now the only one
      this.lapped = false;
      this.index.set(this.record[this.record.length - 1].key, this.dropped + this.record.length - 1);
    }
  }

  /** Count back from the head to the tail at a level, moving the tail up to `hold` lines behind. */
  private recount(level: number): void {
    const tail = this.at('tail', level)!;
    let cur: Line = this.at('head', level)!;
    let n = 0;
    while (n < this.hold! && !sameLine(cur, tail)) {
      const before = next(this.src, reversed(cur));
      if (!before) break;
      cur = reversed(before);
      n++;
    }
    if (!sameLine(cur, tail)) {
      this.set('tail', { ...cur, u: 0 });
      this.noteTail();
    }
    this.span = n;
    this.spanLevel = level;
  }

  private trim(level: number): void {
    if (!this.hold || this.hold <= 0) return;
    if (this.spanLevel !== level) { this.recount(level); return; }
    this.span++;
    while (this.span > this.hold) {
      const after = next(this.src, this.at('tail', level)!);
      if (!after) return;
      this.set('tail', { ...after, u: 0 });
      this.span--;
    }
    this.noteTail();
  }

  /** The circuit is closed: the record is its lines once round, and none is partly lit. */
  private close(level: number): void {
    this.status = 'closed';
    const s = this.at('start', level)!;
    this.set('head', s);
    this.set('tail', s);
    const first = this.at('start', this.top)!;
    const out: Entry[] = [this.entry(first)];
    for (let l = next(this.src, first); l && !sameLine(l, first); l = next(this.src, l)) out.push(this.entry(l));
    this.setRecord(out);
  }

  /** Walk the head on by `amount` lines of a level (a fraction moves it along its line). Nothing happens above the level the strand closes in, or once the walk has ended. */
  advance(level: number, amount: number): void {
    if (this.status !== 'walking' || !(amount > 0)) return;
    if (!this.raise(level)) return;
    const h = this.at('head', level);
    const start = this.at('start', level);
    if (!h || !start) return;
    let line: Line = h;
    let u = h.u + amount;
    const home = (): boolean => this.awayAt >= level && sameLine(line, start) && u >= start.u;
    while (u >= 1 && !home()) {
      const n = next(this.src, line);
      if (!n) { u = 1; this.status = 'end'; break; }
      line = n;
      u -= 1;
      this.lines++;
      this.set('head', { ...line, u: 0 });
      this.noteHead();
      this.noteAway(level);
      this.trim(level);
    }
    if (this.status === 'walking' && home()) { this.close(level); return; }
    this.set('head', { ...line, u: Math.min(1, u) });
    this.noteHead();
  }

  /** The trail coordinates of the tail and the head: `Lit.tau` runs between them. */
  tauRange(): [number, number] {
    if (this.status === 'closed') return [0, this.record.length];
    const t = this.at('tail', this.top)!, h = this.at('head', this.top)!;
    return [this.dropped + t.u, this.dropped + this.record.length - 1 + h.u];
  }

  /** The trail coordinates a line of the trail runs between, as the record is kept now; null for a line not on it. */
  tauOf(line: Line): [number, number] | null {
    this.raise(line.level);
    const c = this.cover(line.level, line.node, line.a);
    if (c.length === 0) return null;
    const ts = c.flatMap((x) => [x.tau0, x.tau1]);
    return [Math.min(...ts), Math.max(...ts)];
  }

  /** What part of a line is on the trail. */
  private cover(level: number, node: Node, pos: number): readonly Cover[] {
    if (level > this.top) return [];
    const mate = this.src.borders.state(level)[node.type].mate[pos];
    const key = `${level}:${nodeKey(node)}|${Math.min(pos, mate)}`;
    let out = this.covers.get(key);
    if (!out) this.covers.set(key, (out = level === this.top ? this.coverTop(nodeKey(node), Math.min(pos, mate)) : this.coverBelow(level, node, pos, mate)));
    return out;
  }

  private coverTop(node: string, low: number): Cover[] {
    const i = this.index.get(`${node}|${low}`);
    if (i === undefined) return [];
    const { a, b } = this.record[i - this.dropped].line;
    if (this.status === 'closed') return [{ a, b, u0: 0, u1: 1, tau0: i, tau1: i + 1 }];
    const last = this.dropped + this.record.length - 1;
    const tail = this.at('tail', this.top)!, head = this.at('head', this.top)!;
    const out: Cover[] = [];
    const u0 = i === this.dropped ? tail.u : 0;
    const u1 = i === last ? head.u : 1;
    if (u1 > u0) out.push({ a, b, u0, u1, tau0: i + u0, tau1: i + u1 });
    // a lap later the head is in this line again, behind the tail
    if (this.lapped && i !== last && this.record[last - this.dropped].key === this.record[i - this.dropped].key && head.u > 0) out.push({ a, b, u0: 0, u1: head.u, tau0: last, tau1: last + head.u });
    return out;
  }

  private coverBelow(level: number, node: Node, pos: number, mate: number): Cover[] {
    const s = seat(this.src, { level, node, a: pos, b: mate, u: 0 });
    if (s.loop) {
      const piece = this.src.lines(level, s.parent.type).loops[s.index].pieces[s.k];
      return this.turnCover(level, s.parent, s.index).map((c) => ({ a: piece.p, b: piece.q, u0: 0, u1: 1, tau0: c.tau, tau1: c.tau }));
    }
    const strand = this.src.lines(level, s.parent.type).strands[s.index];
    const piece = strand.pieces[s.k];
    const along = strand.along!;
    const f0 = strand.starts[s.k], f1 = strand.starts[s.k + 1];
    const out: Cover[] = [];
    for (const c of this.cover(level + 1, s.parent, strand.ends!.p)) {
      // the parent's lit part, as shares of its line from its lower position
      const fwd = c.a < c.b;
      const lo = fwd ? c.u0 : 1 - c.u1, hi = fwd ? c.u1 : 1 - c.u0;
      const g0 = Math.max(f0, indexOfValue(along, lo)), g1 = Math.min(f1, indexOfValue(along, hi));
      if (!(g1 > g0)) continue;
      const v0 = lo <= along[f0] ? 0 : (g0 - f0) / (f1 - f0), v1 = hi >= along[f1] ? 1 : (g1 - f0) / (f1 - f0);
      const tauAt = (g: number): number => {
        const share = valueAt(along, g), u = fwd ? share : 1 - share;
        return c.u1 > c.u0 ? c.tau0 + ((u - c.u0) / (c.u1 - c.u0)) * (c.tau1 - c.tau0) : c.tau0;
      };
      out.push(fwd
        ? { a: piece.p, b: piece.q, u0: v0, u1: v1, tau0: tauAt(g0), tau1: tauAt(g1) }
        : { a: piece.q, b: piece.p, u0: 1 - v1, u1: 1 - v0, tau0: tauAt(g1), tau1: tauAt(g0) });
    }
    return out;
  }

  /**
   * Whether a line closed inside a level-(level + 1) supertile is on the
   * trail, and where. Only a turn given up there can be (`turnUp`): it has
   * no length a level up, where it is the point at which the line across
   * its side is joined, so it is on the trail whole, at that point's trail
   * coordinate, when that point is.
   */
  private turnCover(level: number, parent: Node, index: number): { tau: number }[] {
    const at = this.upOf(level, parent, index);
    if (!at) return [];
    const out: { tau: number }[] = [];
    for (const c of this.cover(level + 1, at.node, at.a)) {
      const u = c.a === at.a ? at.u : 1 - at.u;
      if (u < c.u0 - TOUCH || u > c.u1 + TOUCH) continue;
      out.push({ tau: c.u1 > c.u0 ? c.tau0 + ((u - c.u0) / (c.u1 - c.u0)) * (c.tau1 - c.tau0) : c.tau0 });
    }
    return out;
  }

  private upOf(level: number, parent: Node, index: number): Pos | null {
    const key = `${level}:${nodeKey(parent)}|${index}`;
    let at = this.ups.get(key);
    if (at === undefined) this.ups.set(key, (at = this.src.turnUp?.(level, parent, index) ?? null));
    return at;
  }

  /**
   * Whether a level-`level` supertile can have a line on the trail: one of
   * the record's lines is in it, at the record's level; below, its parent
   * can have one, or the supertile across a turn of its parent can.
   */
  private mayHold(level: number, node: Node): boolean {
    if (level > this.top + 1) return false;
    if (level === this.top + 1) return this.inParent.has(nodeKey(node));
    const key = `${level}:${nodeKey(node)}`;
    let out = this.holds.get(key);
    if (out === undefined) {
      const parent = parentOf(this.src.chain, level, node);
      out = this.mayHold(level + 1, parent);
      if (!out && this.src.turnUp) {
        const loops = this.src.lines(level, parent.type).loops;
        for (let index = 0; index < loops.length && !out; index++) {
          const at = this.upOf(level, parent, index);
          if (at && this.mayHold(level + 1, at.node)) out = true;
        }
      }
      this.holds.set(key, out);
    }
    return out;
  }

  /**
   * The lines of each level's metatiles the trail passes through, by type,
   * from `highest` down to level 0. At the record's level they are the
   * record's lines; above it, the lines those are pieces of. Below, each lit
   * line is taken apart into its child lines: a line the trail covers end to
   * end by the substitution alone, and the few it covers only in part (at
   * the head and the tail) by their lit runs (`litIn`).
   */
  linesByLevel(highest: number): Map<number, Map<HexType, Set<number>>> {
    const out = new Map<number, Map<HexType, Set<number>>>();
    const add = (level: number, type: HexType, low: number): void => {
      let byType = out.get(level);
      if (!byType) out.set(level, (byType = new Map()));
      let lows = byType.get(type);
      if (!lows) byType.set(type, (lows = new Set()));
      lows.add(low);
    };
    let full = new Map<string, TypeLine>();
    let part = new Map<string, Node>();
    let ups = new Map<string, Line>();
    for (const e of this.record) {
      if (ups.has(e.key)) continue;
      const { node } = e.line, low = Math.min(e.line.a, e.line.b);
      const covers = this.coverTop(nodeKey(node), low);
      if (covers.length === 0) continue;
      ups.set(e.key, e.line);
      add(this.top, node.type, low);
      if (covers.some((c) => c.u0 <= 0 && c.u1 >= 1)) full.set(`${node.type}|${low}`, { type: node.type, low });
      else part.set(nodeKey(node), node);
    }
    for (let level = this.top + 1; level <= highest && ups.size > 0; level++) {
      const above = new Map<string, Line>();
      for (const l of ups.values()) {
        const p = lineAbove(this.src, l);
        if (p) above.set(lineKey(p), p);
      }
      ups = above;
      for (const l of ups.values()) add(level, l.node.type, Math.min(l.a, l.b));
    }
    for (let level = this.top - 1; level >= 0; level--) {
      const nextFull = new Map<string, TypeLine>(), nextPart = new Map<string, Node>();
      for (const { type, low } of full.values()) {
        for (const c of piecesOf(this.src.borders, level, type, low)) {
          const k = `${c.type}|${c.low}`;
          if (!nextFull.has(k)) { nextFull.set(k, c); add(level, c.type, c.low); }
        }
      }
      for (const node of part.values()) {
        const { strands } = this.src.lines(level, node.type);
        for (const lit of this.litIn(level, node)) {
          const { pieces, starts } = strands[lit.index];
          for (let k = 0; k < pieces.length; k++) {
            const lo = Math.max(lit.f0, starts[k]), hi = Math.min(lit.f1, starts[k + 1]);
            if (!(hi - lo > TOUCH)) continue;
            const child = childOf(this.src.chain, level + 1, node, pieces[k].slot)!;
            const low = Math.min(pieces[k].p, pieces[k].q);
            add(level, child.type, low);
            if (lo <= starts[k] + TOUCH && hi >= starts[k + 1] - TOUCH) nextFull.set(`${child.type}|${low}`, { type: child.type, low });
            else nextPart.set(nodeKey(child), child);
          }
        }
      }
      full = nextFull;
      part = nextPart;
    }
    return out;
  }

  /**
   * The lit runs of the strands and closed circuits of a level-(level + 1)
   * supertile. At the record's level there is a run for each of the trail's
   * lines inside it; below, one for each lit part of each of its strands.
   */
  litIn(level: number, parent: Node): Lit[] {
    this.raise(level);
    const out: Lit[] = [];
    if (level > this.top) return out;
    const lines = this.src.lines(level, parent.type);
    if (level === this.top) {
      for (const place of this.inParent.get(nodeKey(parent)) ?? []) {
        const { line, key } = this.record[place - this.dropped];
        // a line the head is in for the second time is lit from its first place in the record
        if (this.index.get(key) !== place) continue;
        const low = Math.min(line.a, line.b);
        for (const c of this.coverTop(nodeKey(line.node), low)) {
          const s = seat(this.src, { level, node: line.node, a: c.a, b: c.b, u: 0 });
          const { starts } = (s.loop ? lines.loops : lines.strands)[s.index];
          const f = starts[s.k], n = starts[s.k + 1] - f;
          if (s.forward) out.push({ loop: s.loop, index: s.index, f0: f + c.u0 * n, f1: f + c.u1 * n, tau0: c.tau0, tau1: c.tau1 });
          else out.push({ loop: s.loop, index: s.index, f0: f + (1 - c.u1) * n, f1: f + (1 - c.u0) * n, tau0: c.tau1, tau1: c.tau0 });
        }
      }
      return out;
    }
    // turns given up go up into the supertile across: lit where the line they join is
    lines.loops.forEach((loop, index) => {
      const at = this.upOf(level, parent, index);
      if (!at || !this.mayHold(level + 1, at.node)) return;
      const f1 = loop.from.length / 2 - 1;
      for (const c of this.turnCover(level, parent, index)) out.push({ loop: true, index, f0: 0, f1, tau0: c.tau, tau1: c.tau });
    });
    if (!this.mayHold(level + 1, parent)) return out;
    lines.strands.forEach((strand, index) => {
      const along = strand.along!;
      for (const c of this.cover(level + 1, parent, strand.ends!.p)) {
        // the strand's points run from its lower border position
        const fwd = c.a < c.b;
        const f0 = indexOfValue(along, fwd ? c.u0 : 1 - c.u1), f1 = indexOfValue(along, fwd ? c.u1 : 1 - c.u0);
        if (f1 > f0) out.push({ loop: false, index, f0, f1, tau0: fwd ? c.tau0 : c.tau1, tau1: fwd ? c.tau1 : c.tau0 });
      }
    });
    return out;
  }
}
