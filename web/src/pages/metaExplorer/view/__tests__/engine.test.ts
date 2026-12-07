import { describe, expect, it } from 'vitest';
import { HEX_TYPES } from '../../../../core';
import { linkOf, nodeKey, parentOf } from '../../address';
import { LINE_COMBO, LINE_RULE } from '../../line';
import { linePoint } from '../../curves';
import { frameAt, type Camera } from '../../scene';
import { SCALE } from '../../shape';
import { MetaTiling } from '../../tiling';
import { MetaEngine, type Instance, type PackedMesh } from '../engine';
import { localCluster } from '../local';
import { sampleSegment } from '../sample';
import { resolveTrack } from '../track';

const UNIT = 150;
const RULE = [0, 2, 3, 4, 6, 8];
const W = 1000, H = 700;

/** The polylines of one line of a mesh under an instance, at time t: x, y per point. */
function lineAt(mesh: PackedMesh, inst: Instance, kind: 'strand' | 'loop', line: number, t: number): number[] {
  const r = kind === 'strand' ? mesh.strands : mesh.loops;
  const out: number[] = [];
  for (let s = r.start; s < r.start + r.count; s++) {
    const g = sampleSegment(mesh, inst, kind, s, t);
    if (g.line !== line) continue;
    if (out.length === 0) out.push(g.at[0], g.at[1]);
    out.push(g.at[2], g.at[3]);
  }
  return out;
}

const SLOW = 120_000;

describe('what the page draws is the module\'s frame', () => {
  it.each([[0, 0.3], [1, 0.5], [2, 0.85], [2, 0]])('level %d, t = %d: every line and edge, to float precision', (L, t) => {
    const engine = new MetaEngine({ rule: RULE, combo: '110000001', unit: UNIT, samples: 6 });
    const cam: Camera = { level: L + t, x: 0.8, y: -0.4 };
    const frame = frameAt(new MetaTiling(engine.chain, engine.borders, 6), cam, W, H, UNIT);
    const placed = new Map(engine.around(L, cam, W, H).map((p) => [p.key, p]));
    let worst = 0, lines = 0;
    const strandAt = new Map<string, number>();
    for (const l of frame.lines) {
      const p = placed.get(l.cluster);
      expect(p, `cluster ${l.cluster} of the frame is placed`).toBeDefined();
      const inst = engine.instance(L, p!), mesh = engine.mesh(L, p!.node.type);
      const n = strandAt.get(l.cluster) ?? 0;
      if (l.ends) strandAt.set(l.cluster, n + 1);
      const mine = l.ends ? lineAt(mesh, inst, 'strand', n, t) : lineAt(mesh, inst, 'loop', mesh.strandCount + l.circuit, t);
      expect(mine.length).toBe(l.xy.length);
      for (let i = 0; i < mine.length; i += 2) worst = Math.max(worst, Math.hypot(mine[i] - cam.x - l.xy[i], mine[i + 1] - cam.y - l.xy[i + 1]));
      lines++;
    }
    expect(lines).toBeGreaterThan(50);
    // edges: every outline polyline of the frame is the mesh's outline range, in order
    const edgeAt = new Map<string, number>();
    for (const e of frame.outline) {
      const p = placed.get(e.cluster)!;
      const inst = engine.instance(L, p), mesh = engine.mesh(L, p.node.type);
      let s = edgeAt.get(e.cluster) ?? mesh.outline.start;
      for (let i = 0; i + 2 < e.xy.length; i += 2, s++) {
        const g = sampleSegment(mesh, inst, 'outline', s, t);
        worst = Math.max(worst, Math.hypot(g.at[0] - cam.x - e.xy[i], g.at[1] - cam.y - e.xy[i + 1]), Math.hypot(g.at[2] - cam.x - e.xy[i + 2], g.at[3] - cam.y - e.xy[i + 3]));
      }
      edgeAt.set(e.cluster, s);
    }
    expect(worst).toBeLessThan(2e-5);
  }, SLOW);

  it('two supertiles that share an edge draw it at the same place, at every t', () => {
    const engine = new MetaEngine({ rule: RULE, combo: '110000001', unit: UNIT, samples: 6 });
    const cam: Camera = { level: 2, x: 0, y: 0 };
    const placed = engine.around(2, cam, W, H);
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const seen = new Map<string, number>();
      for (const p of placed) {
        const inst = engine.instance(2, p), mesh = engine.mesh(2, p.node.type);
        for (let s = mesh.outline.start; s < mesh.outline.start + mesh.outline.count; s++) {
          const g = sampleSegment(mesh, inst, 'outline', s, t);
          for (const [x, y] of [[g.at[0], g.at[1]], [g.at[2], g.at[3]]]) {
            const k = `${Math.round(x * 2e3)},${Math.round(y * 2e3)}`;
            seen.set(k, (seen.get(k) ?? 0) + 1);
          }
        }
      }
      // each outline point is an end of two segments per supertile, and is on two or three supertiles
      const counts = [...seen.values()];
      const lone = counts.filter((c) => c < 4).length;
      // only the rim of the patch has points seen by one supertile
      expect(lone / counts.length).toBeLessThan(0.25);
      expect(counts.filter((c) => c >= 4).length).toBeGreaterThan(500);
    }
  }, SLOW);
});

