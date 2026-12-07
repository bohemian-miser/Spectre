import { describe, expect, it } from 'vitest';
import { HEX_TYPES, buildSystem, det, flatten, transPt, type HexType } from '../../../core';
import { HEX_CENTRE, HEX_OUTLINE } from '../../../lib/hexBoard';
import { metaEdge } from '../../strongHarmonics/metaEdge';
import { across, chainFrom, childOf, chainNode, nodeKey, periodicChain, seededChain, type Link } from '../address';
import { Layout, PIN_REACH } from '../layout';
import { STEP, facing, fineKey, fx, fy, sameMotion } from '../lattice';
import { INFLATION, SCALE, clusterShape, handAt } from '../shape';
import { signedArea } from './helpers';

const SEEDS = [1, 7, 23];

describe('address', () => {
  it('crossing an edge and crossing back returns to the same supertile and edge', () => {
    for (const seed of SEEDS) for (const level of [0, 1, 3, 9]) {
      const chain = seededChain('Delta', seed);
      const start = chainNode(chain, level);
      for (let j = 0; j < 6; j++) {
        const there = across(chain, level, start, j)!;
        const back = across(chain, level, there.node, there.edge)!;
        expect(nodeKey(back.node)).toBe(nodeKey(start));
        expect(back.edge).toBe(j);
      }
    }
  });

  it('a chain that runs along an edge for ever has nothing across it', () => {
    const wall = periodicChain('Gamma', [], [{ slot: 7, parent: 'Gamma' }]);
    const none = [0, 1, 2, 3, 4, 5].filter((j) => across(wall, 0, chainNode(wall, 0), j) === null);
    expect(none.length).toBeGreaterThan(0);
    const layout = new Layout(wall, 0);
    expect(layout.within(0, 0, 6).length).toBeGreaterThan(5);
  });

  it('rejects a link whose parent has another type in that slot', () => {
    const bad = chainFrom('Delta', () => ({ slot: 0, parent: 'Delta' }));
    expect(() => bad.linkAt(0)).toThrow();
  });
});

