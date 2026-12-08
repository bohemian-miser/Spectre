import { describe, expect, it } from 'vitest';
import { childOf, nodeKey, parentOf, seededChain, type Chain } from '../address';
import { Borders } from '../borders';
import type { MorphLine } from '../cluster';
import { Trail, down, lineKey, next, posAt, seat, up, type Line, type Lit, type Pos, type StrandSource } from '../follow';
import { LINE_COMBO, LINE_RULE, lineChain } from '../line';
import { SCALE } from '../shape';
import { strandId } from '../strandId';
import { MetaTiling } from '../tiling';
import { lineSamples } from '../view/engine';
import { localCluster } from '../view/local';

/** The page's own sampling: segments by each line's bend, at 150 pixels a side. */
const SAMPLES = lineSamples(150);
const REACH = 9 * SCALE;

interface World { readonly name: string; readonly chain: Chain; readonly borders: Borders; readonly tiling: MetaTiling; readonly src: StrandSource }

function world(name: string, rule: readonly number[], combo: string, chain: Chain): World {
  const borders = new Borders(rule, combo);
  const cache = new Map<string, { strands: readonly MorphLine[]; loops: readonly MorphLine[] }>();
  const src: StrandSource = {
    chain, borders,
    lines: (level, type) => {
      const key = `${borders.id(level)}.${borders.id(level + 1)}.${level & 1}.${type}`;
      let c = cache.get(key);
      if (!c) cache.set(key, (c = localCluster(borders, level, type, SAMPLES)));
      return c;
    },
  };
  return { name, chain, borders, tiling: new MetaTiling(chain, borders, SAMPLES), src };
}

const WORLDS: readonly (() => World)[] = [
  () => world('the infinite line', LINE_RULE, LINE_COMBO, lineChain()),
  () => world('023468 · 110000001', [0, 2, 3, 4, 6, 8], '110000001', seededChain('Delta', 7)),
];

/** The placed line a seat names, in the level-`level` frame: its points at t = 0 and t = 1. */
function placedLine(w: World, level: number, parent: Pos['node'], loop: boolean, index: number): MorphLine {
  const m = w.tiling.morph(level);
  let placed = m.layout.byKey.get(nodeKey(parent));
  for (let r = REACH; !placed && r <= 4 * REACH; r *= 2) {
    m.layout.within(0, 0, r / SCALE);
    placed = m.layout.byKey.get(nodeKey(parent));
  }
  if (!placed) throw new Error(`supertile ${nodeKey(parent)} of level ${level + 1} is outside the test's reach`);
  const c = m.cluster(placed);
  return (loop ? c.loops : c.strands)[index];
}

function pointOn(line: MorphLine, f: number, t: number): [number, number] {
  const n = line.from.length / 2;
  const i = Math.min(n - 2, Math.max(0, Math.floor(f))), r = f - i;
  const at = (xy: Float64Array, k: number): number => xy[2 * i + k] * (1 - r) + xy[2 * i + 2 + k] * r;
  return [at(line.from, 0) * (1 - t) + at(line.to, 0) * t, at(line.from, 1) * (1 - t) + at(line.to, 1) * t];
}

/** Where a strand position is drawn at time t of the morph of its level. */
function pointOf(w: World, pos: Pos, t: number): [number, number] {
  const s = seat(w.src, pos);
  return pointOn(placedLine(w, pos.level, s.parent, s.loop, s.index), s.f, t);
}

/** The level-(level + 1) frame's point as the level-`level` frame has it. */
function under(w: World, level: number, p: readonly [number, number]): [number, number] {
  const s = w.tiling.morph(level).sim;
  return [s.re * p[0] - s.im * p[1] + s.cx, s.im * p[0] + s.re * p[1] + s.cy];
}

const dist = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** A line to click: the `nth` strand piece (or circuit piece) found in the supertiles round the chain's, with the click at share 0.7 of it. */
function pick(w: World, level: number, nth: number, loop = false): Pos {
  const m = w.tiling.morph(level);
  const clusters = m.near(0, 0, 2 * SCALE);
  let seen = 0;
  for (const c of clusters) {
    const lines = loop ? c.loops : c.strands;
    for (let index = 0; index < lines.length; index++) {
      for (let k = 0; k < lines[index].pieces.length; k++) {
        if (seen++ === nth) return posAt(w.src, level, c.node, loop, index, lines[index].starts[k] + 0.7 * (lines[index].starts[k + 1] - lines[index].starts[k]));
      }
    }
  }
  throw new Error('no such line near the chain');
}