describe('the camera on the page is the module\'s camera', () => {
  it('inside a level the track gives resolve() bit for bit, and zooming out and back returns', () => {
    const engine = new MetaEngine({ rule: LINE_RULE, combo: LINE_COMBO, unit: UNIT, samples: 6 });
    expect(engine.reanchor(0, { x: 0, y: 0 }, { x: 130, y: -75 })).toBe(true);
    const offset = { x: 130, y: -75 };
    const out: Camera[] = [];
    const levels: number[] = [];
    for (let k = 0; k <= 40; k++) levels.push(k * 0.37);
    for (const level of levels) {
      engine.setLevel(Math.floor(level));
      const track = engine.tracks().entries.find((e) => e.level === Math.floor(level))!;
      const cam = resolveTrack(track, level, offset, UNIT);
      const want = engine.camera(level, offset);
      expect(cam.x).toBe(want.x);
      expect(cam.y).toBe(want.y);
      out.push(cam);
      // the tracks either side are there before the camera gets to them
      expect(engine.tracks().entries.map((e) => e.level)).toEqual([Math.floor(level) - 1, Math.floor(level), Math.floor(level) + 1].filter((l) => l >= 0));
    }
    for (let k = levels.length - 1; k >= 0; k--) {
      engine.setLevel(Math.floor(levels[k]));
      const track = engine.tracks().entries.find((e) => e.level === Math.floor(levels[k]))!;
      expect(resolveTrack(track, levels[k], offset, UNIT)).toEqual(out[k]);
    }
  }, SLOW);

  it('nothing moves on screen at a level switch, wherever the anchor is', () => {
    for (const [rule, combo] of [[RULE, '110000001'], [LINE_RULE, LINE_COMBO]] as const) {
      const engine = new MetaEngine({ rule, combo, unit: UNIT, samples: 6 });
      const anchor = { x: -200, y: 90 };
      expect(engine.reanchor(0.5, { x: 0, y: 0 }, anchor)).toBe(true);
      for (let L = 0; L < 4; L++) {
        engine.setLevel(L);
        const tracks = engine.tracks().entries;
        const a = tracks.find((e) => e.level === L)!, b = tracks.find((e) => e.level === L + 1)!;
        // the frames are turned against each other; were the view not turned too, the picture would jump
        expect(Math.abs(Math.sin(b.turn - a.turn))).toBeGreaterThan(0.05);
        const end = resolveTrack(a, L + 1 - 1e-12, anchor, UNIT), start = resolveTrack(b, L + 1, anchor, UNIT);
        const back = engine.tiling.morph(L).back;
        const screen = (turn: number, cam: Camera, scale: number, x: number, y: number): [number, number] => {
          const dx = (x - cam.x) * scale, dy = (y - cam.y) * scale;
          return [Math.cos(turn) * dx - Math.sin(turn) * dy, Math.sin(turn) * dx + Math.cos(turn) * dy];
        };
        for (const [x, y] of [[0, 0], [3.2, -1.1], [-7, 4.5], [a.q.x, a.q.y]]) {
          const before = screen(a.turn, end, UNIT / SCALE, x, y);
          const after = screen(b.turn, start, UNIT, back.re * x - back.im * y + back.cx, back.im * x + back.re * y + back.cy);
          expect(Math.hypot(before[0] - after[0], before[1] - after[1])).toBeLessThan(1e-6);
        }
        // and the anchor is where it was put
        const at = screen(a.turn, end, UNIT / SCALE, a.q.x, a.q.y);
        expect(Math.hypot(at[0] - anchor.x, at[1] - anchor.y)).toBeLessThan(1e-6);
      }
    }
  }, SLOW);
});

