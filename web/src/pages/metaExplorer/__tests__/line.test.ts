import { describe, expect, it } from 'vitest';
import { HEX_TYPES } from '../../../core';
import { across, nodeKey, seededChain, type Chain } from '../address';
import { TERMS } from '../canonical';
import { Borders } from '../borders';
import type { MorphCluster } from '../cluster';
import { LINE_COMBO, LINE_RULE, lineChain } from '../line';
import { anchored, frameAt, resolve, zoomAnchored, type AnchoredCamera, type Frame } from '../scene';
import { SCALE } from '../shape';
import { strandId } from '../strandId';
import { MetaTiling } from '../tiling';

const TOP = 100;
const UNIT = 110, W = 420, H = 320;
const TS = [0, 0.25, 0.5, 0.75, 1];

/** Total turning of a polyline: the sum of the angles between successive segments. */
function turning(xy: ArrayLike<number>): number {
  let sum = 0;
  for (let i = 4; i < xy.length; i += 2) {
    const ax = xy[i - 2] - xy[i - 4], ay = xy[i - 1] - xy[i - 3], bx = xy[i] - xy[i - 2], by = xy[i + 1] - xy[i - 1];
    if (Math.hypot(ax, ay) < 1e-12 || Math.hypot(bx, by) < 1e-12) continue;
    sum += Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by));
  }
  return sum;
}

/** A frame as one number per array, to compare two frames exactly. */
function digest(f: Frame): string {
  const parts: string[] = [`${f.level}|${f.t}|${f.scale}|${f.outline.length}|${f.inner.length}|${f.lines.length}`];
  const fold = (xy: Float64Array): string => {
    let a = 0, b = 0;
    for (let i = 0; i < xy.length; i++) { a += xy[i] * (i + 1); b += Math.abs(xy[i]); }
    return `${xy.length}:${a}:${b}`;
  };
  for (const o of f.outline) parts.push(fold(o.xy));
  for (const l of f.lines) parts.push(`${l.opacity}:${fold(l.xy)}`);
  for (const e of f.inner) parts.push(`${e.opacity}:${fold(e.xy)}`);
  return parts.join(';');
}

const chains: [string, () => Chain][] = [
  ['a chain that repeats every two levels', lineChain],
  ['a chain with no period', () => seededChain('Delta', 2026)],
];

