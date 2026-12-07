import { describe, expect, it } from 'vitest';
import { seededChain } from '../address';
import { Borders } from '../borders';
import { anchored, frameAt, fromMaterial, materialDown, materialUp, pan, panAnchored, reanchor, resolve, scaleAt, split, toMaterial, zoomAnchored, zoomTo, type Camera } from '../scene';
import { SCALE } from '../shape';
import { MetaTiling } from '../tiling';
import { COMBOS, RULE } from './helpers';

const UNIT = 140;
const tilingOf = (seed = 7): MetaTiling => new MetaTiling(seededChain('Delta', seed), new Borders(RULE, COMBOS[0]));

describe('scale', () => {
  it('a morph ends when the level-(L + 1) hexagon is as big on screen as the level-L one was when it began', () => {
    expect(scaleAt(3, UNIT)).toBe(UNIT);
    expect(scaleAt(3.5, UNIT)).toBeCloseTo(UNIT / Math.sqrt(SCALE), 12);
    // just before the next level: a level-(L + 1) side, SCALE level-L units long, is `unit` pixels
    expect(scaleAt(4 - 1e-12, UNIT) * SCALE).toBeCloseTo(UNIT, 9);
    expect(split(4)).toEqual({ L: 4, t: 0 });
    expect(split(2.25)).toEqual({ L: 2, t: 0.25 });
  });
});

describe('the interior map', () => {
  it('is one-to-one: material → picture → material returns the point, at every t', () => {
    const tiling = tilingOf();
    for (const L of [0, 1, 2]) {
      const m = tiling.morph(L);
      let worst = 0;
      for (let k = 0; k < 60; k++) {
        const x = 7 * Math.sin(k * 1.7), y = 7 * Math.cos(k * 2.9);
        for (const t of [0.1, 0.35, 0.5, 0.8, 1]) {
          const p = fromMaterial(m, t, x, y)!;
          const back = toMaterial(m, t, p.x, p.y)!;
          worst = Math.max(worst, Math.hypot(back.x - x, back.y - y));
        }
      }
      expect(worst).toBeLessThan(1e-9);
    }
  });

  it('is continuous: nearby points stay nearby, across child and supertile boundaries too', () => {
    const tiling = tilingOf();
    const m = tiling.morph(1);
    let worst = 0;
    const step = 1e-4;
    for (let k = 0; k < 4000; k++) {
      const x = -6 + (12 * k) / 4000, y = 0.37 * x + 0.21;
      const a = fromMaterial(m, 0.6, x, y)!, b = fromMaterial(m, 0.6, x + step, y + step * 0.37)!;
      worst = Math.max(worst, Math.hypot(a.x - b.x, a.y - b.y) / step);
    }
    expect(worst).toBeLessThan(8);
  });

  it('carries a point up a level and back down to itself', () => {
    const tiling = tilingOf();
    let worst = 0;
    for (const L of [0, 1, 2]) for (let k = 0; k < 20; k++) {
      const p = { x: 5 * Math.sin(k), y: 5 * Math.cos(1.3 * k) };
      const up = materialUp(tiling, L, p)!;
      const down = materialDown(tiling, L, up)!;
      worst = Math.max(worst, Math.hypot(down.x - p.x, down.y - p.y));
    }
    expect(worst).toBeLessThan(1e-9);
  });
});