describe('a whole level is the plain metatile view', () => {
  it.each([['the line', LINE_RULE, LINE_COMBO, [0, 1, 2, 3, 6]], ['023468 · 110000001', RULE, '110000001', [0, 1, 2]]] as const)('%s: at t = 0 every drawn line lies on a line of a level-L metatile, and every metatile line is drawn', (_n, rule, combo, levels) => {
    const engine = new MetaEngine({ rule, combo, unit: UNIT, samples: 24 });
    for (const L of levels) {
      engine.setLevel(L);
      // the level-L metatiles, each line sampled closely
      const cellOf = (x: number, y: number): string => `${Math.round(x * 50)},${Math.round(y * 50)}`;
      const view = new Set<string>();
      const pt = [0, 0];
      const tiles = engine.tiling.tiles(L, 0, 0, 9);
      let metaLines = 0;
      for (const m of tiles) for (const l of m.lines) {
        metaLines++;
        for (let k = 0; k <= 400; k++) { linePoint(l.shape, k / 400, pt, 0); view.add(cellOf(pt[0], pt[1])); }
      }
      const near = (set: Set<string>, x: number, y: number): boolean => {
        const cx = Math.round(x * 50), cy = Math.round(y * 50);
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if (set.has(`${cx + dx},${cy + dy}`)) return true;
        return false;
      };
      // what is drawn at t = 0
      const drawn = new Set<string>();
      let points = 0, off = 0, pieces = 0;
      for (const p of engine.around(L, { level: L, x: 0, y: 0 }, 1400, 900)) {
        const inst = engine.instance(L, p), mesh = engine.mesh(L, p.node.type);
        for (const kind of ['strand', 'loop'] as const) {
          const r = kind === 'strand' ? mesh.strands : mesh.loops;
          for (let i = r.start; i < r.start + r.count; i++) {
            const g = sampleSegment(mesh, inst, kind, i, 0);
            for (let k = 0; k <= 4; k++) drawn.add(cellOf(g.at[0] + ((g.at[2] - g.at[0]) * k) / 4, g.at[1] + ((g.at[3] - g.at[1]) * k) / 4));
            if (Math.hypot(g.at[0], g.at[1]) > 6) continue;
            points++;
            if (!near(view, g.at[0], g.at[1])) off++;
          }
        }
        pieces += localCluster(engine.borders, L, p.node.type, 2).strands.reduce((n, st) => n + st.pieces.length, 0);
      }
      expect(points).toBeGreaterThan(1000);
      expect(off).toBe(0);
      // every metatile line, near the middle, is under something drawn
      let missing = 0, looked = 0;
      for (const m of tiles) for (const l of m.lines) for (let k = 0; k <= 40; k++) {
        linePoint(l.shape, k / 40, pt, 0);
        if (Math.hypot(pt[0], pt[1]) > 5) continue;
        looked++;
        if (!near(drawn, pt[0], pt[1])) missing++;
      }
      expect(looked).toBeGreaterThan(500);
      expect(missing).toBe(0);
      expect(metaLines).toBeGreaterThan(20);
      expect(pieces).toBeGreaterThan(metaLines);
    }
  }, SLOW);
});

