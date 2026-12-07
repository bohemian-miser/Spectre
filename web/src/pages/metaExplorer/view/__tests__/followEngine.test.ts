import { describe, expect, it } from 'vitest';
import { LINE_COMBO, LINE_RULE } from '../../line';
import { MetaEngine } from '../engine';
import { Follower, trailSegment } from '../followEngine';
import { sampleSegment } from '../sample';

const W = 1000, H = 700;
const SLOW = 120_000;
const mix = (a: number, b: number, t: number): number => a * (1 - t) + b * t;

function setup(rule: readonly number[], combo: string, L: number) {
  const engine = new MetaEngine({ rule, combo, unit: 150 });
  const placed = engine.around(L, engine.camera(L, { x: 0, y: 0 }), W, H);
  const instances = new Map(placed.map((p) => [p.key, engine.instance(L, p)]));
  /** Every strand segment the page draws at this level, at time t: ax, ay, bx, by. */
  const drawn = (t: number): [number, number, number, number][] => {
    const out: [number, number, number, number][] = [];
    for (const p of placed) {
      const mesh = engine.mesh(L, p.node.type), inst = instances.get(p.key)!;
      for (let s = mesh.strands.start; s < mesh.strands.start + mesh.strands.count; s++) out.push(sampleSegment(mesh, inst, 'strand', s, t).at);
    }
    return out;
  };
  return { engine, placed, instances, drawn };
}

function distToSegment(px: number, py: number, s: readonly number[]): number {
  const dx = s[2] - s[0], dy = s[3] - s[1], len = dx * dx + dy * dy;
  const u = len > 0 ? Math.max(0, Math.min(1, ((px - s[0]) * dx + (py - s[1]) * dy) / len)) : 0;
  return Math.hypot(px - s[0] - u * dx, py - s[1] - u * dy);
}

describe.each([
  ['the infinite line', LINE_RULE, LINE_COMBO],
  ['023468 · 110000001', [0, 2, 3, 4, 6, 8], '110000001'],
] as const)('the trail the page draws on %s', (_name, rule, combo) => {
  it.each([0, 1, 2])('level %d: every trail segment lies on a strand segment the page draws, from the click to the head', (L) => {
    const { engine, placed, instances, drawn } = setup(rule, combo, L);
    const follower = new Follower(engine);
    // click the middle supertile's first strand, 0.3 of the way along its second segment
    const p = placed.find((q) => q.node.up.length === 0)!;
    const mesh = engine.mesh(L, p.node.type);
    expect(follower.pick(L, p.key, false, 0, 1.3)).toBe(true);
    follower.walk(L, 4.6, null);
    const state = follower.level(L, placed);
    expect(state.segments).toBeGreaterThan(4);
    const click = sampleSegment(mesh, instances.get(p.key)!, 'strand', mesh.strands.start + 1, 0);
    for (const t of [0, 0.4, 1]) {
      const lines = drawn(t);
      let first: { tau: number; x: number; y: number } | null = null, last: { tau: number; x: number; y: number } | null = null;
      for (let i = 0; i < state.segments; i++) {
        const s = trailSegment(state.verts, i);
        for (const e of [0, 1]) {
          const x = mix(s.from[2 * e], s.to[2 * e], t), y = mix(s.from[2 * e + 1], s.to[2 * e + 1], t);
          let best = Infinity;
          for (const l of lines) { best = Math.min(best, distToSegment(x, y, l)); if (best < 1e-4) break; }
          expect(best).toBeLessThan(1e-4);
          if (!first || s.tau[e] < first.tau) first = { tau: s.tau[e], x, y };
          if (!last || s.tau[e] > last.tau) last = { tau: s.tau[e], x, y };
        }
      }
      // it starts under the click
      const cx = mix(mix(click.from[0], click.from[2], 0.3), mix(click.to[0], click.to[2], 0.3), t);
      const cy = mix(mix(click.from[1], click.from[3], 0.3), mix(click.to[1], click.to[3], 0.3), t);
      expect(Math.hypot(first!.x - cx, first!.y - cy)).toBeLessThan(1e-4);
      // and ends at the head the camera follows
      expect(state.head).not.toBeNull();
      expect(Math.hypot(last!.x - mix(state.head!.from.x, state.head!.to.x, t), last!.y - mix(state.head!.from.y, state.head!.to.y, t))).toBeLessThan(1e-4);
    }
    // 4.6 lines on from somewhere on the clicked line
    expect([4, 5]).toContain(follower.state().lines);
    expect(follower.state().tau[1]).toBeGreaterThan(follower.state().tau[0]);
  }, SLOW);

  it('the walk leaves by the end of the clicked line nearer the click', () => {
    const { engine, placed } = setup(rule, combo, 0);
    const p = placed.find((q) => q.node.up.length === 0)!;
    const mesh = engine.mesh(0, p.node.type);
    const points = mesh.piece.slice(mesh.strands.start, mesh.strands.start + mesh.strands.count);
    // the first child line of the first strand: its segments are those of piece 0 before the piece changes
    let n = 0;
    while (n < points.length && points[n] === 0) n++;
    const heads: number[][] = [];
    for (const f of [0.2 * n, 0.8 * n]) {
      const follower = new Follower(engine);
      follower.pick(0, p.key, false, 0, f);
      follower.walk(0, 0.1, null);
      const h = follower.level(0, placed).head!;
      heads.push([h.from.x, h.from.y]);
    }
    // the two walks set off in opposite directions along the same line
    const a = sampleSegment(mesh, engine.instance(0, p), 'strand', mesh.strands.start, 0).from, b = sampleSegment(mesh, engine.instance(0, p), 'strand', mesh.strands.start + n - 1, 0).from;
    const toStart = (h: number[]): number => Math.hypot(h[0] - a[0], h[1] - a[1]), toEnd = (h: number[]): number => Math.hypot(h[0] - b[2], h[1] - b[3]);
    expect(toStart(heads[0])).toBeLessThan(toEnd(heads[0]));
    expect(toEnd(heads[1])).toBeLessThan(toStart(heads[1]));
  }, SLOW);

  it('nothing is picked or walked for a supertile the layout does not hold', () => {
    const { engine, placed } = setup(rule, combo, 0);
    const follower = new Follower(engine);
    expect(follower.pick(0, 'no such key', false, 0, 0)).toBe(false);
    follower.walk(0, 3, null);
    expect(follower.state().lines).toBe(0);
    expect(follower.level(0, placed).segments).toBe(0);
  }, SLOW);
});
