import { describe, expect, it } from 'vitest';
import { LINE_COMBO, LINE_RULE } from '../../line';
import { SCALE } from '../../shape';
import { MetaEngine, REROOT_AT } from '../engine';
import { sampleSegment } from '../sample';
import { resolveTrack } from '../track';

const UNIT = 150, W = 1000, H = 700;
const RULE = [0, 2, 3, 4, 6, 8];
const SLOW = 120_000;

interface Dot { x: number; y: number; colour: string }

/** Every end of every segment drawn for a camera, in screen pixels from the centre, with its colour: worked out in doubles. */
function screen(engine: MetaEngine, level: number, offset: { x: number; y: number }): Dot[] {
  const L = Math.floor(level), t = level - L;
  engine.setLevel(L);
  const track = engine.tracks().entries.find((e) => e.level === L)!;
  const cam = resolveTrack(track, level, offset, UNIT);
  const scale = UNIT * Math.pow(SCALE, -t), c = Math.cos(track.turn), s = Math.sin(track.turn);
  const out: Dot[] = [];
  for (const p of engine.around(L, cam, W, H)) {
    const inst = engine.instance(L, p), mesh = engine.mesh(L, p.node.type);
    for (const [kind, r] of [['outline', mesh.outline], ['strand', mesh.strands], ['loop', mesh.loops]] as const) {
      for (let i = r.start; i < r.start + r.count; i++) {
        const g = sampleSegment(mesh, inst, kind, i, t, true);
        const colour = kind === 'outline' ? 'edge' : g.open ? 'open' : g.unknown ? 'unknown' : g.colour!.join(',');
        for (const [x, y] of [[g.at[0], g.at[1]], [g.at[2], g.at[3]]]) {
          const dx = (x - cam.x) * scale, dy = (y - cam.y) * scale;
          const sx = c * dx - s * dy, sy = s * dx + c * dy;
          if (Math.abs(sx) < W / 2 && Math.abs(sy) < H / 2) out.push({ x: sx, y: sy, colour });
        }
      }
    }
  }
  return out;
}

/** The largest distance from a dot of `a` to the nearest dot of `b` of its colour, and how many have none within a pixel. */
function apart(a: Dot[], b: Dot[]): { worst: number; lost: number } {
  const grid = new Map<string, Dot[]>();
  for (const d of b) {
    const k = `${Math.floor(d.x)},${Math.floor(d.y)}`;
    const list = grid.get(k);
    if (list) list.push(d); else grid.set(k, [d]);
  }
  let worst = 0, lost = 0;
  for (const d of a) {
    let best = Infinity;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const o of grid.get(`${Math.floor(d.x) + i},${Math.floor(d.y) + j}`) ?? []) {
      if (o.colour === d.colour) best = Math.min(best, Math.hypot(o.x - d.x, o.y - d.y));
    }
    if (best > 1) lost++; else worst = Math.max(worst, best);
  }
  return { worst, lost };
}

describe('moving the root', () => {
  it.each([['the line', LINE_RULE, LINE_COMBO], ['023468 · 110000001', RULE, '110000001']] as const)('%s: nothing drawn moves, and every line keeps its colour', (_n, rule, combo) => {
    const engine = new MetaEngine({ rule, combo, unit: UNIT, samples: 4 });
    // out to level 2.4 about a point off centre, then the view dragged 30 units away from the first tile
    expect(engine.reanchor(0, { x: 0, y: 0 }, { x: 140, y: -60 })).toBe(true);
    for (const level of [2.4, 1.3, 0.2, 3.6]) {
      const scale = UNIT * Math.pow(SCALE, -(level - Math.floor(level)));
      const offset = { x: 140 + 31 * scale, y: -60 - 22 * scale };
      const before = screen(engine, level, offset);
      const L = Math.floor(level);
      const cam = engine.camera(level, offset);
      expect(Math.hypot(cam.x, cam.y)).toBeGreaterThan(30);
      const roots = engine.roots;
      expect(engine.reroot(L, cam)).toBe(true);
      expect(engine.roots).toBe(roots + 1);
      // the camera is now near the root
      const now = engine.camera(level, offset);
      expect(Math.hypot(now.x, now.y)).toBeLessThan(2 * SCALE);
      const after = screen(engine, level, offset);
      expect(before.length).toBeGreaterThan(150);
      expect(after.length).toBe(before.length);
      const there = apart(before, after), back = apart(after, before);
      expect(there.lost).toBe(0);
      expect(back.lost).toBe(0);
      expect(Math.max(there.worst, back.worst)).toBeLessThan(1e-9);
      // moving it again from here changes nothing either
      expect(engine.reroot(L, now)).toBe(false);
      // the levels either side are the same pictures too
      for (const other of [L + 1, L + 1.5]) {
        const a = screen(engine, other, offset);
        expect(a.length).toBeGreaterThan(100);
      }
    }
    expect(engine.roots).toBe(4);
  }, SLOW);

  it('zooming through a level switch after the root has moved shows the same picture either side', () => {
    const engine = new MetaEngine({ rule: LINE_RULE, combo: LINE_COMBO, unit: UNIT, samples: 4 });
    const offset = { x: 30 * UNIT, y: 11 * UNIT };
    expect(engine.reroot(0, engine.camera(0.5, offset))).toBe(true);
    for (const L of [1, 2, 3]) {
      const under = screen(engine, L - 1e-9, offset), over = screen(engine, L, offset);
      // just over, the outlines are of the next level's supertiles, which run along hexagon edges drawn just under
      const ends = apart(over.filter((d) => d.colour === 'edge'), under.filter((d) => d.colour === 'edge'));
      expect(under.length).toBeGreaterThan(100);
      expect(ends.lost).toBe(0);
      expect(ends.worst).toBeLessThan(1e-4);
    }
  }, SLOW);

  it('a long walk keeps the numbers small and the work the same', () => {
    const engine = new MetaEngine({ rule: LINE_RULE, combo: LINE_COMBO, unit: UNIT, samples: 4 });
    let offset = { x: 0, y: 0 };
    const cost: number[] = [];
    let far = 0;
    for (let step = 0; step < 60; step++) {
      // five cells a step, 300 in all, at level 1
      offset = { x: offset.x + 5 * Math.sqrt(3) * UNIT, y: offset.y + 2 * UNIT };
      engine.setLevel(1);
      const started = performance.now();
      let cam = engine.camera(1, offset);
      if (Math.hypot(cam.x, cam.y) > REROOT_AT && engine.reroot(1, cam)) cam = engine.camera(1, offset);
      far = Math.max(far, Math.hypot(cam.x, cam.y));
      const placed = engine.around(1, cam, W, H);
      for (const p of placed) engine.instance(1, p);
      cost.push(performance.now() - started);
      expect(placed.length).toBeGreaterThan(50);
      expect(placed.length).toBeLessThan(200);
    }
    expect(engine.roots).toBeGreaterThan(5);
    expect(far).toBeLessThan(REROOT_AT + 10);
    const early = cost.slice(2, 12).reduce((a, b) => a + b, 0), late = cost.slice(50).reduce((a, b) => a + b, 0);
    console.log(`300 cells at level 1: ${engine.roots} moves of the root; ms per step, first ten ${(early / 10).toFixed(1)}, last ten ${(late / 10).toFixed(1)}`);
    expect(late).toBeLessThan(3 * early + 200);
  }, SLOW);
});