describe('straight lines', () => {
  it.each([['the line', LINE_RULE, LINE_COMBO], ['023468 · 110000001', RULE, '110000001']] as const)('%s: one segment a child line, the straight metatile view at t = 0, and each strand on one straight segment at t = 1', (_n, rule, combo) => {
    const engine = new MetaEngine({ rule, combo, unit: UNIT, straight: true });
    const tiling = new MetaTiling(engine.chain, engine.borders, 1, true);
    for (const L of [0, 1, 2]) {
      engine.setLevel(L);
      // the straight metatile view of this level: each line's two ends
      const key = (x: number, y: number): string => `${Math.round(x * 1e4)},${Math.round(y * 1e4)}`;
      const lines = new Set<string>();
      for (const m of tiling.tiles(L, 0, 0, 12)) for (const l of m.lines) {
        expect(l.shape.c[0]).toBeCloseTo(l.shape.px + (l.shape.qx - l.shape.px) / 3, 12);
        const a = key(l.shape.px, l.shape.py), b = key(l.shape.qx, l.shape.qy);
        lines.add(`${a}|${b}`); lines.add(`${b}|${a}`);
      }
      let pieces = 0, offLine = 0, notMetatile = 0, bent = 0, strands = 0;
      for (const p of engine.around(L, { level: L, x: 0, y: 0 }, 900, 600)) {
        const inst = engine.instance(L, p), mesh = engine.mesh(L, p.node.type);
        const byLine = new Map<number, ReturnType<typeof sampleSegment>[]>();
        for (let i = mesh.strands.start; i < mesh.strands.start + mesh.strands.count; i++) {
          const g = sampleSegment(mesh, inst, 'strand', i, 0.5);
          const list = byLine.get(g.line);
          if (list) list.push(g); else byLine.set(g.line, [g]);
        }
        for (const segs of byLine.values()) {
          strands++;
          // one segment a child line
          expect(new Set(segs.map((g) => g.piece)).size).toBe(segs.length);
          pieces += segs.length;
          const first = segs[0], last = segs[segs.length - 1];
          for (const g of segs) {
            // t = 0: the child's straight line, end to end
            if (Math.hypot(g.from[0], g.from[1]) < 8 && !lines.has(`${key(g.from[0], g.from[1])}|${key(g.from[2], g.from[3])}`)) notMetatile++;
            // t = 1: on the segment between the strand's two ends
            const ax = first.to[0], ay = first.to[1], bx = last.to[2], by = last.to[3], len = Math.hypot(bx - ax, by - ay) || 1;
            for (const [x, y] of [[g.to[0], g.to[1]], [g.to[2], g.to[3]]]) if (Math.abs((x - ax) * (by - ay) - (y - ay) * (bx - ax)) / len > 1e-5) offLine++;
            // in between each piece is its two ends, so it is straight; and consecutive pieces at t = 1 run the same way
            if ((g.to[2] - g.to[0]) * (bx - ax) + (g.to[3] - g.to[1]) * (by - ay) < -1e-9) bent++;
          }
        }
      }
      expect(strands).toBeGreaterThan(50);
      expect(pieces).toBeGreaterThanOrEqual(strands);
      expect(notMetatile).toBe(0);
      expect(offLine).toBe(0);
      expect(bent).toBe(0);
    }
  }, SLOW);

  it('the straight picture is the module\'s straight frame', () => {
    const engine = new MetaEngine({ rule: RULE, combo: '110000001', unit: UNIT, straight: true });
    const cam: Camera = { level: 1.4, x: 0.3, y: 0.2 };
    const frame = frameAt(new MetaTiling(engine.chain, engine.borders, 1, true), cam, W, H, UNIT);
    const placed = new Map(engine.around(1, cam, W, H).map((p) => [p.key, p]));
    let worst = 0, lines = 0;
    const nth = new Map<string, number>();
    for (const l of frame.lines) {
      if (!l.ends) continue;
      const p = placed.get(l.cluster)!;
      const n = nth.get(l.cluster) ?? 0;
      nth.set(l.cluster, n + 1);
      const mine = lineAt(engine.mesh(1, p.node.type), engine.instance(1, p), 'strand', n, 0.4);
      expect(mine.length).toBe(l.xy.length);
      for (let i = 0; i < mine.length; i += 2) worst = Math.max(worst, Math.hypot(mine[i] - cam.x - l.xy[i], mine[i + 1] - cam.y - l.xy[i + 1]));
      lines++;
    }
    expect(lines).toBeGreaterThan(50);
    expect(worst).toBeLessThan(2e-5);
  }, SLOW);

  it('changing the style rebuilds the meshes, and only then', () => {
    const engine = new MetaEngine({ rule: LINE_RULE, combo: LINE_COMBO, unit: UNIT });
    const curved = engine.mesh(1, 'Delta').index.length;
    expect(engine.setStraight(false)).toBe(false);
    expect(engine.setStraight(true)).toBe(true);
    expect(engine.mesh(1, 'Delta').index.length).toBeLessThan(curved / 4);
    // a larger picture does not change straight lines
    expect(engine.setSize(UNIT * 3)).toBe(true);
    const large = engine.mesh(1, 'Delta').index.length;
    expect(large).toBeLessThan(curved / 4);
    expect(engine.setStraight(false)).toBe(true);
    expect(engine.mesh(1, 'Delta').index.length).toBeGreaterThan(curved);
  });
});