/** Every lit run of the supertiles in reach at a level, as polylines at time t through the line's own points, in trail order. */
function litPolylines(w: World, trail: Trail, level: number, t: number): { lit: Lit; pts: [number, number][] }[] {
  const m = w.tiling.morph(level);
  const out: { lit: Lit; pts: [number, number][] }[] = [];
  for (const c of m.near(0, 0, REACH)) {
    for (const lit of trail.litIn(level, c.node)) {
      const line = (lit.loop ? c.loops : c.strands)[lit.index];
      const pts: [number, number][] = [pointOn(line, lit.f0, t)];
      for (let i = Math.floor(lit.f0) + 1; i < lit.f1; i++) pts.push(pointOn(line, i, t));
      pts.push(pointOn(line, lit.f1, t));
      out.push({ lit, pts });
    }
  }
  return out.sort((a, b) => Math.min(a.lit.tau0, a.lit.tau1) - Math.min(b.lit.tau0, b.lit.tau1));
}

/** How many child lines of the supertiles in reach are lit, in whole or in part. */
function litLines(w: World, trail: Trail, level: number): number {
  let n = 0;
  for (const c of w.tiling.morph(level).near(0, 0, REACH)) {
    for (const lit of trail.litIn(level, c.node)) {
      const { starts } = (lit.loop ? c.loops : c.strands)[lit.index];
      for (let k = 0; k + 1 < starts.length; k++) if (Math.min(lit.f1, starts[k + 1]) - Math.max(lit.f0, starts[k]) > 1e-9) n++;
    }
  }
  return n;
}

/** The ends of a run in trail order. */
function ends(run: { lit: Lit; pts: [number, number][] }): { first: [number, number]; last: [number, number] } {
  const fwd = run.lit.tau0 <= run.lit.tau1;
  return { first: fwd ? run.pts[0] : run.pts[run.pts.length - 1], last: fwd ? run.pts[run.pts.length - 1] : run.pts[0] };
}

function distToPolylines(p: readonly number[], runs: readonly { pts: [number, number][] }[]): number {
  let best = Infinity;
  for (const r of runs) {
    for (let i = 0; i + 1 < r.pts.length; i++) {
      const a = r.pts[i], b = r.pts[i + 1];
      const dx = b[0] - a[0], dy = b[1] - a[1], len = dx * dx + dy * dy;
      const u = len > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len)) : 0;
      best = Math.min(best, Math.hypot(p[0] - a[0] - u * dx, p[1] - a[1] - u * dy));
    }
  }
  return best;
}

/** A drawn line is within a fraction of a pixel of its curve (`CURVE_TOLERANCE`); this is 1.5 pixels, in units of the level drawn. */
const TOL = 0.01;

