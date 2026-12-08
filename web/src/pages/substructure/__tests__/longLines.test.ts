/**
 * The long-line numbers of docs/research/repeating-substructures/MATHS.md.
 * `long-lines.json` holds the report of each combination to its deepest
 * level (circuit-classes/long-lines-report.ts); this test recomputes the
 * lower levels and compares, and all of them with SUBSTRUCTURE_DEEP=1.
 */
import { describe, expect, it } from 'vitest';
import { HEX_TYPES, type HexType } from '../../../core';
import { adjacencies, neighboursByEdge } from '../../harmonicProof/adjacency';
import { walkUp } from '../../harmonicProof/simulation';
import type { State } from '../../period/period';
import { Decomposer, isThrough, linesOf, picture, skeleton } from '../longLines';
import { EDGES, carry, components, edgeKey, longest, partsMatrix, sparseEdges } from '../maths';
import { poked } from '../poked';
import { levelsOf, report, type Report, type TypeReport } from '../report';
import fixture from './long-lines.json';

const DEEP = process.env.SUBSTRUCTURE_DEEP === '1';
/** The level each combination is recomputed to when not deep. */
const QUICK: Record<string, number> = { '01234568': 5, '023468': 6, '15': 5, '258': 5 };
interface Saved extends Report { rule: string; combo: string; top: number }
const saved = fixture as unknown as Saved[];

const built = new Map<string, { st: State[]; r: Report; top: number }>();
function build(rule: string): { st: State[]; r: Report; top: number; want: Saved } {
  const want = saved.find((s) => s.rule === rule)!;
  let b = built.get(rule);
  if (!b) {
    const top = DEEP ? want.top : Math.min(want.top, QUICK[rule]);
    const st = levelsOf([...rule].map(Number), want.combo, top);
    b = { st, r: report(st), top };
    built.set(rule, b);
  }
  return { ...b, want };
}

const pairs = (s: string): Map<string, number> => new Map(s.split(' ').filter(Boolean).map((x) => { const [k, v] = x.split(':'); return [k, Number(v)]; }));
const adjacent = (k: string): boolean => [1, 5].includes((Number(k[1]) - Number(k[0]) + 6) % 6);
/** The lines joining two edges that are not next to each other, as "ab:count". */
const crossers = (s: string): string => [...pairs(s)].filter(([k]) => !adjacent(k)).map(([k, v]) => `${k}:${v}`).join(' ');
const each = (r: Report): [HexType, TypeReport][] => HEX_TYPES.map((T) => [T, r.types[T]]);

describe('the saved report', () => {
  for (const rule of Object.keys(QUICK)) {
    it(`${rule}: the recomputed levels equal the saved ones`, () => {
      const { r, top, want } = build(rule);
      const cut = (x: unknown): unknown => (Array.isArray(x) ? x.slice(0, top + 1) : x);
      for (const key of ['crossings', 'onDense', 'longest', 'closed'] as const) expect(cut(r[key])).toEqual(cut(want[key]));
      for (const T of HEX_TYPES) {
        for (const key of Object.keys(r.types[T]) as (keyof TypeReport)[]) expect(cut(r.types[T][key]), `${T} ${key}`).toEqual(cut(want.types[T][key]));
      }
    }, 3_600_000);
  }
});

describe('lines', () => {
  it('a line that is one line of one child passes the same tiles as that child line; any line passes the sum of its pieces', () => {
    const { st } = build('023468');
    const dec = new Decomposer(st);
    let carried = 0;
    for (let n = 1; n <= 4; n++) for (const T of HEX_TYPES) {
      for (const l of linesOf(st[n][T])) {
        const ps = dec.pieces(n, T, l.p, 1);
        const sum = ps.reduce((a, x) => a + st[n - 1][x.type].chords[x.p], 0);
        expect(sum).toBe(l.tiles);
        if (ps.length === 1) carried++;
      }
    }
    expect(carried).toBeGreaterThan(0);
  });

  it('the lines per pair of edges fix the picture of the through lines', () => {
    const seen = new Map<string, string>();
    let borders = 0;
    for (const rule of Object.keys(QUICK)) {
      const { st } = build(rule);
      for (const s of st) for (const T of HEX_TYPES) {
        const key = skeleton(s[T]).map((row) => row.join(',')).join(';');
        const pic = picture(linesOf(s[T]).filter(isThrough));
        if (seen.has(key)) expect(seen.get(key)).toBe(pic);
        seen.set(key, pic);
        borders++;
      }
    }
    expect(seen.size).toBeLessThan(borders);
  });

  it('poked metatiles agree with the walk of simulation.ts wherever every neighbour answers alike', () => {
    const nb = neighboursByEdge(adjacencies());
    for (const rule of ['01234568', '023468']) {
      const { st } = build(rule);
      let checked = 0;
      for (let n = 0; n <= 4; n++) {
        const pk = poked(st[n]);
        for (const T of HEX_TYPES) {
          const o = [0];
          for (const m of st[n][T].perEdge) o.push(o[o.length - 1] + m);
          const P = pk[T];
          for (let k = 0; k < P.at.length; k++) {
            const p = P.at[k];
            let j = 0;
            while (p >= o[j + 1]) j++;
            const w = walkUp(st[n], nb, T, j, p - o[j]);
            if (!w.ok || !w.exit) continue;
            expect(o[w.exit.j] + w.exit.i).toBe(P.at[P.border.mate[k]]);
            expect(w.pokes).toBe(P.pokes[k]);
            checked++;
          }
        }
      }
      expect(checked).toBeGreaterThan(100);
    }
  });
});

