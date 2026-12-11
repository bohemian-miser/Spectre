import { describe, expect, it } from 'vitest';
import { HEX_TYPES } from '../../../core';
import { Borders } from '../../../lib/hierarchy/borders';
import { sidePoint } from '../../../lib/hierarchy/metatileDrawing';
import { crossingOn, edgeEnds } from '../../metaExplorer/lattice';
import { offsetsOf } from '../../depoke/model';
import { filmMs, type Film } from '../film';
import { slowed } from '../film';
import { depokeStep } from '../../../lib/hierarchy/depoke';
import { cornerClasses, configName } from '../../../lib/hierarchy/corners';
import { acrossFilm, catalogueFilm, childMaps, clusterOf, commuteFilms, cornerFilm, dependsFilms, depokeFilm, infiniteFilm, insideFilm, keptFilm, closedSearchFilm, failSearchFilm, pokeCase, pokeCases, pokeChain, chainFilm, afterPoke, vertexFilm } from '../scenes';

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

  it('shows every configuration of the corner circle\'s class, each in place, its tiles filled', () => {
    const c = cornerFilm(C023, 2);
    const cls = cornerClasses().find((k) => k.configs.some((g) => configName(g) === c.configs[0]))!;
    expect(c.configs).toEqual(cls.configs.map(configName));
    // nothing slides until the arcs go: every shot before it is still or a cross-fade
    const before = c.shots.filter((s) => !s.note?.includes('taken off'));
    for (const s of before) for (const it of s.items) expect(it.to).toBeUndefined();
    for (const s of c.shots) expect(s.items.filter((it) => it.ink === 'hex').every((it) => it.fill)).toBe(true);
    expect(c.shots.flatMap((s) => s.items).some((it) => it.ink === 'dim')).toBe(false);
  });

  it('builds every film from the library', () => {
    const pc = pokeCase([C258, C023, C012, C128], [0, 1, 2]), d = depokeFilm(pc); drawn(d);
    expect([d.top, d.bottom]).toEqual([pc.top.length, pc.bottom.length]);
    // stages in order, each once
    const stages = d.shots.map((s) => s.stage).filter((s, k, a) => s !== a[k - 1]);
    expect(stages).toEqual(['meet', 'line up', 'join']);
    const c = cornerFilm(C023, 2); drawn(c); expect(c.configs.length).toBeGreaterThan(1);
    drawn(vertexFilm(C258, 1));
    const k = keptFilm(C012); drawn(k); expect(k.closes).not.toBe(k.open);
    drawn(insideFilm(C258));
    drawn(acrossFilm(C258, 2));
    const cat = catalogueFilm(C023); drawn(cat);
    expect(cat.rows.length).toBeGreaterThan(2);
    console.log('catalogue', cat.config, cat.rows);
  }, 120_000);

  it('picks a poke that depoking takes off, every top side turning and every bottom side joining', () => {
    const pc = pokeCase([C258, C023, C012, C128], [0, 1, 2]);
    console.log('poke', pc.combo.combo, pc.level, pc.label, pc.top.map((x) => `${x.type}.${x.edge}:${x.i}`), pc.bottom.map((x) => `${x.type}.${x.edge}:${x.i}`));
    // the largest edge class split by sign has 4 sides of one sign and 5 of the other
    expect([pc.top.length, pc.bottom.length].sort()).toEqual([4, 5]);
    expect(pc.top.every((x) => x.turn)).toBe(true);
    // depoking the whole level takes off every one of these pairs in its first step
    const st = new Borders(pc.combo.rule, pc.combo.combo).state(pc.level), step = depokeStep(st)!;
    for (const x of [...pc.top, ...pc.bottom]) {
      const r = step.types[x.type].removed.find((y) => y.edge === x.edge && y.i === x.i);
      expect(r, `${x.type}.${x.edge} pair ${x.i}`).toBeDefined();
      expect(r!.kind).toBe(x.turn ? 'turn' : 'join');
    }
  }, 120_000);

  it('follows a poke with the next until none is left, each one an orbit the library takes off', () => {
    const chain = pokeChain(pokeCase([C258, C023, C012, C128], [0, 1, 2]));
    expect(chain.length).toBeGreaterThan(2);
    for (const x of chain) {
      // the library's whole step from the same metatiles takes this orbit off
      const step = depokeStep(x.state)!;
      for (const side of [...x.top, ...x.bottom]) expect(step.types[side.type].removed.some((r) => r.edge === side.edge && r.i === side.i), `${x.label} ${side.type}.${side.edge}:${side.i}`).toBe(true);
    }
    expect(pokeCases(afterPoke(chain[chain.length - 1]), chain[0].combo, chain[0].level)).toEqual([]);
    const f = chainFilm(chain); drawn(f);
    expect(new Set(f.shots.map((s) => s.box.join(','))).size).toBe(1);
    expect(f.shots.some((s) => s.stage?.includes('meet'))).toBe(false);
  }, 120_000);

  it('searches a class tile by tile: every case of the class the corner step takes off closes, and a kept class stops at a case that does not', () => {
    const closed = closedSearchFilm(C023, 2); drawn(closed);
    // the cases are the class's configurations, each in every rotation the vertex atlas gives
    const cls = cornerClasses().find((k) => k.corners.map((x) => `${x.type}.${x.corner}`).join(' ') === closed.corners.join(' '))!;
    const rotations = new Set(cls.configs.flatMap((g) => [0, 1, 2].map((r) => configName([g[r], g[(r + 1) % 3], g[(r + 2) % 3]]))));
    expect(new Set(closed.cases.map((x) => x.config))).toEqual(rotations);
    expect(closed.cases.every((x) => x.closes)).toBe(true);
    // nothing slides: every shot a cut
    expect(closed.shots.every((s) => s.items.every((it) => !it.to))).toBe(true);
    const fail = failSearchFilm({ rule: [1, 2, 8], combo: '000100001' }); drawn(fail);
    expect(fail.cases[fail.cases.length - 1].closes).toBe(false);
    expect(fail.cases.slice(0, -1).length).toBeGreaterThan(2);
    expect(fail.cases.slice(0, -1).every((x) => x.closes)).toBe(true);
    expect(fail.shots[fail.shots.length - 1].items.some((it) => it.ink === 'cross')).toBe(true);
  });

  it('slows a film by a factor', () => {
    const x = commuteFilms(C258, 1);
    expect(filmMs(slowed(x.left, 3))).toBe(3 * filmMs(x.left));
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
