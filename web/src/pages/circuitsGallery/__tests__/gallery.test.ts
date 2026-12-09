import { describe, expect, it } from 'vitest';
import { sidePoint } from '../../../lib/hierarchy/metatileDrawing';
import { drawShapes, galleryOf, type ComboGallery, type FormPiece } from '../gallery';

/** The ends of a form's lit lines, placed: each line as two points. */
function litEnds(g: ComboGallery, form: readonly FormPiece[]): [number, number][][] {
  const out: [number, number][][] = [];
  for (const [m, r, cx, cy, hi] of form) {
    const t = g.metatiles[m], a = (r * Math.PI) / 3, c = Math.cos(a), s = Math.sin(a);
    const at = (p: [number, number]): [number, number] => [c * p[0] - s * p[1] + cx, s * p[0] + c * p[1] + cy];
    for (const k of hi) {
      const [ja, ia, jb, ib] = t.l.slice(4 * k, 4 * k + 4);
      out.push([at(sidePoint(ja, (ia + 1) / (t.e[ja] + 1))), at(sidePoint(jb, (ib + 1) / (t.e[jb] + 1)))]);
    }
  }
  return out;
}

const near = (p: [number, number], q: [number, number]): boolean => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-3;

/** Lit lines that join end to end into one closed chain. */
function closes(lines: [number, number][][]): boolean {
  const left = lines.slice(1);
  let end = lines[0][1];
  while (left.length) {
    const i = left.findIndex((l) => near(l[0], end) || near(l[1], end));
    if (i < 0) return false;
    const [l] = left.splice(i, 1);
    end = near(l[0], end) ? l[1] : l[0];
  }
  return near(end, lines[0][0]);
}

describe('circuits gallery', () => {
  const g = galleryOf('023468', '000000000');

  it('lists the classes of attractor A with their counts one period apart', () => {
    expect(g.p).toBe(2);
    expect(g.classes).toHaveLength(24);
    expect(new Set(g.classes.map((c) => c.counts.slice(0, 2).join('→')))).toEqual(new Set(['9→189', '27→513', '15→321', '75→1479']));
    for (const c of g.classes) expect(c.growth).toBeCloseTo(Math.sqrt(10 + 3 * Math.sqrt(11)), 3);
  });

  it('glues the metatiles of a corner circle so that its three arcs close round the vertex', () => {
    const corners = g.classes.filter((c) => c.kind === 'corners');
    expect(corners.length).toBe(23);
    for (const c of corners) {
      expect(c.form).toHaveLength(3);
      expect(closes(litEnds(g, c.form))).toBe(true);
    }
  });

  it('glues the children of a supertile so that a circuit inside it closes', () => {
    const b = galleryOf('01234568', '444444444');
    const inside = b.classes.filter((c) => c.kind === 'inside');
    expect(inside.length).toBe(9);
    for (const c of inside) expect(closes(litEnds(b, c.form))).toBe(true);
  });

  it('draws a circuit of the tiling for every count', () => {
    const shapes = drawShapes(g, { maxLevel: 6 });
    for (const c of g.classes) for (const n of c.counts.slice(0, 2)) expect(shapes[n]?.pts.length).toBeGreaterThan(4);
  });
});