describe('edges', () => {
  it('27 edge kinds are never part of a larger edge, and all of them are sparse', () => {
    const E = partsMatrix(), { sparse } = sparseEdges();
    const buried = EDGES.filter((_, y) => E.every((row) => row[y] === 0)).map((e) => edgeKey(e.T, e.j));
    expect(buried.length).toBe(27);
    expect(buried.every((k) => sparse.has(k))).toBe(true);
  });
});

describe('01234568 · 400420040', () => {
  it('uses dense edges, so its crossings grow at every level', () => {
    const { r } = build('01234568');
    expect(r.onDense[0]).toBe(10);
    for (let n = 1; n < r.crossings.length; n++) expect(r.crossings[n]).toBeGreaterThan(4 * r.crossings[n - 1] * 0.9);
  });

  it('from level 4, a level has the crossers of the level two below and two more lines round every corner it had lines round', () => {
    const { r } = build('01234568');
    for (const [T, t] of each(r)) for (let n = 4; n < t.skeleton.length; n++) {
      expect(crossers(t.skeleton[n]), `${T} ${n}`).toBe(crossers(t.skeleton[n - 2]));
      const now = pairs(t.skeleton[n]), then = pairs(t.skeleton[n - 2]);
      const corners = [...new Set([...now.keys(), ...then.keys()])].filter(adjacent);
      for (const k of corners) expect((now.get(k) ?? 0) - (then.get(k) ?? 0), `${T} ${n} ${k}`).toBe(2);
    }
  });

  it('no level matches the level one below, by either ranking', () => {
    const { r } = build('01234568');
    for (const [, t] of each(r)) for (let n = 2; n < t.span1.length; n++) expect([t.span1[n], t.tiles1[n], t.again1[n]]).toEqual([0, 0, 0]);
  });

  it('every line a wide line meets across an edge is a U-turn of one tile, whatever type lies there', () => {
    const { r } = build('01234568');
    let met = 0;
    for (const [, t] of each(r)) for (const level of t.wide) for (const w of level) {
      expect([w.metWide, w.metTurns, w.metTiles]).toEqual([0, w.met, 1]);
      met += w.met;
    }
    expect(met).toBeGreaterThan(100);
  });

  it('no component of the closed marking has a longer line at a later level', () => {
    const { st, top } = build('01234568');
    const { sparse } = sparseEdges();
    let kept = 0;
    for (let n0 = 0; n0 < top; n0++) {
      const { labels, count } = components(st[n0], sparse);
      const at = longest(st[n0], labels, count);
      let l = labels;
      for (let n = n0; n < top; n++) {
        l = carry(st[n], l);
        const later = longest(st[n + 1], l, count);
        for (let k = 0; k < count; k++) expect(later[k]).toBeLessThanOrEqual(at[k]);
        // The component with the longest line of level 4 has no crossing on any border of level 5.
        if (n0 === 4 && n === 4) {
          const k = at.indexOf(Math.max(...at));
          expect([at[k], later[k]]).toEqual([507, 0]);
        }
      }
      kept += count;
    }
    expect(kept).toBeGreaterThan(0);
  }, 3_600_000);
});

describe('the other combinations', () => {
  it('023468 · 110000001: the crossers of level 5 are not those of level 3 in Theta, and wide lines meet lines of at most 19 tiles', () => {
    const { r } = build('023468');
    expect(crossers(r.types.Theta.skeleton[5])).not.toBe(crossers(r.types.Theta.skeleton[3]));
    let most = 0, wideMet = 0;
    for (const [, t] of each(r)) for (const level of t.wide) for (const w of level) { most = Math.max(most, w.metTiles); wideMet += w.metWide; }
    expect([most, wideMet]).toEqual([19, 0]);
  });

  for (const rule of ['15', '258']) {
    it(`${rule} · 000000000: no line passes more than 2 tiles, and the poked metatiles are the same at every level from 1`, () => {
      const { r } = build(rule);
      expect(r.longest.slice(1).every((x) => x === 2)).toBe(true);
      for (const [, t] of each(r)) {
        for (let n = 2; n < t.pokedSame1.length; n++) expect(t.pokedSame1[n]).toBe(true);
        expect(Math.max(...t.pokedTiles)).toBeLessThanOrEqual(1);
      }
    });
  }
});
