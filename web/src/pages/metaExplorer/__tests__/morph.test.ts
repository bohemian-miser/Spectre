import { describe, expect, it } from 'vitest';
import { HEX_TYPES, type HexType } from '../../../core';
import { across, childOf, nodeKey, seededChain } from '../address';
import { Borders } from '../borders';
import { distanceToOutline, inside, leastMeshArea, outlineAt } from '../check';
import { buildCluster, type MorphCluster } from '../cluster';
import { IDENTITY } from '../lattice';
import { LINE_COMBO, LINE_RULE } from '../line';
import { fadeAt, frameAt } from '../scene';
import { INFLATION, clusterShape, handAt } from '../shape';
import { strandId } from '../strandId';
import { MetaTiling } from '../tiling';
import { COMBOS, RULE, crossing, endOf, linePointOf, signedArea, states, vertex, type XY } from './helpers';

const TOL = 1e-9;
const SEEDS = [7, 23];
const LEVELS = [0, 1, 2];
const TS = [0, 0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95, 1];
const REACH = 7;
const FEW = [0, 0.25, 0.5, 0.75, 1];

interface Case { name: string; rule: readonly number[]; combo: string; seed: number; level: number; tiling: MetaTiling; clusters: MorphCluster[] }
const cases: Case[] = [];
for (const combo of COMBOS) for (const seed of SEEDS) for (const level of LEVELS) {
  if (seed !== SEEDS[0] && combo !== COMBOS[0]) continue;
  const tiling = new MetaTiling(seededChain('Delta', seed), new Borders(RULE, combo));
  cases.push({ name: `023468 ${combo} seed ${seed} level ${level}→${level + 1}`, rule: RULE, combo, seed, level, tiling, clusters: tiling.morph(level).near(0, 0, REACH) });
}
for (const level of [0, 1, 2, 3]) {
  const tiling = new MetaTiling(seededChain('Delta', 11), new Borders(LINE_RULE, LINE_COMBO));
  cases.push({ name: `128 ${LINE_COMBO} level ${level}→${level + 1}`, rule: LINE_RULE, combo: LINE_COMBO, seed: 11, level, tiling, clusters: tiling.morph(level).near(0, 0, REACH) });
}

const at = (c: { from: Float64Array; to: Float64Array }, i: number, t: number): XY =>
  [c.from[2 * i] + (c.to[2 * i] - c.from[2 * i]) * t, c.from[2 * i + 1] + (c.to[2 * i + 1] - c.from[2 * i + 1]) * t];
const close = (a: XY, b: XY, what: string): void => {
  if (Math.hypot(a[0] - b[0], a[1] - b[1]) > TOL) throw new Error(`${what}: (${a}) is not (${b})`);
};
const apply = (s: { re: number; im: number; cx: number; cy: number }, p: XY): XY => [s.re * p[0] - s.im * p[1] + s.cx, s.im * p[0] + s.re * p[1] + s.cy];

describe('every supertile type, on its own', () => {
  // a supertile of each type and hand, with its hexagon laid over its cluster as `clusterShape` says
  const alone = (borders: Borders, type: HexType, level: number): MorphCluster => {
    const hand = handAt(level + 1);
    const shape = clusterShape(type, -hand);
    const ang = (shape.turn * Math.PI) / 3;
    const im0 = -hand * INFLATION.im;
    const sim = { re: INFLATION.re * Math.cos(ang) - im0 * Math.sin(ang), im: INFLATION.re * Math.sin(ang) + im0 * Math.cos(ang), cx: shape.mx, cy: shape.my };
    return buildCluster(borders, { key: type, node: { type, up: [] }, type, level, at: IDENTITY, hand, cluster: IDENTITY, sim, samples: 8 });
  };

  it('no triangle folds at any t: all nine types, both hands, every test combination, levels 0→1 to 3→4', () => {
    let built = 0, least = Infinity;
    for (const [rule, combo, top] of [[RULE, COMBOS[0], 3], [RULE, COMBOS[1], 3], [RULE, COMBOS[2], 3], [LINE_RULE, LINE_COMBO, 4]] as const) {
      const borders = new Borders(rule, combo);
      for (let level = 0; level < top; level++) for (const T of HEX_TYPES) {
        const cl = alone(borders, T, level);
        const worst = leastMeshArea(cl);
        expect(worst.area, `${T} level ${level} ${combo}: triangle ${worst.tri} at t = ${worst.t}`).toBeGreaterThan(1e-7);
        least = Math.min(least, worst.area);
        expect(Math.sign(signedArea(outlineAt(cl, 0.5)))).toBe(cl.hand);
        built++;
      }
    }
    expect(built).toBe(9 * (3 + 3 + 3 + 4));
    expect(least).toBeGreaterThan(0);
  });

  it('the hexagon is laid over the cluster it stands for: no corner moves two child sides', () => {
    const borders = new Borders(RULE, COMBOS[0]);
    for (const T of HEX_TYPES) for (const level of [0, 1]) {
      const cl = alone(borders, T, level);
      for (const v of cl.corners) expect(Math.hypot(cl.to[2 * v] - cl.from[2 * v], cl.to[2 * v + 1] - cl.from[2 * v + 1])).toBeLessThan(2);
    }
  });
});

