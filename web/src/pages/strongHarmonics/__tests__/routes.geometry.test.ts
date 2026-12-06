import { expect, it } from 'vitest';
import { setup, analyse } from '../compute';
import { crossingsOn, metaEdge } from '../metaEdge';
import { edgeOfPos, offsets } from '../../harmonicProof/simulation';
import { lineKey } from '../lines';
import { buildSystem, flatten, transPt, type HexType } from '../../../core';
import { HEX_OUTLINE } from '../../../lib/hexBoard';

/**
 * The matrix rows checked against geometry alone: each level-2 route is walked
 * tile by tile through the built supertile (neighbours found by shared edge
 * midpoints, edges named by `metaEdge`), and its tile-line counts and where it
 * leaves must match the page's row and verdict. A row of a single 1 is a strand
 * that cuts a corner of the supertile through one tile.
 */
it('every tile-line row of 110000001 matches a walk through the built level-2 supertile', () => {
  const RULE = [0, 2, 3, 4, 6, 8];
  const s = setup('110000001', RULE, 5);
  const pick = s.circuits.find((c) => c.length === 57)!;
  const L = analyse(s, pick, 0).verdict.lifts;
  const exit0 = (U: HexType, e: number) => { const b = s.states[0][U]; const o = offsets(b); return edgeOfPos(o, b.mate[o[e]]).j; };
  const out: string[] = [];
  L.lines.forEach((l, i) => {
    const a = L.match.get(l.type, l.from.j, 0);
    if (a === undefined) return;
    const tiles = flatten(buildSystem('hex', 2)[l.type]);
    const byId = new Map(tiles.map((t) => [t.id, t]));
    const key = (p: { x: number; y: number }) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`;
    const mids = new Map<string, { id: string; e: number }[]>();
    for (const t of tiles) for (let e = 0; e < 6; e++) {
      const p = transPt(t.xform, HEX_OUTLINE[e]), q = transPt(t.xform, HEX_OUTLINE[(e + 1) % 6]);
      const k = key({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
      (mids.get(k) ?? mids.set(k, []).get(k)!).push({ id: t.id, e });
    }
    const midOf = (id: string, e: number) => { const t = byId.get(id)!; const p = transPt(t.xform, HEX_OUTLINE[e]), q = transPt(t.xform, HEX_OUTLINE[(e + 1) % 6]); return key({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }); };
    const c = crossingsOn(l.type, l.from.j, 2, RULE)[a];
    let id = c.path.join('.'), e = c.edge;
    const counts = new Map<number, number>();
    let steps = 0, end = '';
    for (;;) {
      const t = byId.get(id)!;
      const x = exit0(t.type as HexType, e);
      const li = L.index.get(lineKey(t.type as HexType, ...(() => { const o = offsets(s.states[0][t.type as HexType]); return [o[e], o[x]] as [number, number]; })()))!;
      counts.set(li, (counts.get(li) ?? 0) + 1);
      steps++;
      const nb = (mids.get(midOf(id, x)) ?? []).filter((m) => m.id !== id);
      if (!nb.length) {
        const j = [0, 1, 2, 3, 4, 5].find((jj) => metaEdge(l.type, jj, 2).some((p) => p.path.join('.') === id && p.edge === x));
        const ci = j === undefined ? -1 : crossingsOn(l.type, j, 2, RULE).findIndex((p) => p.path.join('.') === id && p.edge === x);
        end = `out on meta-edge ${j} crossing ${ci}`;
        break;
      }
      id = nb[0].id; e = nb[0].e;
      if (steps > 500) { end = 'loop'; break; }
    }
    const mine = [...counts].sort((p, q) => p[0] - q[0]);
    const same = JSON.stringify(mine) === JSON.stringify(L.rows[i]);
    const lifts = end === `out on meta-edge ${l.to.j} crossing ${L.match.get(l.type, l.to.j, 0)}`;
    expect(same, `row ${i}`).toBe(true);
    expect(lifts, `row ${i}`).toBe(L.lifts[i]);
    out.push(`${l.type} ${l.from.j}-${l.to.j}:${steps}`);
  });
  // corner cuts: one tile from one meta-edge to the next
  expect(out).toContain('Gamma 3-4:1');
  expect(out).toContain('Xi 2-3:1');
}, 60000);