describe.each(WORLDS.map((make) => [make().name, make] as const))('follow on %s', (_name, make) => {
  it('the walk crosses each edge onto the line that meets it there', () => {
    const w = make();
    for (const level of [0, 1, 2]) {
      let line: Line = pick(w, level, 3);
      for (let i = 0; i < 12; i++) {
        const n = next(w.src, line);
        if (!n) break;
        // the end of one line and the start of the next are the border's one point, at both ends of the morph
        for (const t of [0, 1]) expect(dist(pointOf(w, { ...line, u: 1 }, t), pointOf(w, { ...n, u: 0 }, t))).toBeLessThan(1e-9);
        expect(n.a).not.toBe(n.b);
        line = n;
      }
    }
  });

  it('a position goes up a level and back to the same place on the same line', () => {
    const w = make();
    for (const level of [0, 1, 2]) {
      for (const nth of [0, 5, 11]) {
        const p = pick(w, level, nth);
        const P = up(w.src, p);
        expect(P).not.toBeNull();
        const back = down(w.src, P!);
        expect(lineKey(back)).toBe(lineKey(p));
        expect([back.a, back.b]).toEqual([p.a, p.b]);
        expect(back.u).toBeCloseTo(p.u, 9);
        // and it is the same point of the picture either side of the level switch
        expect(dist(pointOf(w, p, 1), under(w, level, pointOf(w, P!, 0)))).toBeLessThan(TOL * SCALE);
      }
    }
  });

  it('the trail starts under the click and is one unbroken run of the clicked strand', () => {
    const w = make();
    for (const level of [0, 1, 2]) {
      const p = pick(w, level, 4);
      const trail = new Trail(w.src, p);
      expect(litPolylines(w, trail, level, 0)).toHaveLength(0);
      trail.advance(level, 6.2);
      for (const t of [0, 0.5, 1]) {
        const runs = litPolylines(w, trail, level, t);
        expect(runs.length).toBe(7);
        // it starts at the click and ends at the head
        expect(dist(ends(runs[0]).first, pointOf(w, p, t))).toBeLessThan(1e-9);
        expect(dist(ends(runs[runs.length - 1]).last, pointOf(w, trail.headAt(level)!, t))).toBeLessThan(1e-9);
        // each run starts where the one before ended
        for (let i = 1; i < runs.length; i++) expect(dist(ends(runs[i - 1]).last, ends(runs[i]).first)).toBeLessThan(1e-9);
      }
      // the clicked line is lit from the click on, and only from there
      const first = litPolylines(w, trail, level, 0)[0].lit;
      const s = seat(w.src, p);
      expect([first.loop, first.index]).toEqual([s.loop, s.index]);
      expect(Math.min(first.f0, first.f1)).toBeCloseTo(s.f, 9);
      expect(trail.lines).toBe(6);
    }
  });

  it('the trail is the same strand a level up and a level down', () => {
    const w = make();
    const level = 1;
    const p = pick(w, level, 4);
    const trail = new Trail(w.src, p);
    trail.advance(level, 9.3);
    for (const [lo, hi] of [[level, level + 1], [level - 1, level]]) {
      const below = litPolylines(w, trail, lo, 1);
      const above = litPolylines(w, trail, hi, 0).map((r) => ({ pts: r.pts.map((q) => under(w, lo, q)) }));
      expect(below.length).toBeGreaterThan(0);
      expect(above.length).toBeGreaterThan(0);
      // the two pictures are the same curve: each lies on the other
      for (const r of below) for (const q of r.pts) expect(distToPolylines(q, above)).toBeLessThan(TOL * SCALE);
      for (const r of above) for (const q of r.pts) expect(distToPolylines(q, below)).toBeLessThan(TOL * SCALE);
    }
    // a line of level 2 is lit exactly when one of its level-1 pieces is
    const lower = new Set<string>(), upper = new Set<string>();
    for (const c of w.tiling.morph(level).near(0, 0, REACH)) {
      for (const lit of trail.litIn(level, c.node)) {
        if (lit.loop) continue;
        const e = c.strands[lit.index].ends!;
        lower.add(`${nodeKey(c.node)}|${Math.min(e.p, e.q)}`);
      }
    }
    for (const c of w.tiling.morph(level + 1).near(0, 0, REACH)) {
      for (const lit of trail.litIn(level + 1, c.node)) {
        const line = (lit.loop ? c.loops : c.strands)[lit.index];
        const piece = line.pieces[line.starts.findIndex((at, k) => k < line.pieces.length && (lit.f0 + lit.f1) / 2 < line.starts[k + 1] && at <= (lit.f0 + lit.f1) / 2)];
        upper.add(`${nodeKey(childOf(w.chain, level + 2, c.node, piece.slot)!)}|${Math.min(piece.p, piece.q)}`);
      }
    }
    expect(lower.size).toBeGreaterThan(0);
    expect([...upper].sort()).toEqual([...lower].sort());
  });

  it('the head is one point of the picture through a level switch, and moves without jumps while zooming', () => {
    const w = make();
    const p = pick(w, 1, 4);
    const trail = new Trail(w.src, p);
    for (let i = 0; i < 20; i++) {
      trail.advance(1, 0.37);
      for (const L of [0, 1]) {
        const lo = trail.headAt(L), hi = trail.headAt(L + 1);
        expect(lo).not.toBeNull();
        expect(hi).not.toBeNull();
        expect(dist(pointOf(w, lo!, 1), under(w, L, pointOf(w, hi!, 0)))).toBeLessThan(TOL * SCALE);
      }
    }
    // zoom from level 0.5 to 2.5 and back while the walk runs: the head never moves more than a step's worth
    const trail2 = new Trail(w.src, pick(w, 0, 2));
    let worst = 0;
    let prev: { L: number; at: [number, number] } | null = null;
    const levels: number[] = [];
    for (let l = 0.5; l < 2.5; l += 0.01) levels.push(l);
    for (let l = 2.5; l > 0.5; l -= 0.01) levels.push(l);
    for (const l of levels) {
      const L = Math.floor(l), t = l - L;
      trail2.advance(L, 0.02);
      const h = trail2.headAt(L);
      expect(h).not.toBeNull();
      const at = pointOf(w, h!, t);
      if (prev) {
        // in the units of level L
        const was = prev.L === L ? prev.at : prev.L < L ? back(w, prev.L, prev.at) : under(w, L, prev.at);
        worst = Math.max(worst, dist(was, at));
      }
      prev = { L, at };
    }
    expect(worst).toBeLessThan(0.2);
    // being on the start's line of a higher level is not having come round
    if (w.name === 'the infinite line') expect(trail2.status).toBe('walking');
  });

  it('Hold keeps that many lines behind the head', () => {
    const w = make();
    const trail = new Trail(w.src, pick(w, 0, 2));
    trail.hold = 3;
    const check = (level: number): void => {
      // the tail's line, two between, and the head's as far as the head
      expect(litLines(w, trail, level)).toBe(4);
      const runs = litPolylines(w, trail, level, 0);
      expect(dist(ends(runs[runs.length - 1]).last, pointOf(w, trail.headAt(level)!, 0))).toBeLessThan(1e-9);
      for (let i = 1; i < runs.length; i++) expect(dist(ends(runs[i - 1]).last, ends(runs[i]).first)).toBeLessThan(1e-9);
    };
    trail.advance(0, 14.5);
    check(0);
    expect(trail.tauRange()[1] - trail.tauRange()[0]).toBeGreaterThan(3);
    expect(trail.tauRange()[1] - trail.tauRange()[0]).toBeLessThanOrEqual(4);
    // in small steps, as the page walks it
    for (let i = 0; i < 40; i++) trail.advance(0, 0.3);
    check(0);
    // counted in lines of the level walked, whatever level the trail is kept at
    expect(litPolylines(w, trail, 1, 0).length).toBeGreaterThan(0);
    for (let i = 0; i < 10; i++) trail.advance(0, 0.3);
    check(0);
    // set while a long trail is out
    const long = new Trail(w.src, pick(w, 0, 2));
    long.advance(0, 9.2);
    expect(litLines(w, long, 0)).toBe(10);
    long.hold = 3;
    long.advance(0, 1);
    expect(litLines(w, long, 0)).toBe(4);
    long.hold = null;
    long.advance(0, 3);
    expect(litLines(w, long, 0)).toBe(7);
  });
});