describe('limits', () => {
  it('the line is drawn at any level, at full resolution', () => {
    const engine = new MetaEngine({ rule: LINE_RULE, combo: LINE_COMBO, unit: UNIT });
    for (const L of [0, 1, 9, 30]) {
      engine.setLevel(L);
      expect(engine.tracks().entries.map((e) => e.level)).toEqual([L - 1, L, L + 1].filter((l) => l >= 0));
      expect(engine.climbAt(L)).toBe(6);
    }
  }, SLOW);

  it('the cache lists the tiles and one metatile per type and level built', () => {
    const engine = new MetaEngine({ rule: LINE_RULE, combo: LINE_COMBO, unit: UNIT, samples: 6 });
    for (let L = 0; L <= 7; L++) for (const T of HEX_TYPES) engine.mesh(L, T);
    expect(engine.takeCacheChange()).toBe(true);
    expect(engine.takeCacheChange()).toBe(false);
    const cached = engine.cached();
    // level 0 is the tiles; levels 1 to 8 are what the eight morphs built end as
    expect(cached.length).toBe(9 * HEX_TYPES.length);
    for (const c of cached) {
      expect(c.key).toBe(c.level === 0 ? `tile.${c.type}` : `${c.level - 1}.${c.type}`);
      expect(c.lines.length / 4).toBe(c.perEdge.reduce((a, b) => a + b, 0) / 2);
    }
  });

  it('every line of the line is open, at every level', () => {
    const engine = new MetaEngine({ rule: LINE_RULE, combo: LINE_COMBO, unit: UNIT, samples: 6 });
    for (const L of [0, 1, 2, 7, 12]) {
      engine.setLevel(L);
      const cam = engine.camera(L, { x: 0, y: 0 });
      const placed = engine.around(L, cam, W, H);
      expect(placed.length).toBeGreaterThan(30);
      expect(placed.length).toBeLessThan(160);
      for (const p of placed) {
        const inst = engine.instance(L, p), mesh = engine.mesh(L, p.node.type);
        expect(mesh.loopCount).toBe(0);
        expect(mesh.loops.count).toBe(0);
        expect(inst.open).toBe(mesh.strandCount);
      }
    }
  }, SLOW);

  it('023468 is never refused: where its borders grow the curves get coarser and strands are followed less far', () => {
    const engine = new MetaEngine({ rule: RULE, combo: '110000001', unit: UNIT });
    const perLine: number[] = [], climbs: number[] = [], segments: number[] = [];
    for (let L = 0; L <= 4; L++) {
      engine.setLevel(L);
      const tr = engine.tracks();
      // the level above is always offered
      expect(tr.entries.map((e) => e.level)).toEqual([L - 1, L, L + 1].filter((l) => l >= 0));
      expect(tr.openAt).toBe(L + 1 + engine.climbAt(L));
      climbs.push(engine.climbAt(L));
      const mesh = engine.mesh(L, 'Delta');
      segments.push(mesh.index.length / 6);
      // segments per child line: the lines get shorter as the borders fill up, and need fewer
      let pieces = 0;
      for (let i = mesh.strands.start; i < mesh.strands.start + mesh.strands.count; i++) {
        if (i === mesh.strands.start || mesh.piece[i] !== mesh.piece[i - 1] || mesh.verts[i * 4 * 11 + 10] !== mesh.verts[(i - 1) * 4 * 11 + 10]) pieces++;
      }
      perLine.push(mesh.strands.count / pieces);
    }
    expect(perLine[0]).toBeGreaterThan(8);
    expect(perLine[4]).toBeLessThan(perLine[0] / 2);
    expect(climbs[0]).toBe(6);
    expect(climbs[4]).toBeGreaterThanOrEqual(1);
    expect(climbs[4]).toBeLessThan(climbs[0]);
    // a mesh grows with the border, but less than the number of its lines does
    expect(segments[4] / segments[3]).toBeLessThan(engine.crossings(5) / engine.crossings(4));
    expect(engine.crossings(5)).toBeGreaterThan(1000);
  }, SLOW);
});