describe('layout', () => {
  it('every level is a hexagon lattice: one supertile per cell, and lattice neighbours are the supertiles across the edges', () => {
    for (const seed of SEEDS) for (const level of [0, 1, 2, 3, 4, 5, 6]) {
      const chain = seededChain('Delta', seed);
      const layout = new Layout(chain, level);
      const placed = layout.within(0, 0, 9);
      expect(placed.length).toBeGreaterThan(80);
      expect(new Set(placed.map((p) => fineKey(p.at))).size).toBe(placed.length);
      for (const p of placed) for (let j = 0; j < 6; j++) {
        const nb = across(chain, level, p.node, j)!;
        const q = layout.byKey.get(nodeKey(nb.node));
        if (!q) continue;
        const d = facing(p.at, layout.hand, j);
        expect([q.at.a, q.at.b]).toEqual([p.at.a + STEP[d].a, p.at.b + STEP[d].b]);
        // the edge met faces back
        expect(facing(q.at, layout.hand, nb.edge)).toBe((d + 3) % 6);
      }
    }
  });

  it('the hand flips at every level', () => {
    expect([0, 1, 2, 3, 4, 5].map(handAt)).toEqual([1, -1, 1, -1, 1, -1]);
  });

  it('the children of a supertile sit where the level below puts them', () => {
    for (const seed of SEEDS) for (const level of [1, 2, 3, 4]) {
      const chain = seededChain('Delta', seed);
      const hi = new Layout(chain, level), lo = new Layout(chain, level - 1);
      lo.ensure(0, 0, 14);
      let checked = 0;
      for (const p of hi.within(0, 0, 3)) {
        const shape = clusterShape(p.node.type, -hi.hand);
        for (let s = 0; s < 8; s++) {
          const child = childOf(chain, level, p.node, s);
          if (!child) continue;
          const direct = lo.byKey.get(nodeKey(child));
          expect(direct, `child ${s} of ${p.key}`).toBeDefined();
          const m = shape.child[s]!;
          // compose(p.cluster, m), written out
          const turned = { r: (p.cluster!.r + m.r) % 6 };
          expect(direct!.at.r).toBe(turned.r);
          let a = m.a, b = m.b;
          for (let i = 0; i < p.cluster!.r; i++) [a, b] = [-b, a + b];
          expect([direct!.at.a, direct!.at.b]).toEqual([a + p.cluster!.a, b + p.cluster!.b]);
          checked++;
        }
      }
      expect(checked).toBeGreaterThan(40);
    }
  });

  it('matches the drawn hexagon tiling: the level-0 layout of a level-3 supertile is its tiles, up to one rigid motion', () => {
    for (const root of ['Delta', 'Gamma', 'Psi'] as HexType[]) {
      const tiles = flatten(buildSystem('hex', 3)[root]);
      const start = tiles.find((t) => t.id === '3.1.1') ?? tiles[0];
      const slots = start.id.split('.').map(Number);
      // the chain: the tile's own path to the root, then anything above
      const links: Link[] = [];
      let t: HexType = root;
      const types: HexType[] = [root];
      for (const s of slots) { t = buildTypes(t, s); types.push(t); }
      for (let i = slots.length - 1; i >= 0; i--) links.push({ slot: slots[i], parent: types[i] });
      const above = seededChain(root, 5);
      const chain = chainFrom(types[types.length - 1], (i) => (i < links.length ? links[i] : above.linkAt(i - links.length)));
      const layout = new Layout(chain, 0);
      layout.ensure(0, 0, 40);
      // a tile of the root: its node is the slots that differ from the chain's, bottom up
      const pts: [number, number, number, number][] = [];
      for (const tile of tiles) {
        const path = tile.id.split('.').map(Number).reverse();
        const up = path.slice();
        while (up.length > 0 && up[up.length - 1] === chain.linkAt(up.length - 1).slot) up.pop();
        const p = layout.byKey.get(up.join('.'));
        expect(p, tile.id).toBeDefined();
        const c = transPt(tile.xform, HEX_CENTRE);
        pts.push([fx(p!.at), fy(p!.at), c.x, c.y]);
      }
      expect(pts.length).toBe(tiles.length);
      // rigid: every pairwise distance agrees
      let worst = 0;
      for (let i = 0; i < pts.length; i += 7) for (let j = i + 1; j < pts.length; j += 5) {
        const d0 = Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]);
        const d1 = Math.hypot(pts[i][2] - pts[j][2], pts[i][3] - pts[j][3]);
        worst = Math.max(worst, Math.abs(d0 - d1));
      }
      expect(worst).toBeLessThan(1e-9);
    }
  });

  it('the hand agrees with the drawn supertiles: edges 0 to 5 of a level-k supertile run with or against its tiles as handAt(k) says', () => {
    for (const T of HEX_TYPES) for (const k of [1, 2, 3]) {
      const tiles = flatten(buildSystem('hex', k)[T]);
      const byId = new Map(tiles.map((t) => [t.id, t]));
      const corners: number[] = [];
      for (let j = 0; j < 6; j++) {
        const first = metaEdge(T, j, k)[0];
        const tile = byId.get(first.path.join('.'))!;
        // each level reverses the direction a child edge is run in
        const p = transPt(tile.xform, HEX_OUTLINE[(first.edge + (k % 2)) % 6]);
        corners.push(p.x, p.y);
      }
      const tileSense = Math.sign(det(tiles[0].xform)); // HEX_OUTLINE runs anticlockwise
      expect(Math.sign(signedArea(corners)) * tileSense).toBe(handAt(k));
    }
  });

  it('level L + 1 lies over level L under one similarity: the inflation, turned by a multiple of 60°', () => {
    expect(Math.hypot(INFLATION.re, INFLATION.im)).toBeCloseTo(SCALE, 12);
    expect(SCALE * SCALE).toBeCloseTo(4 + Math.sqrt(15), 12);
    const theta = (Math.atan2(INFLATION.im, INFLATION.re) * 180) / Math.PI;
    expect(theta).toBeCloseTo(-5.905157448, 8);
    let worstEver = 0;
    for (const seed of [1, 7, 23, 41, 99, 123]) for (const level of [1, 2, 3, 6]) {
      const chain = seededChain('Delta', seed);
      const hi = new Layout(chain, level), lo = new Layout(chain, level - 1);
      const sim = hi.sim!;
      expect(Math.hypot(sim.re, sim.im)).toBeCloseTo(SCALE, 12);
      const ang = (Math.atan2(sim.im, sim.re) * 180) / Math.PI;
      const want = -lo.hand * theta * -1; // children with hand +1 turn by theta, with hand −1 by −theta
      expect((((ang - want) % 60) + 60) % 60 < 1e-9 || (((ang - want) % 60) + 60) % 60 > 60 - 1e-9).toBe(true);
      // each supertile's hexagon against the mean of its children's centres, from the level below
      lo.ensure(0, 0, 60);
      let worst = 0, sx = 0, sy = 0, near = 0;
      for (const p of hi.within(0, 0, 16)) {
        let cx = 0, cy = 0, m = 0, all = true;
        for (let s = 0; s < 8; s++) {
          const child = childOf(chain, level, p.node, s);
          if (!child) continue;
          const q = lo.byKey.get(nodeKey(child));
          if (!q) { all = false; break; }
          cx += fx(q.at); cy += fy(q.at); m++;
        }
        if (!all) continue;
        const x = sim.re * fx(p.at) - sim.im * fy(p.at) + sim.cx, y = sim.im * fx(p.at) + sim.re * fy(p.at) + sim.cy;
        worst = Math.max(worst, Math.hypot(x - cx / m, y - cy / m));
        if (Math.hypot(fx(p.at), fy(p.at)) <= PIN_REACH * Math.sqrt(3) + 0.01) { sx += x - cx / m; sy += y - cy / m; near++; }
      }
      // the shift: zero on average over the chain's supertile and the two rings round it
      expect(near).toBe(19);
      expect(Math.hypot(sx, sy) / near).toBeLessThan(1e-12);
      // and no supertile's hexagon is far from its children: the layouts never drift apart
      worstEver = Math.max(worstEver, worst);
      expect(worst).toBeLessThan(1.6);
    }
  });

  it('a layout far up the chain has small coordinates and costs what a low one does', () => {
    const chain = seededChain('Delta', 3);
    const layout = new Layout(chain, 80);
    const placed = layout.within(0, 0, 8);
    expect(placed.length).toBeGreaterThan(60);
    for (const p of placed) expect(Math.abs(p.at.a) + Math.abs(p.at.b)).toBeLessThan(40);
    expect(sameMotion(layout.byKey.get('')!.at, { r: 0, a: 0, b: 0 })).toBe(true);
  });
});

function buildTypes(parent: HexType, slot: number): HexType {
  const node = buildSystem('hex', 1)[parent];
  if (node.kind !== 'meta') throw new Error('no children');
  return node.children.find((c) => c.pos === slot)!.node.type as HexType;
}