describe('camera anchor', () => {
  it('the material point under the anchor is the same before and after a zoom', () => {
    const tiling = tilingOf();
    const anchor = { x: 137, y: -52 };
    const cam: Camera = { level: 1.3, x: 0.4, y: -0.7 };
    const under = (c: Camera) => {
      const { L, t } = split(c.level);
      const s = scaleAt(c.level, UNIT);
      return toMaterial(tiling.morph(L), t, c.x + anchor.x / s, c.y + anchor.y / s)!;
    };
    const m0 = under(cam);
    for (const level of [1.0, 1.05, 1.5, 1.95]) {
      const m1 = under(zoomTo(tiling, cam, level, UNIT, anchor));
      expect(Math.hypot(m1.x - m0.x, m1.y - m0.y)).toBeLessThan(1e-9);
    }
    // across levels: carried up, it is still the point under the anchor
    for (const level of [2.4, 3.2]) {
      const got = under(zoomTo(tiling, cam, level, UNIT, anchor));
      const want = level < 3 ? materialUp(tiling, 1, m0)! : materialUp(tiling, 2, materialUp(tiling, 1, m0)!)!;
      expect(Math.hypot(got.x - want.x, got.y - want.y)).toBeLessThan(1e-9);
    }
  });

  it('where the anchor is drawn does not move: its picture position minus the camera is the anchor, in pixels', () => {
    const tiling = tilingOf();
    const anchor = { x: -88, y: 61 };
    const cam: Camera = { level: 0.2, x: 1.1, y: 0.3 };
    const s0 = scaleAt(cam.level, UNIT);
    const mat = toMaterial(tiling.morph(0), 0.2, cam.x + anchor.x / s0, cam.y + anchor.y / s0)!;
    for (let k = 0; k <= 40; k++) {
      const level = k / 50;
      const c = zoomTo(tiling, cam, level, UNIT, anchor);
      const p = fromMaterial(tiling.morph(0), split(level).t, mat.x, mat.y)!;
      const s = scaleAt(level, UNIT);
      expect(Math.hypot((p.x - c.x) * s - anchor.x, (p.y - c.y) * s - anchor.y)).toBeLessThan(1e-9);
    }
  });

  it('zooming is a function of where you end up: straight there, or by way of other levels', () => {
    const tiling = tilingOf();
    const anchor = { x: 40, y: 90 };
    const cam: Camera = { level: 0.6, x: -0.2, y: 0.5 };
    const direct = zoomTo(tiling, cam, 2.7, UNIT, anchor);
    const byWay = zoomTo(tiling, zoomTo(tiling, zoomTo(tiling, cam, 1.4, UNIT, anchor), 3.3, UNIT, anchor), 2.7, UNIT, anchor);
    expect(Math.hypot(direct.x - byWay.x, direct.y - byWay.y)).toBeLessThan(1e-9);
    const back = zoomTo(tiling, direct, 0.6, UNIT, anchor);
    expect(Math.hypot(back.x - cam.x, back.y - cam.y)).toBeLessThan(1e-9);
  });

  it('panning moves the picture by the pixels asked, at any t', () => {
    const cam: Camera = { level: 2.5, x: 1, y: 2 };
    const moved = pan(cam, 30, -12, UNIT);
    const s = scaleAt(2.5, UNIT);
    expect((cam.x - moved.x) * s).toBeCloseTo(30, 12);
    expect((cam.y - moved.y) * s).toBeCloseTo(-12, 12);
    expect(moved.level).toBe(2.5);
  });

  it('the same camera gives the same picture, whatever was looked at before', () => {
    const cam: Camera = { level: 1.37, x: 0.8, y: -1.1 };
    const a = tilingOf(), b = tilingOf();
    frameAt(b, { level: 3.2, x: 9, y: 4 }, 800, 600, UNIT);
    frameAt(b, { level: 0, x: -30, y: 2 }, 800, 600, UNIT);
    const fa = frameAt(a, cam, 640, 480, UNIT), fb = frameAt(b, cam, 640, 480, UNIT);
    expect(fb.lines.length).toBe(fa.lines.length);
    expect(fb.outline.length).toBe(fa.outline.length);
    for (let i = 0; i < fa.lines.length; i++) expect(Array.from(fb.lines[i].xy)).toEqual(Array.from(fa.lines[i].xy));
    for (let i = 0; i < fa.outline.length; i++) expect(Array.from(fb.outline[i].xy)).toEqual(Array.from(fa.outline[i].xy));
  });
});

describe('anchored camera', () => {
  it('zooming out twelve levels and back gives the same cameras, bit for bit', () => {
    const tiling = new MetaTiling(seededChain('Delta', 7), new Borders([1, 2, 8], '010100000'));
    let cam = anchored(tiling, { level: 0.25, x: 0.3, y: 0.1 }, UNIT, { x: 25, y: -40 });
    const out: Camera[] = [];
    const levels: number[] = [];
    for (let k = 1; k <= 48; k++) levels.push(0.25 + k / 4);
    for (const level of levels) { cam = zoomAnchored(tiling, cam, level); out.push(resolve(tiling, cam, UNIT)); }
    for (let i = levels.length - 2; i >= 0; i--) {
      cam = zoomAnchored(tiling, cam, levels[i]);
      expect(resolve(tiling, cam, UNIT)).toEqual(out[i]);
    }
    expect(cam.base).toBe(0);
  });

  it('agrees with the plain camera over a few levels', () => {
    const tiling = tilingOf();
    const start: Camera = { level: 0.5, x: 0.2, y: 0.4 };
    const anchor = { x: 60, y: 10 };
    const a = resolve(tiling, zoomAnchored(tiling, anchored(tiling, start, UNIT, anchor), 2.75), UNIT);
    const b = zoomTo(tiling, start, 2.75, UNIT, anchor);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1e-9);
  });

  it('pans by moving the anchor on screen, and re-anchors without moving the view', () => {
    const tiling = tilingOf();
    const cam = anchored(tiling, { level: 1.5, x: 0, y: 0 }, UNIT);
    const before = resolve(tiling, cam, UNIT);
    const moved = resolve(tiling, panAnchored(cam, 35, 20), UNIT);
    const plain = pan(before, 35, 20, UNIT);
    expect(Math.hypot(moved.x - plain.x, moved.y - plain.y)).toBeLessThan(1e-12);
    const re = reanchor(tiling, panAnchored(cam, 35, 20), UNIT, { x: -70, y: 15 });
    const same = resolve(tiling, re, UNIT);
    expect(Math.hypot(same.x - moved.x, same.y - moved.y)).toBeLessThan(1e-9);
    expect(re.offset).toEqual({ x: -70, y: 15 });
  });

  it('zooming in below where it started carries the anchor down and keeps it under the cursor', () => {
    const tiling = tilingOf();
    const cam = anchored(tiling, { level: 2.5, x: 0.3, y: 0.2 }, UNIT, { x: 12, y: 30 });
    const down = zoomAnchored(tiling, cam, 0.5);
    expect(down.base).toBe(0);
    const a = resolve(tiling, down, UNIT);
    const b = zoomTo(tiling, resolve(tiling, cam, UNIT), 0.5, UNIT, { x: 12, y: 30 });
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1e-9);
  });
});