describe.each(chains)('infinite line on %s', (_name, makeChain) => {
  it('infinite line: continuous, no fade, only simplifies', () => {
    const chain = makeChain();
    const borders = new Borders(LINE_RULE, LINE_COMBO);
    const tiling = new MetaTiling(chain, borders, 8);
    let cam: AnchoredCamera = anchored(tiling, { level: 0, x: 0.1, y: 0.05 }, UNIT);
    const out: string[] = [];
    const sampled: number[] = [];
    let worstSingleEver = 0;
    const cost: { ms: number; clusters: number; points: number; lines: number; held: number; known: number }[] = [];

    for (let L = 0; L < TOP; L++) {
      const started = performance.now();
      // no circuits: nothing closes inside any supertile of any type at this level
      const closing = borders.circuits(L);
      for (const T of HEX_TYPES) expect(closing[T], `circuits closing in a level-${L + 1} ${T}`).toBe(0);

      const m = tiling.morph(L);
      const clusters = m.near(0, 0, 2.6 * SCALE);
      // a disc of radius 2.6 hexagon sides holds six centres when it is centred on a corner and seven or more elsewhere
      expect(clusters.length).toBeGreaterThanOrEqual(6);
      const byKey = new Map(clusters.map((c) => [c.key, c]));
      const hi = borders.state(L + 1), lo = borders.state(L);
      let points = 0, lines = 0, childLines = 0;

      const endAt = (cl: MorphCluster, pos: number, t: number): [number, number] => {
        const s = cl.strands.find((x) => x.ends!.p === pos || x.ends!.q === pos)!;
        const i = s.ends!.p === pos ? 0 : s.from.length / 2 - 1;
        return [s.from[2 * i] + (s.to[2 * i] - s.from[2 * i]) * t, s.from[2 * i + 1] + (s.to[2 * i + 1] - s.from[2 * i + 1]) * t];
      };

      let broken = 0, joins = 0, jump = 0, turnBefore = 0, turnAfter = 0, worstSingle = 0;
      for (const cl of clusters) {
        // nothing that fades: no circuit inside, and every child line is on a strand through the supertile
        expect(cl.loops.length).toBe(0);
        const used = cl.strands.reduce((a, s) => a + s.pieces.length, 0);
        const have = cl.cells.reduce((a, c) => a + lo[c.type].mate.length / 2, 0);
        expect(used).toBe(have);
        childLines += have;
        lines += cl.strands.length;
        // only simplifies: no more lines than before, each made of one child line or more
        expect(cl.strands.length).toBe(hi[cl.type].mate.length / 2);
        expect(cl.strands.length).toBeLessThanOrEqual(have);
        for (const s of cl.strands) {
          expect(s.pieces.length).toBeGreaterThanOrEqual(1);
          points += s.from.length / 2;
          const before = turning(s.from), after = turning(s.to);
          turnBefore += before; turnAfter += after;
          if (s.pieces.length === 1) worstSingle = Math.max(worstSingle, after - before);
          for (const t of TS) for (let i = 2; i < s.from.length; i += 2) {
            const dx = s.from[i] - s.from[i - 2] + (s.to[i] - s.to[i - 2] - s.from[i] + s.from[i - 2]) * t;
            const dy = s.from[i + 1] - s.from[i - 1] + (s.to[i + 1] - s.to[i - 1] - s.from[i + 1] + s.from[i - 1]) * t;
            jump = Math.max(jump, Math.hypot(dx, dy));
          }
        }
        // continuous: at each crossing of an edge the line goes on in the neighbour, from the same point
        let pos = 0;
        for (let J = 0; J < 6; J++) {
          const n = hi[cl.type].perEdge[J];
          const nb = across(chain, L + 1, cl.node, J)!;
          const other = byKey.get(nodeKey(nb.node));
          for (let k = 0; k < n; k++, pos++) {
            if (!other) continue;
            let theirs = n - 1 - k;
            for (let e = 0; e < nb.edge; e++) theirs += hi[other.type].perEdge[e];
            for (const t of TS) {
              const a = endAt(cl, pos, t), b = endAt(other, theirs, t);
              if (!(Object.is(a[0], b[0]) && Object.is(a[1], b[1]))) broken++;
            }
            joins++;
          }
        }
        // and it is the one strand: it never closes, however far up it is followed
        const id = strandId(chain, borders, L + 1, cl.node, cl.strands[0].ends!.p, 12);
        expect(id.closed).toBe(false);
      }
      expect(broken).toBe(0);
      expect(joins).toBeGreaterThan(10);
      expect(jump).toBeLessThan(1.2);
      expect(lines).toBeLessThan(childLines);
      // the lines in view turn less in all after the morph than before
      expect(turnAfter).toBeLessThan(turnBefore);
      // A line of one piece stays one piece, so it does not get fewer segments, and it can bend more:
      // a child crossed between opposite edges can stand for a supertile crossed between edges two apart.
      // That is one more sixth of a turn at most.
      expect(worstSingle).toBeLessThan(Math.PI / 3 + 0.01);
      worstSingleEver = Math.max(worstSingleEver, worstSingle);

      // the frames on the way out, and that nothing in them fades
      for (const t of [0, 0.5]) {
        cam = zoomAnchored(tiling, cam, L + t);
        const frame = frameAt(tiling, resolve(tiling, cam, UNIT), W, H, UNIT);
        for (const l of frame.lines) expect(l.opacity).toBe(1);
        expect(frame.lines.every((l) => l.ends !== null)).toBe(true);
        out.push(digest(frame));
        sampled.push(L + t);
      }

      tiling.keep(L - 1, L + 1);
      cost.push({ ms: performance.now() - started, clusters: clusters.length, points, lines, held: tiling.held(), known: chain.known() });
    }

    expect(worstSingleEver).toBeGreaterThanOrEqual(0);

    // bounded per level: the same work at level 100 as at level 2
    const low = cost.slice(2, 12), high = cost.slice(TOP - 10);
    const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(Math.max(...high.map((c) => c.clusters))).toBeLessThanOrEqual(Math.max(...low.map((c) => c.clusters)) + 2);
    expect(mean(high.map((c) => c.points))).toBeLessThan(1.5 * mean(low.map((c) => c.points)));
    expect(mean(high.map((c) => c.ms))).toBeLessThan(3 * mean(low.map((c) => c.ms)) + 20);
    for (const c of cost) expect(c.held).toBeLessThanOrEqual(4);
    // the chain is read a bounded way above the view, and the borders are two sets repeating
    // (the similarity between two levels reads TERMS links: canonical.ts)
    for (let L = 0; L < TOP; L++) expect(cost[L].known).toBeLessThanOrEqual(L + TERMS + 4);
    expect(borders.distinctCount()).toBeLessThanOrEqual(3);
    // coordinates stay small in every frame
    for (const cl of tiling.morph(TOP - 1).near(0, 0, 2.6 * SCALE)) for (let i = 0; i < cl.from.length; i++) expect(Math.abs(cl.from[i]) + Math.abs(cl.to[i])).toBeLessThan(60);

    // zooming in reverses it exactly: the same levels on the way back give the same frames
    let differ = 0;
    for (let i = sampled.length - 1; i >= 0; i--) {
      cam = zoomAnchored(tiling, cam, sampled[i]);
      const frame = frameAt(tiling, resolve(tiling, cam, UNIT), W, H, UNIT);
      if (digest(frame) !== out[i]) differ++;
      tiling.keep(Math.floor(sampled[i]) - 1, Math.floor(sampled[i]) + 1);
    }
    expect(differ).toBe(0);
    expect(cam.level).toBe(0);
  }, 300000);
});
