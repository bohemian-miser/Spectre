import { describe, expect, it } from 'vitest';
import { HEX_TYPES } from '../../../core';
import { down, linesOf, parentsOf } from '../../../lib/hierarchy/climb';
import { VERTEX_FLOATS } from '../../metaExplorer/view/engine';
import { ClimbModel, chainLinks, columnOf } from '../model';

describe('Climb page model', () => {
  const model = new ClimbModel([0, 2, 3, 4, 6, 8], '110000001');

  it('each level\'s metatiles list every line once, by its lower end, with the ends\' sides and crossings', () => {
    for (let level = 0; level <= 2; level++) {
      const tiles = model.tiles(level);
      expect(tiles.map((t) => t.type)).toEqual(HEX_TYPES);
      for (const t of tiles) {
        expect(t.lows).toEqual(linesOf(model.borders, level, t.type));
        expect(t.lines.length).toBe(4 * t.lows.length);
        const b = model.borders.state(level)[t.type];
        expect(t.perEdge).toEqual(b.perEdge);
        t.lows.forEach((low, i) => {
          const e = model.borders.end(level, t.type, low), f = model.borders.end(level, t.type, b.mate[low]);
          expect(t.lines.slice(4 * i, 4 * i + 4)).toEqual([e.j, e.i, f.j, f.i]);
        });
      }
    }
  });

  it('a seeded chain\'s links are links the types have, and the same seed gives the same links', () => {
    const a = chainLinks('Pi', 5), b = chainLinks('Pi', 5);
    let type = 'Pi' as (typeof HEX_TYPES)[number];
    for (let i = 0; i < 12; i++) {
      expect(a(i)).toEqual(b(i));
      expect(parentsOf(type)).toContainEqual(a(i));
      type = a(i).parent;
    }
  });

  it('a column carries every line and closing of its level with its path count', () => {
    const climb = model.climb({ level: 0, type: 'Delta', low: linesOf(model.borders, 0, 'Delta')[0] }, { kind: 'all' }).climbTo(2);
    const col = columnOf(climb.levels[2]);
    expect(col.lines.length).toBe(climb.levels[2].lines.size);
    for (const x of col.lines) expect(BigInt(x.paths)).toBe(climb.paths(2, `${x.type}|${x.low}`));
  });

  it('the supertile drawn lights the strand of the line and the child line the path comes up through', () => {
    for (const P of ['Gamma', 'Psi'] as const) {
      const level = 1;
      for (const low of linesOf(model.borders, level + 1, P).slice(0, 6)) {
        const pieces = down(model.borders, level, P, low);
        const k = pieces.length - 1;
        const s = model.supertile(level, P, { closes: false, index: low }, { slot: pieces[k].slot, low: Math.min(pieces[k].p, pieces[k].q) }, 200);
        expect(model.borders.composition(level, P).routes[s.strand].from).toBe(low);
        expect(s.piece).toBe(k);
        // the strand's two ends at t = 0 and at t = 1 (mapped into the children's frame) are less than two child sides apart
        const [re, im, tx, ty] = s.to;
        const range = s.mesh.strands;
        const segs: number[] = [];
        for (let n = range.start; n < range.start + range.count; n++) if (s.mesh.verts[n * 4 * VERTEX_FLOATS + 10] === s.strand) segs.push(n);
        for (const [n, end] of [[segs[0], 0], [segs[segs.length - 1], 2]] as const) {
          const o = n * 4 * VERTEX_FLOATS;
          const fx = s.mesh.verts[o + end], fy = s.mesh.verts[o + end + 1];
          const x = s.mesh.verts[o + 4 + end], y = s.mesh.verts[o + 5 + end];
          expect(Math.hypot(re * x - im * y + tx - fx, im * x + re * y + ty - fy)).toBeLessThan(2);
        }
      }
    }
  });
});