describe('colour', () => {
  it('a line keeps its colour across a level switch', () => {
    const engine = new MetaEngine({ rule: RULE, combo: '110000001', unit: UNIT, samples: 4 });
    for (const L of [1, 2]) {
      const cam: Camera = { level: L, x: 0, y: 0 };
      const below = engine.around(L, cam, 400, 300);
      const above = new Map(engine.around(L + 1, { level: L + 1, x: 0, y: 0 }, 2000, 2000).map((p) => [nodeKey(p.node), p]));
      let checked = 0, coloured = 0;
      for (const p of below) {
        const parent = above.get(nodeKey(parentOf(engine.chain, L + 1, p.node)));
        if (!parent) continue;
        const slot = linkOf(engine.chain, L + 1, p.node).slot;
        const mine = engine.instance(L, p), meshBelow = engine.mesh(L, p.node.type);
        const theirs = engine.instance(L + 1, parent);
        const lc = localCluster(engine.borders, L + 1, parent.node.type, 4);
        const ends = localCluster(engine.borders, L, p.node.type, 4).strands.map((s) => s.ends!);
        const all = [...lc.strands, ...lc.loops];
        for (let i = 0; i < meshBelow.strandCount; i++) {
          const j = all.findIndex((l) => l.pieces.some((pc) => pc.slot === slot && (pc.p === ends[i].p || pc.q === ends[i].p)));
          expect(j).toBeGreaterThanOrEqual(0);
          expect([...mine.colours.subarray(4 * i, 4 * i + 4)]).toEqual([...theirs.colours.subarray(4 * j, 4 * j + 4)]);
          checked++;
          if (mine.colours[4 * i + 3]) coloured++;
        }
      }
      expect(checked).toBeGreaterThan(100);
      expect(coloured).toBeGreaterThan(20);
    }
  }, SLOW);
});