describe.each(cases)('$name', (c) => {
  const { tiling, level, clusters } = c;
  const lo = states(c.rule, c.combo, level + 1)[level], hi = states(c.rule, c.combo, level + 1)[level + 1];
  const m = tiling.morph(level);
  const h = handAt(level), H = handAt(level + 1);

  it('endpoints: t = 0 is the level-L metatile view', () => {
    const layout = tiling.layout(level);
    layout.ensure(0, 0, 3 * REACH);
    let lines = 0;
    for (const cl of clusters) {
      const seen = new Set<string>();
      for (const cell of cl.cells) {
        // where the level-L layout, built on its own, puts this child
        const child = childOf(tiling.chain, level + 1, cl.node, cell.slot)!;
        const placed = layout.byKey.get(nodeKey(child));
        expect(placed, 'child is in the level-L layout').toBeDefined();
        expect(placed!.at).toEqual(cell.at);
        expect(child.type).toBe(cell.type);
        for (let j = 0; j < 6; j++) close(at(cl, cell.corners[j], 0), vertex(placed!.at, h, j), 'corner');
      }
      const cellOf = new Map(cl.cells.map((x) => [x.slot, x]));
      for (const line of [...cl.strands, ...cl.loops]) {
        const per = (line.from.length / 2 - 1) / line.pieces.length;
        line.pieces.forEach((piece, k) => {
          const cell = cellOf.get(piece.slot)!;
          expect(lo[piece.type].mate[piece.p]).toBe(piece.q);
          const key = `${piece.slot}.${Math.min(piece.p, piece.q)}`;
          expect(seen.has(key), 'a child line is drawn once').toBe(false);
          seen.add(key);
          for (let i = 0; i <= per; i++) {
            const got: XY = [line.from[2 * (k * per + i)], line.from[2 * (k * per + i) + 1]];
            close(got, linePointOf(lo, piece.type, cell.at, h, piece.p, piece.q, i / per), 'child line');
          }
          lines++;
        });
      }
      // every line of every child is there
      const want = cl.cells.reduce((a, x) => a + lo[x.type].mate.length / 2, 0);
      expect(seen.size).toBe(want);
      // the outline is the children's own edges: every crossing sits on its child's edge
      for (let J = 0; J < 6; J++) expect(cl.crossings[J].length).toBe(hi[cl.type].perEdge[J]);
    }
    expect(lines).toBeGreaterThan(0);
    expect(fadeAt(0)).toBe(1);
  });

  it('endpoints: t = 1 is the level-(L + 1) metatile view', () => {
    const layout = tiling.layout(level + 1);
    for (const cl of clusters) {
      const placed = layout.byKey.get(cl.key)!;
      for (let J = 0; J < 6; J++) {
        close(at(cl, cl.corners[J], 1), apply(m.sim, vertex(placed.at, H, J)), 'corner');
        const n = hi[cl.type].perEdge[J];
        cl.crossings[J].forEach((v, k) => close(at(cl, v, 1), apply(m.sim, crossing(placed.at, H, J, k, n)), 'crossing'));
        // every point of the edge lies on the hexagon's side, in order
        const a = at(cl, cl.corners[J], 1), b = at(cl, cl.corners[(J + 1) % 6], 1);
        const len2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
        let last = -1;
        let offSide = 0, outOfOrder = 0;
        cl.sides[J].forEach((v) => {
          const p = at(cl, v, 1);
          const u = ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / len2;
          offSide = Math.max(offSide, Math.abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / Math.sqrt(len2));
          if (!(u > last)) outOfOrder++;
          last = u;
        });
        expect(offSide).toBeLessThan(TOL);
        expect(outOfOrder).toBe(0);
        expect(last).toBeCloseTo(1, 12);
      }
      // one line per strand through the supertile, each the supertile's own line
      expect(cl.strands.length).toBe(hi[cl.type].mate.length / 2);
      const seen = new Set<number>();
      for (const s of cl.strands) {
        const { p, q } = s.ends!;
        expect(hi[cl.type].mate[p]).toBe(q);
        expect(seen.has(p)).toBe(false);
        seen.add(p);
        const along = s.along!;
        expect(along[0]).toBe(0);
        expect(along[along.length - 1]).toBe(1);
        let gap = 0, backwards = 0;
        for (let i = 0; i < along.length; i++) {
          if (i > 0) { gap = Math.max(gap, along[i] - along[i - 1]); if (along[i] < along[i - 1]) backwards++; }
          close([s.to[2 * i], s.to[2 * i + 1]], apply(m.sim, linePointOf(hi, cl.type, placed.at, H, p, q, along[i])), 'supertile line');
        }
        expect(backwards).toBe(0);
        // no stretch of the line is skipped
        expect(gap).toBeLessThan(0.35);
      }
    }
    // what is not on the level-(L + 1) metatile is gone
    expect(fadeAt(1)).toBe(0);
  });

  it('the next morph starts from this one\'s end: same hexagons, same vertex numbering', () => {
    const next = tiling.morph(level + 1);
    const cells = new Map<string, { cl: MorphCluster; corners: readonly number[] }>();
    for (const cl of next.near(0, 0, 4 * REACH)) for (const cell of cl.cells) cells.set(`${cell.at.a},${cell.at.b}`, { cl, corners: cell.corners });
    let checked = 0;
    for (const cl of clusters) {
      const hit = cells.get(`${cl.at.a},${cl.at.b}`);
      if (!hit) continue;
      for (let J = 0; J < 6; J++) close(apply(m.back, at(cl, cl.corners[J], 1)), at(hit.cl, hit.corners[J], 0), 'corner J at the next level');
      checked++;
    }
    expect(checked).toBeGreaterThan(5);
  });

  it('continuity: every point moves at a bounded speed', () => {
    let worst = 0;
    for (const cl of m.near(0, 0, 16)) {
      for (const part of [cl, ...cl.strands, ...cl.loops]) for (let i = 0; i < part.from.length; i += 2) {
        worst = Math.max(worst, Math.hypot(part.to[i] - part.from[i], part.to[i + 1] - part.from[i + 1]));
      }
    }
    // a point is a linear function of t, so its speed is its total displacement
    expect(worst).toBeLessThan(4.5);
    // sampled densely through the frame function, camera fixed
    const cam = { x: 0.3, y: -0.2 };
    const N = 100;
    let fastest = 0;
    let prev = frameAt(tiling, { level, ...cam }, 300, 300, 120);
    for (let k = 1; k < N; k++) {
      const fr = frameAt(tiling, { level: level + k / N, ...cam }, 300, 300, 120);
      const byKey = new Map(prev.lines.map((l) => [`${l.cluster}|${l.ends ? l.ends.p : `c${l.circuit}`}`, l]));
      for (const l of fr.lines) {
        const was = byKey.get(`${l.cluster}|${l.ends ? l.ends.p : `c${l.circuit}`}`);
        if (!was) continue;
        for (let i = 0; i < l.xy.length; i += 2) fastest = Math.max(fastest, Math.hypot(l.xy[i] - was.xy[i], l.xy[i + 1] - was.xy[i + 1]));
      }
      const edges = new Map(prev.outline.map((o) => [`${o.cluster}|${o.edge}`, o]));
      for (const o of fr.outline) {
        const was = edges.get(`${o.cluster}|${o.edge}`);
        if (!was) continue;
        for (let i = 0; i < o.xy.length; i += 2) fastest = Math.max(fastest, Math.hypot(o.xy[i] - was.xy[i], o.xy[i + 1] - was.xy[i + 1]));
      }
      prev = fr;
    }
    expect(fastest).toBeGreaterThan(0);
    expect(fastest).toBeLessThanOrEqual((worst / N) * (1 + 1e-9) + 1e-12);
  });

  it('no gaps: two supertiles give the same floats for the edge between them, at every t', () => {
    const byKey = new Map(clusters.map((cl) => [cl.key, cl]));
    let shared = 0;
    for (const cl of clusters) for (let J = 0; J < 6; J++) {
      const nb = across(tiling.chain, level + 1, cl.node, J)!;
      const other = byKey.get(nodeKey(nb.node));
      if (!other) continue;
      const mine = cl.sides[J], theirs = [...other.sides[nb.edge]].reverse();
      expect(theirs.length).toBe(mine.length);
      let apart = 0;
      for (let i = 0; i < mine.length; i++) for (const t of TS) {
        const a = at(cl, mine[i], t), b = at(other, theirs[i], t);
        if (!(Object.is(a[0], b[0]) && Object.is(a[1], b[1]))) apart++;
      }
      expect(apart, `edge ${J} of ${cl.key}`).toBe(0);
      shared++;
    }
    expect(shared).toBeGreaterThan(10);
  });

  it('strand continuity: a strand that crosses an edge meets the strand on the other side at one point, at every t', () => {
    const byKey = new Map(clusters.map((cl) => [cl.key, cl]));
    // a strand's end at border position p
    const endAt = (cl: MorphCluster, pos: number, t: number): XY => {
      const s = cl.strands.find((x) => x.ends!.p === pos || x.ends!.q === pos)!;
      const i = s.ends!.p === pos ? 0 : s.from.length / 2 - 1;
      return [s.from[2 * i] + (s.to[2 * i] - s.from[2 * i]) * t, s.from[2 * i + 1] + (s.to[2 * i + 1] - s.from[2 * i + 1]) * t];
    };
    let joined = 0, offBorder = 0, unmet = 0, jump = 0;
    for (const cl of clusters) {
      let pos = 0;
      for (let J = 0; J < 6; J++) {
        const n = hi[cl.type].perEdge[J];
        const nb = across(tiling.chain, level + 1, cl.node, J)!;
        const other = byKey.get(nodeKey(nb.node));
        for (let k = 0; k < n; k++, pos++) {
          for (const t of TS) {
            const mine = endAt(cl, pos, t);
            // the strand ends on the border, at the border's own point
            const v = at(cl, cl.crossings[J][k], t);
            if (!(Object.is(mine[0], v[0]) && Object.is(mine[1], v[1]))) offBorder++;
            if (!other) continue;
            // crossing k of this edge is crossing n − 1 − k of the neighbour's
            let theirPos = n - 1 - k;
            for (let e = 0; e < nb.edge; e++) theirPos += hi[other.type].perEdge[e];
            const theirs = endAt(other, theirPos, t);
            if (!(Object.is(mine[0], theirs[0]) && Object.is(mine[1], theirs[1]))) unmet++;
          }
          if (other) joined++;
        }
      }
      // along a strand, no jumps
      for (const s of [...cl.strands, ...cl.loops]) for (const t of [0, 0.5, 1]) {
        for (let i = 2; i < s.from.length; i += 2) {
          const a = [s.from[i - 2] + (s.to[i - 2] - s.from[i - 2]) * t, s.from[i - 1] + (s.to[i - 1] - s.from[i - 1]) * t];
          const b = [s.from[i] + (s.to[i] - s.from[i]) * t, s.from[i + 1] + (s.to[i + 1] - s.from[i + 1]) * t];
          jump = Math.max(jump, Math.hypot(a[0] - b[0], a[1] - b[1]));
        }
      }
      for (const loop of cl.loops) {
        const n = loop.from.length;
        expect(Math.hypot(loop.from[0] - loop.from[n - 2], loop.from[1] - loop.from[n - 1])).toBeLessThan(TOL);
        expect(Math.hypot(loop.to[0] - loop.to[n - 2], loop.to[1] - loop.to[n - 1])).toBeLessThan(TOL);
      }
    }
    expect(offBorder).toBe(0);
    expect(unmet).toBe(0);
    expect(jump).toBeLessThan(0.75);
    expect(joined).toBeGreaterThan(0);
  });

  it('no folding: every triangle keeps its orientation for all t, and the mesh fills the outline exactly', () => {
    for (const cl of clusters) {
      const least = leastMeshArea(cl);
      expect(least.area, `triangle ${least.tri} of ${cl.type} at t = ${least.t}`).toBeGreaterThan(1e-7);
      for (const t of TS) {
        let sum = 0, folded = 0;
        for (let i = 0; i < cl.tris.length; i += 3) {
          const a = at(cl, cl.tris[i], t), b = at(cl, cl.tris[i + 1], t), d = at(cl, cl.tris[i + 2], t);
          const area = ((b[0] - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (b[1] - a[1])) / 2;
          if (!(area > 0)) folded++;
          sum += area;
        }
        expect(folded).toBe(0);
        expect(sum).toBeCloseTo(Math.abs(signedArea(outlineAt(cl, t))), 9);
      }
    }
  });

  it('strands stay inside their supertile at every t', () => {
    let out = 0;
    for (const cl of clusters) for (const t of FEW) {
      const poly = outlineAt(cl, t);
      for (const s of [...cl.strands, ...cl.loops]) for (let i = 2; i < s.from.length - 2; i += 2) {
        const x = s.from[i] + (s.to[i] - s.from[i]) * t, y = s.from[i + 1] + (s.to[i + 1] - s.from[i + 1]) * t;
        if (!inside(poly, x, y) && distanceToOutline(poly, x, y) > TOL) out++;
      }
    }
    expect(out).toBe(0);
  });

  it('handedness: the outline turns the way its hand says at every t, and the crossings keep their order along it', () => {
    for (const cl of clusters) {
      expect(cl.hand).toBe(H);
      for (const t of FEW) {
        expect(Math.sign(signedArea(outlineAt(cl, t)))).toBe(H);
        const corners = cl.corners.flatMap((v) => at(cl, v, t));
        expect(Math.sign(signedArea(corners))).toBe(H);
      }
      // the children have the other hand
      for (const cell of cl.cells) expect(Math.sign(signedArea(cell.corners.flatMap((v) => at(cl, v, 0))))).toBe(h);
    }
  });

  it('no faking: one set of geometry, every moving point strictly between its ends, nothing cross-faded', () => {
    const cam = { x: 0, y: 0 };
    const f0 = frameAt(tiling, { level, ...cam }, 600, 600, 120);
    const counts = (f: typeof f0) => ({ outline: f.outline.length, strands: f.lines.filter((l) => l.ends).length });
    let moving = 0, still = 0, notBetween = 0;
    for (const cl of clusters) for (const part of [cl, ...cl.strands]) for (let i = 0; i < part.from.length; i += 2) {
      const d = Math.hypot(part.to[i] - part.from[i], part.to[i + 1] - part.from[i + 1]);
      if (d < 1e-6) { still++; continue; }
      moving++;
      for (const t of [0.25, 0.5, 0.75]) {
        const x = part.from[i] + (part.to[i] - part.from[i]) * t, y = part.from[i + 1] + (part.to[i + 1] - part.from[i + 1]) * t;
        const d0 = Math.hypot(x - part.from[i], y - part.from[i + 1]), d1 = Math.hypot(x - part.to[i], y - part.to[i + 1]);
        if (!(d0 > 0.2 * d && d1 > 0.2 * d && Math.abs(d0 + d1 - d) < 1e-9)) notBetween++;
      }
    }
    expect(notBetween).toBe(0);
    expect(moving).toBeGreaterThan(20 * still);
    for (const t of [0.1, 0.5, 0.9]) {
      const f = frameAt(tiling, { level: level + t, ...cam }, 600, 600, 120);
      // one polyline per strand and per edge: never the two end pictures laid over each other
      const seen = new Set<string>();
      for (const l of f.lines) if (l.ends) {
        const key = `${l.cluster}|${l.ends.p}`;
        expect(seen.has(key)).toBe(false);
        seen.add(key);
        expect(l.opacity).toBe(1);
      }
      expect(f.t).toBeCloseTo(t, 12);
      for (const l of f.lines) if (!l.ends) expect(l.opacity).toBe(1 - f.t);
      for (const e of f.inner) expect(e.opacity).toBe(1 - f.t);
      // what is drawn at t is the t = 0 list, moved
      const visible = new Set(f.outline.map((o) => o.cluster));
      const before = { outline: f0.outline.filter((o) => visible.has(o.cluster)).length, strands: f0.lines.filter((l) => l.ends && visible.has(l.cluster)).length };
      const now = counts(f);
      expect(now.outline).toBeGreaterThanOrEqual(before.outline);
      expect(now.outline % 6).toBe(0);
    }
  });
});

describe('edge cases', () => {
  it('U-turns are loops standing on one side, inside the hexagon', () => {
    let uTurns = 0;
    for (const c of cases) {
      const hi = states(c.rule, c.combo, c.level + 1)[c.level + 1];
      for (const cl of c.clusters) for (const s of cl.strands) {
        const a = endOf(hi, cl.type, s.ends!.p), b = endOf(hi, cl.type, s.ends!.q);
        if (a.j !== b.j) continue;
        uTurns++;
        const poly = outlineAt(cl, 1);
        let deepest = 0;
        for (let i = 2; i < s.to.length - 2; i += 2) {
          expect(inside(poly, s.to[i], s.to[i + 1])).toBe(true);
          deepest = Math.max(deepest, distanceToOutline(poly, s.to[i], s.to[i + 1]));
        }
        const chord = Math.hypot(s.to[0] - s.to[s.to.length - 2], s.to[1] - s.to[s.to.length - 1]);
        // a half circle on its chord
        expect(deepest).toBeGreaterThan(0.45 * chord);
        expect(deepest).toBeLessThan(0.55 * chord);
      }
    }
    expect(uTurns).toBeGreaterThan(10);
  });

  it('an edge with no crossings spreads its child corners evenly; with crossings, each corner sits between the crossings either side', () => {
    let empty = 0, mixed = 0;
    for (const c of cases) for (const cl of c.clusters) for (let J = 0; J < 6; J++) {
      const a = at(cl, cl.corners[J], 1), b = at(cl, cl.corners[(J + 1) % 6], 1);
      const u = (v: number): number => {
        const p = at(cl, v, 1);
        return ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2);
      };
      const side = cl.sides[J];
      if (cl.crossings[J].length === 0) {
        if (side.length < 3) continue;
        side.forEach((v, i) => expect(u(v)).toBeCloseTo(i / (side.length - 1), 9));
        empty++;
      } else {
        const n = cl.crossings[J].length;
        cl.crossings[J].forEach((v, k) => expect(u(v)).toBeCloseTo((k + 1) / (n + 1), 9));
        mixed++;
      }
    }
    expect(empty).toBeGreaterThan(10);
    expect(mixed).toBeGreaterThan(10);
  });

  it('tiles with one chord and with two both appear at level 0', () => {
    const base = states(LINE_RULE, LINE_COMBO, 1)[0];
    const chords = new Set(HEX_TYPES.map((t: HexType) => base[t].mate.length / 2));
    expect(chords.has(1)).toBe(true);
    expect(chords.has(2)).toBe(true);
  });

  it('circuits closed inside a supertile are carried by the mesh and named by the level they close at', () => {
    const c = cases.find((x) => x.combo === '020000000' && x.level === 1)!;
    let loops = 0;
    for (const cl of c.clusters) {
      loops += cl.loops.length;
      for (const loop of cl.loops) {
        const piece = loop.pieces[0];
        const child = childOf(c.tiling.chain, c.level + 1, cl.node, piece.slot)!;
        const id = strandId(c.tiling.chain, c.tiling.borders, c.level, child, piece.p);
        expect(id.closed).toBe(true);
        expect(id.level).toBe(c.level + 1);
        // carried by the mesh: inside the outline at every t
        for (const t of [0, 0.5, 1]) {
          const poly = outlineAt(cl, t);
          for (let i = 0; i < loop.from.length; i += 2) {
            const x = loop.from[i] + (loop.to[i] - loop.from[i]) * t, y = loop.from[i + 1] + (loop.to[i + 1] - loop.from[i + 1]) * t;
            expect(inside(poly, x, y) || distanceToOutline(poly, x, y) < TOL).toBe(true);
          }
        }
      }
    }
    expect(loops).toBeGreaterThan(0);
  });

  it('a strand that never closes is reported open, however far the climb', () => {
    const tiling = new MetaTiling(seededChain('Delta', 11), new Borders(LINE_RULE, LINE_COMBO));
    const cl = tiling.morph(3).near(0, 0, 3)[0];
    const id = strandId(tiling.chain, tiling.borders, 4, cl.node, cl.strands[0].ends!.p, 40);
    expect(id.closed).toBe(false);
    expect(id.level).toBe(44);
  });

  it('the patch is what was asked for: clusters are built on demand and kept', () => {
    const tiling = new MetaTiling(seededChain('Delta', 5), new Borders(RULE, COMBOS[0]));
    const m = tiling.morph(1);
    const a = m.near(0, 0, 4), b = m.near(20, 5, 4), again = m.near(0, 0, 4);
    expect(a.length).toBeGreaterThan(0);
    expect(b.length).toBeGreaterThan(0);
    expect(again.map((x) => x.key)).toEqual(a.map((x) => x.key));
    expect(again[0]).toBe(a[0]);
    expect(new Set([...a, ...b].map((x) => x.key)).size).toBe(a.length + b.length);
  });
});
