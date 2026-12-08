import { describe, expect, it } from 'vitest';
import { seededChain } from '../../address';
import { Borders } from '../../borders';
import { LINE_COMBO, LINE_RULE } from '../../line';
import { MetaTiling } from '../../tiling';
import { build } from '../../isotopy/candidates/flowReel';
import { ownCluster, ownSim } from '../../isotopy/own';
import { pageMotion, pictureAt, type Motion } from '../../isotopy/motion';
import { fromXf, toXf } from '../local';
import { fadeAt, knotAt, packKnots, refusal, sampleKnots, type KnotMesh } from '../knots';

const TIMES = [0.13, 0.5, 0.9];

/** The first segment of each strand and circuit in a packed mesh. */
function firsts(m: Motion): { loops: number[]; strands: number[] } {
  let at = 0;
  const of = (lines: readonly (readonly Float64Array[])[]): number[] => lines.map((f) => { const s = at; at += f[0].length / 2 - 1; return s; });
  const loops = of(m.loops);
  return { loops, strands: of(m.strands) };
}

describe('a candidate morph as knots for the vertex shader', () => {
  const borders = new Borders(LINE_RULE, LINE_COMBO);
  const level = 1, type = 'Gamma' as const;
  const c = ownCluster(borders, level, type, 8);
  const motion = build(c);
  const sim = ownSim(level, type);

  it('is accepted for a cluster it certifies on, and refused when the outline is not the page\'s border', () => {
    expect(refusal(c, motion)).toBeNull();
    const bent = { ...motion, outline: motion.outline.map((f) => f.map((o, k) => (k === 1 ? Float64Array.from(o, (x) => x + 0.01) : o))) };
    expect(refusal(c, bent)).toMatch(/outline/);
    expect(refusal(c, { ...motion, strands: motion.strands.slice(1) })).toMatch(/lines/);
  });

  it('reproduces the candidate\'s pictures at three times, by the shader\'s arithmetic', () => {
    const mesh = packKnots('1.Gamma', motion, sim) as KnotMesh;
    expect(typeof mesh).toBe('object');
    // the lone frame: the first map is the identity and the second is the hexagon's shift and turn
    const from = [1, 0, 0, 0], to = [sim.re, sim.im, sim.cx, sim.cy];
    const at = firsts(motion);
    for (const t of TIMES) {
      const pic = pictureAt(motion, t);
      const check = (lines: Float64Array[], first: number[]): void => lines.forEach((l, j) => {
        for (let i = 0; i + 1 < l.length / 2; i++) {
          const got = sampleKnots(mesh, from, to, first[j] + i, t);
          expect(Math.abs(got[0] - l[2 * i]) + Math.abs(got[1] - l[2 * i + 1]) + Math.abs(got[2] - l[2 * i + 2]) + Math.abs(got[3] - l[2 * i + 3])).toBeLessThan(2e-5);
        }
      });
      check(pic.strands, at.strands);
      check(pic.loops, at.loops);
      expect(fadeAt(mesh.times, mesh.fade, t)).toBeCloseTo(pic.fade, 12);
    }
    expect(knotAt(mesh.times, 0)).toEqual({ k: 0, u: 0 });
    expect(knotAt(mesh.times, 1).k).toBe(mesh.times.length - 2);
  }, 60_000);

  it('puts a strand\'s ends on the page\'s border of a placed supertile at every t', () => {
    const mesh = packKnots('1.Gamma', motion, sim) as KnotMesh;
    const tiling = new MetaTiling(seededChain('Delta', 7), borders, 6);
    const m = tiling.morph(level);
    const at = firsts(motion);
    let seen = 0, worst = 0;
    for (const p of m.layout.within(1.5, -2, 4)) {
      if (p.node.type !== type) continue;
      const placed = m.cluster(p);
      const f = fromXf(p), t1 = toXf(m.sim, p);
      const from = [f.re, f.im, f.tx, f.ty], to = [t1.re, t1.im, t1.tx, t1.ty];
      placed.strands.forEach((s, j) => {
        const n = s.from.length / 2 - 1;
        for (const t of TIMES) {
          const first = sampleKnots(mesh, from, to, at.strands[j], t), last = sampleKnots(mesh, from, to, at.strands[j] + motion.strands[j][0].length / 2 - 2, t);
          const page = (i: number): [number, number] => [(1 - t) * s.from[2 * i] + t * s.to[2 * i], (1 - t) * s.from[2 * i + 1] + t * s.to[2 * i + 1]];
          worst = Math.max(worst, Math.hypot(first[0] - page(0)[0], first[1] - page(0)[1]), Math.hypot(last[2] - page(n)[0], last[3] - page(n)[1]));
        }
      });
      seen++;
    }
    expect(seen).toBeGreaterThan(0);
    // 32-bit floats for the maps and the texels
    expect(worst).toBeLessThan(1e-4);
  }, 60_000);

  it('refuses the page\'s own morph where its lines cross, and packs it as two knots', () => {
    const page = pageMotion(c);
    expect(refusal(c, page)).toMatch(/touch/);
    expect(packKnots('1.Gamma', page, sim)).toMatchObject({ times: [0, 1] });
  });
});
