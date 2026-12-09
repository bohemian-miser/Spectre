import { describe, expect, it } from 'vitest';
import { HEX_TYPES } from '../../../core';
import { Borders } from '../../../lib/hierarchy/borders';
import { sidePoint } from '../../../lib/hierarchy/metatileDrawing';
import { crossingOn, edgeEnds } from '../../metaExplorer/lattice';
import { offsetsOf } from '../../depoke/model';
import { filmMs, type Film } from '../film';
import { acrossFilm, catalogueFilm, childMaps, clusterOf, commuteFilms, cornerFilm, cornerLoopFilm, dependsFilms, depokeFilm, infiniteFilm, insideFilm, keptFilm, vertexFilm } from '../scenes';

const C258 = { rule: [2, 5, 8], combo: '001010110' };
const C023 = { rule: [0, 2, 3, 4, 6, 8], combo: '110000001' };
const C012 = { rule: [0, 1, 2, 3, 4, 5, 6, 8], combo: '400420040' };
const C128 = { rule: [1, 2, 8], combo: '010100000' };

const drawn = (f: Film): void => {
  expect(f.shots.length).toBeGreaterThan(1);
  expect(filmMs(f)).toBeGreaterThan(1000);
  for (const s of f.shots) for (const it of s.items) for (const xy of [...it.from, ...(it.to ?? [])]) expect(xy.every(Number.isFinite)).toBe(true);
};

describe('proof films', () => {
  it('places a child metatile where the Meta Explorer puts its crossings', () => {
    const b = new Borders(C258.rule, C258.combo);
    for (const T of HEX_TYPES) {
      const { cl } = clusterOf(b, 1, T);
      const lo = b.state(1);
      for (const [k, c] of childMaps(cl).entries()) {
        const cell = cl.cells[k], m = lo[c.type].perEdge;
        for (let e = 0; e < 6; e++) for (let i = 0; i < m[e]; i++) {
          const ends = edgeEnds(cell.at, -cl.hand, e), want = [0, 0];
          crossingOn(ends.start, ends.end, i, m[e], want, 0);
          const got = c.f(...sidePoint(e, (i + 1) / (m[e] + 1)));
          expect(Math.hypot(got[0] - want[0], got[1] - want[1])).toBeLessThan(1e-9);
        }
      }
    }
  });

  it('places the built supertile where the morph ends', () => {
    const b = new Borders(C258.rule, C258.combo);
    const { cl, parent } = clusterOf(b, 1, 'Gamma');
    const hi = b.state(2).Gamma, o = offsetsOf(hi.perEdge);
    cl.crossings.forEach((vs, J) => vs.forEach((v, k) => {
      const got = parent(...sidePoint(J, (k + 1) / (hi.perEdge[J] + 1)));
      expect(Math.hypot(got[0] - cl.to[2 * v], got[1] - cl.to[2 * v + 1])).toBeLessThan(1e-9);
      expect(o[J] + k).toBeLessThan(hi.mate.length);
    }));
  });

  it('builds every film from the library', () => {
    const d = depokeFilm(C258, 1); drawn(d);
    const c = cornerFilm(C023, 2); drawn(c); expect(c.configs.length).toBeGreaterThan(1);
    drawn(vertexFilm(C258, 1));
    const k = keptFilm(C012); drawn(k); expect(k.closes).not.toBe(k.open);
    const r = cornerLoopFilm(C023); expect(r).not.toBeNull(); drawn(r!);
    drawn(insideFilm(C258));
    drawn(acrossFilm(C258, 2));
    const cat = catalogueFilm(C023); drawn(cat);
    expect(cat.rows.length).toBeGreaterThan(2);
    console.log('catalogue', cat.config, cat.rows);
  }, 120_000);

  it('ends both ways round on the same metatile', () => {
    for (const [c, n, opts] of [[C258, 1, {}], [C023, 1, { corners: 'circles' as const }]] as const) {
      const x = commuteFilms(c, n, opts);
      expect(x.equal).toBe(true);
      expect(filmMs(x.left)).toBe(filmMs(x.right));
      drawn(x.left); drawn(x.right);
      console.log('commute', c.combo, x.type, x.crossings, x.left.shots.length, x.right.shots.length);
    }
  }, 120_000);

  it('climbs an endless line round its cycle, and a line that depends both ways', () => {
    const inf = infiniteFilm(C128, 1);
    drawn(inf);
    console.log('infinite', inf.cycle);
    const dep = dependsFilms(C258, { level: 1, type: 'Phi', low: 1 });
    drawn(dep.closes); drawn(dep.never);
    expect(dep.cycle.every((w) => w === 'slot 3 of Phi')).toBe(true);
    console.log('depends', dep.closing, dep.cycle);
  }, 120_000);
});