/** A level-(level + 1) frame point taken from the level-`level` frame. */
function back(w: World, level: number, p: readonly [number, number]): [number, number] {
  const s = w.tiling.morph(level).back;
  return [s.re * p[0] - s.im * p[1] + s.cx, s.im * p[0] + s.re * p[1] + s.cy];
}

describe('how a walk ends', () => {
  it('the infinite line never closes: 3,000 tiles at level 0 and 300 lines at level 3, still walking', () => {
    const w = WORLDS[0]();
    const trail = new Trail(w.src, pick(w, 0, 0));
    trail.advance(0, 3000);
    expect(trail.status).toBe('walking');
    expect(trail.lines).toBe(3000);
    trail.advance(3, 300);
    expect(trail.status).toBe('walking');
    expect(trail.lines).toBe(3300);
    expect(trail.headAt(0)).not.toBeNull();
  });

  /** Lit child lines in the level-4 supertile a circuit closes in, counted at level 3 or at level 2. */
  function litInside(w: World, trail: Trail, parent: Pos['node'], level: number): number {
    const count = (l: number, node: Pos['node']): number => {
      const lines = w.src.lines(l, node.type);
      let n = 0;
      for (const lit of trail.litIn(l, node)) {
        const { starts } = (lit.loop ? lines.loops : lines.strands)[lit.index];
        for (let k = 0; k + 1 < starts.length; k++) if (Math.min(lit.f1, starts[k + 1]) - Math.max(lit.f0, starts[k]) > 1e-9) n++;
      }
      return n;
    };
    if (level === 3) return count(3, parent);
    let n = 0;
    for (let slot = 0; slot < 8; slot++) {
      const child = childOf(w.chain, 4, parent, slot);
      if (child) n += count(2, child);
    }
    return n;
  }

  it('023468 · 110000001: a circuit closes after one lap, at the click, and is then lit all the way round', () => {
    const w = WORLDS[1]();
    // this combination's first circuits close inside level-4 supertiles
    expect(Object.values(w.borders.circuits(2)).every((n) => n === 0)).toBe(true);
    for (const nth of [0, 7]) {
      const p = pick(w, 3, nth, true);
      const parent = parentOf(w.chain, 3, p.node);
      for (const level of [3, 2]) {
        const trail = new Trail(w.src, p);
        const start = trail.startAt(level)!;
        const id = strandId(w.chain, w.borders, level, start.node, start.a, 4 - level);
        expect(id.closed).toBe(true);
        // the lap, counted by walking the tiling alone; every line of it is the clicked circuit by the module's own naming
        let lap = 0;
        for (let l: Line = start; lap === 0 || lineKey(l) !== lineKey(start); l = next(w.src, l)!) {
          expect(strandId(w.chain, w.borders, level, l.node, l.a, 4 - level)).toEqual(id);
          lap++;
        }
        expect(lap).toBeGreaterThan(1);
        trail.advance(level, lap - 0.5);
        expect(trail.status).toBe('walking');
        expect(litInside(w, trail, parent, level)).toBeGreaterThanOrEqual(lap);
        trail.advance(level, 5);
        expect(trail.status).toBe('closed');
        expect(trail.lines).toBe(lap);
        const head = trail.headAt(level)!;
        expect(lineKey(head)).toBe(lineKey(start));
        expect(head.u).toBeCloseTo(start.u, 9);
        expect(litInside(w, trail, parent, level)).toBe(lap);
        trail.advance(level, 10);
        expect(trail.lines).toBe(lap);
      }
    }
  });

  it('023468 · 110000001: above the level a circuit closes in there is no line to follow, and it comes back on zooming in', () => {
    const w = WORLDS[1]();
    const p = pick(w, 3, 0, true);
    const parent = parentOf(w.chain, 3, p.node);
    const trail = new Trail(w.src, p);
    trail.advance(3, 1.5);
    expect(trail.lines).toBe(2);
    const lit = trail.litIn(3, parent).length;
    expect(lit).toBeGreaterThan(1);
    expect(trail.headAt(4)).toBeNull();
    expect(trail.litIn(4, parentOf(w.chain, 4, parent))).toHaveLength(0);
    trail.advance(4, 4);
    expect(trail.lines).toBe(2);
    expect(trail.status).toBe('walking');
    expect(trail.litIn(3, parent).length).toBe(lit);
  });
});