describe('cost', () => {
  it('reports build times and counts', () => {
    for (const [name, rule, combo, top] of [['line', LINE_RULE, LINE_COMBO, 4], ['023468 110000001', RULE, '110000001', 4]] as const) {
      const engine = new MetaEngine({ rule, combo, unit: UNIT, samples: 8 });
      for (let L = 0; L <= top; L++) {
        let ms = 0, segs = 0;
        const t0 = performance.now();
        engine.setLevel(L);
        const tracks = engine.tracks();
        const tCam = performance.now() - t0;
        for (const T of HEX_TYPES) { const m = engine.mesh(L, T); ms += m.buildMs; segs += m.index.length / 6; }
        const t1 = performance.now();
        const placed = engine.around(L, engine.camera(L, { x: 0, y: 0 }), 1400, 900);
        let drawn = 0;
        for (const p of placed) { engine.instance(L, p); drawn += engine.mesh(L, p.node.type).index.length / 6; }
        console.log(`${name} L=${L}: 9 meshes ${ms.toFixed(0)} ms, ${segs} segments; ${placed.length} instances + colours ${(performance.now() - t1).toFixed(0)} ms; ${drawn} segments drawn; camera ${tCam.toFixed(0)} ms; crossings ${engine.crossings(L + 1)}; open at ${tracks.openAt}`);
      }
    }
    // far from the first tile
    const engine = new MetaEngine({ rule: LINE_RULE, combo: LINE_COMBO, unit: UNIT, samples: 8 });
    for (const d of [50, 100, 200, 400]) {
      const t0 = performance.now();
      const n = engine.around(1, { level: 1, x: d, y: d / 3 }, 1400, 900).length;
      console.log(`line L=1, ${d} units out: ${n} placed in ${(performance.now() - t0).toFixed(0)} ms`);
    }
  }, SLOW);
});

describe('the size the picture is drawn at', () => {
  it('a plain zoom in rebuilds the meshes with finer curves, by powers of two, and zooming out does not', () => {
    const engine = new MetaEngine({ rule: LINE_RULE, combo: LINE_COMBO, unit: UNIT });
    const own = engine.mesh(1, 'Delta').index.length;
    expect(engine.setSize(UNIT)).toBe(false);
    expect(engine.setSize(UNIT * 0.3)).toBe(false);
    expect(engine.mesh(1, 'Delta').index.length).toBe(own);
    expect(engine.setSize(UNIT * 3)).toBe(true);
    expect(engine.mesh(1, 'Delta').index.length).toBeGreaterThan(own);
    expect(engine.setSize(UNIT * 3.5)).toBe(false);
    expect(engine.setSize(UNIT)).toBe(true);
    expect(engine.mesh(1, 'Delta').index.length).toBe(own);
  });

  it('the camera and the supertiles in view follow the size given', () => {
    const engine = new MetaEngine({ rule: LINE_RULE, combo: LINE_COMBO, unit: UNIT });
    expect(engine.reanchor(1.4, { x: 0, y: 0 }, { x: 200, y: -100 }, UNIT)).toBe(true);
    const a = engine.camera(1.4, { x: 200, y: -100 }, UNIT), half = engine.camera(1.4, { x: 200, y: -100 }, UNIT / 2);
    // the anchor stays under the same point of the screen: at half the size the centre is twice as far from it
    const track = engine.tracks().entries.find((e) => e.level === 1)!;
    const at = { x: track.p.x + (track.q.x - track.p.x) * 0.4, y: track.p.y + (track.q.y - track.p.y) * 0.4 };
    expect(half.x - at.x).toBeCloseTo(2 * (a.x - at.x), 9);
    expect(half.y - at.y).toBeCloseTo(2 * (a.y - at.y), 9);
    expect(resolveTrack(track, 1.4, { x: 200, y: -100 }, UNIT / 2)).toEqual(half);
    // at half the size the view takes in about four times the area, less the margin that does not scale
    expect(engine.around(1, half, W, H, UNIT / 2).length).toBeGreaterThan(1.8 * engine.around(1, a, W, H, UNIT).length);
  });
});