/**
 * The work of a walk, as reads of the strand source by level: `lines` (a
 * supertile's interior, its child lines) and the borders' `state` and
 * `composition`. A walk at level L reads level L and above only.
 */
function counted(w: World): { src: StrandSource; reads: Map<number, number>; reset(): void } {
  const reads = new Map<number, number>();
  const note = (level: number): void => { reads.set(level, (reads.get(level) ?? 0) + 1); };
  const borders = new Proxy(w.borders, {
    get(target, prop) {
      if (prop === 'state' || prop === 'composition') return (level: number, ...rest: unknown[]) => { note(level); return (target[prop] as (...a: unknown[]) => unknown).call(target, level, ...rest); };
      const v = Reflect.get(target, prop);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
  const src: StrandSource = { chain: w.chain, borders, lines: (level, type) => { note(level); return w.src.lines(level, type); } };
  return { src, reads, reset: () => reads.clear() };
}

const below = (reads: Map<number, number>, L: number): number => [...reads].reduce((n, [l, k]) => n + (l < L ? k : 0), 0);
const total = (reads: Map<number, number>): number => [...reads.values()].reduce((n, k) => n + k, 0);

describe('a walk at level L reads only level L and above', () => {
  const STEPS = 40;

  it.each([4, 10])('the infinite line, clicked at level 0 and walked at level %d', (L) => {
    const w = WORLDS[0]();
    const c = counted(w);
    const trail = new Trail(c.src, pick(w, 0, 2));
    // the page asks for the tile the trail starts on (the Explorer link) and draws the levels either side of L
    trail.startAt(0);
    trail.advance(L, 1);
    for (const l of [L - 1, L, L + 1]) trail.headAt(l);
    c.reset();
    for (let i = 0; i < STEPS; i++) {
      trail.advance(L, 1);
      trail.startAt(0);
    }
    expect(trail.lines).toBe(STEPS + 1);
    console.log(`infinite line, level ${L}: ${STEPS} steps read ${total(c.reads)} times, ${below(c.reads, L)} below level ${L}`);
    expect(below(c.reads, L)).toBe(0);
    expect(total(c.reads)).toBeLessThanOrEqual(6 * STEPS);
  });

  it('023468 · 110000001: a circuit clicked at level 3 and walked there after the start was asked for at level 0', () => {
    const w = WORLDS[1]();
    const c = counted(w);
    const L = 3;
    const trail = new Trail(c.src, pick(w, L, 0, true));
    trail.startAt(0);
    c.reset();
    let steps = 0;
    while (trail.status === 'walking' && steps < STEPS) {
      trail.advance(L, 1);
      trail.startAt(0);
      steps++;
    }
    console.log(`023468 circuit, level ${L}: ${steps} steps (${trail.status}) read ${total(c.reads)} times, ${below(c.reads, L)} below level ${L}`);
    expect(below(c.reads, L)).toBe(0);
    expect(total(c.reads)).toBeLessThanOrEqual(6 * STEPS + 4 * trail.lines);
  });
});

/** (type, lower position) of every child line lit, in whole or in part, in the supertiles round the chain at a level: the drawing's own answer, supertile by supertile. */
function litByInstance(w: World, trail: Trail, level: number): { set: Set<string>; tau: number } {
  const set = new Set<string>();
  let tau = 0;
  for (const c of w.tiling.morph(level).near(0, 0, REACH)) {
    for (const lit of trail.litIn(level, c.node)) {
      tau += Math.abs(lit.tau1 - lit.tau0);
      const { pieces, starts } = (lit.loop ? c.loops : c.strands)[lit.index];
      for (let k = 0; k < pieces.length; k++) {
        if (Math.min(lit.f1, starts[k + 1]) - Math.max(lit.f0, starts[k]) <= 1e-9) continue;
        set.add(`${childOf(w.chain, level + 1, c.node, pieces[k].slot)!.type}|${Math.min(pieces[k].p, pieces[k].q)}`);
      }
    }
  }
  return { set, tau };
}

const asKeys = (byType: Map<string, Set<number>> | undefined): string[] => [...(byType ?? new Map<string, Set<number>>())].flatMap(([t, lows]) => [...lows].map((p) => `${t}|${p}`)).sort();

describe.each(WORLDS.map((make) => [make().name, make] as const))('the lines a trail passes through on %s', (_name, make) => {
  it('below the record\'s level they are the lines the drawing lights, found from the top down', () => {
    const w = make();
    const trail = new Trail(w.src, pick(w, 1, 4));
    trail.advance(1, 6.3);
    const by = trail.linesByLevel(1);
    const [lo, hi] = trail.tauRange();
    for (const level of [0, 1]) {
      const drawn = litByInstance(w, trail, level);
      // the supertiles round the chain hold the whole trail
      expect(drawn.tau).toBeCloseTo(hi - lo, 6);
      expect(asKeys(by.get(level))).toEqual([...drawn.set].sort());
    }
  });

  it('they are the same whichever level the record is kept at', () => {
    const w = make();
    const trail = new Trail(w.src, pick(w, 1, 4));
    trail.advance(1, 6.3);
    const low = trail.linesByLevel(3);
    // drawing level 3 keeps the record there
    trail.litIn(3, w.tiling.morph(3).near(0, 0, 2 * SCALE)[0].node);
    const high = trail.linesByLevel(3);
    for (const level of [0, 1, 2, 3]) expect(asKeys(high.get(level))).toEqual(asKeys(low.get(level)));
    expect(asKeys(low.get(0)).length).toBeGreaterThan(0);
  });
});

describe('the lines the infinite line passes through', () => {
  it('once the borders repeat, levels k and k + 2 light the same lines of each type', () => {
    const w = WORLDS[0]();
    const K = 8;
    const trail = new Trail(w.src, pick(w, K, 0));
    trail.advance(K, 300);
    const by = trail.linesByLevel(K);
    let compared = 0;
    for (let k = 0; k + 2 < K; k++) {
      if (w.borders.id(k) !== w.borders.id(k + 2) || w.borders.id(k + 1) !== w.borders.id(k + 3)) continue;
      expect(asKeys(by.get(k + 2))).toEqual(asKeys(by.get(k)));
      compared++;
    }
    expect(compared).toBeGreaterThan(2);
  });
});
