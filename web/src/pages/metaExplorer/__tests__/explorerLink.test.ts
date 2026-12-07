import { describe, expect, it } from 'vitest';
import { HEX_PTS, decodeWorldChain, instanceAffine, instanceTypeId, inv, matchingIndicesToCombo, transPt, unrootedEngineFor, type Pt } from '../../../core';
import { hashToState } from '../../../lib/urlState';
import { locateSeed } from '../../explorer/locate';
import { insideLoop } from '../../explorer/xray';
import { across, chainNode, linkOf, nodeKey, parentOf, seededChain, type Chain, type Node } from '../address';
import { Borders } from '../borders';
import { explorerZoomLevel, metaExplorerHref, traceSeedOf, worldChainOf } from '../explorerLink';
import { lineChain } from '../line';
import { MetaEngine } from '../view/engine';
import { Follower } from '../view/followEngine';

const RULE = [0, 2, 3, 4, 6, 8];
const BASE = '/Spectre/';

/** The type of the Explorer's tile that holds a world point. */
function explorerTileAt(wc: string, p: Pt): string | null {
  const engine = unrootedEngineFor(1, 'hex', wc);
  const cut = engine.query({ cx: p.x, cy: p.y, halfW: 2, halfH: 2 }, 256, { cutLevel: 0 });
  for (let i = 0; i < cut.count; i++) {
    const back = inv(instanceAffine(cut.pos[2 * i] + cut.origin.x, cut.pos[2 * i + 1] + cut.origin.y, cut.code[i]));
    if (insideLoop(HEX_PTS, transPt(back, p))) return instanceTypeId(cut.type[i], 'hex');
  }
  return null;
}

/** A few tiles on and off a chain: its own, and those reached by crossing edges. */
function tilesNear(chain: Chain): Node[] {
  const out = [chainNode(chain, 0)];
  let n = out[0];
  for (const j of [0, 2, 4, 1, 3, 5, 0, 0, 2]) {
    const nb = across(chain, 0, n, j);
    if (!nb) continue;
    out.push((n = nb.node));
  }
  return out;
}

describe.each([['a chain with period 2', lineChain], ['the page\'s chain', () => seededChain('Delta', 7)]] as const)('the Explorer link from %s', (_name, make) => {
  it('decodes, by the Explorer\'s own codec, to the rule, the combination, the zoom level and the tile', () => {
    const chain = make();
    for (const tile of tilesNear(chain)) {
      const href = metaExplorerHref(BASE, { rule: RULE, combo: '110000001', chain: worldChainOf(chain, tile), level: 3 });
      expect(href.startsWith('/Spectre/#/explorer?')).toBe(true);
      const state = hashToState(href.slice(href.indexOf('#')));
      expect(state.family).toBe('hex');
      expect(state.mode).toBe('infinite');
      expect([...state.subset]).toEqual(RULE);
      expect(matchingIndicesToCombo('hex', state.subset, state.matching)).toBe('110000001');
      expect(state.level).toBe(3);
      expect(state.traceSeed).toBeUndefined();
      const wc = decodeWorldChain(state.worldChain!)!;
      expect(wc.anchor).toBe(tile.type);
      // the steps are the tile's own ancestors, level by level
      let n = tile;
      wc.steps.forEach((s, l) => {
        expect({ slot: s.slot, parentType: s.parentType }).toEqual({ slot: linkOf(chain, l, n).slot, parentType: linkOf(chain, l, n).parent });
        n = parentOf(chain, l, n);
      });
      expect(wc.steps.length).toBeGreaterThanOrEqual(12);
    }
  });

  it('names the same place: the Explorer\'s world has the tile at its origin and the same tile across each of its edges', () => {
    const chain = make();
    for (const tile of tilesNear(chain).slice(0, 5)) {
      const state = hashToState(metaExplorerHref(BASE, { rule: RULE, combo: '110000001', chain: worldChainOf(chain, tile), level: 0 }));
      expect(explorerTileAt(state.worldChain!, { x: 0.5, y: Math.sqrt(3) / 2 })).toBe(tile.type);
      for (let j = 0; j < 6; j++) {
        const a = HEX_PTS[j], b = HEX_PTS[(j + 1) % 6];
        // a point just outside edge j
        const out = { x: (a.x + b.x) / 2 + (b.y - a.y) * 0.3, y: (a.y + b.y) / 2 - (b.x - a.x) * 0.3 };
        expect(explorerTileAt(state.worldChain!, out)).toBe(across(chain, 0, tile, j)!.node.type);
      }
    }
  });

  it('a traced line opens as the Explorer\'s trace of the same chord of the same tile', () => {
    const chain = make();
    const borders = new Borders(RULE, '110000001');
    for (const tile of tilesNear(chain).slice(0, 5)) {
      const mate = borders.state(0)[tile.type].mate;
      for (let a = 0; a < mate.length; a++) {
        const line = { level: 0, node: tile, a, b: mate[a] };
        const seed = traceSeedOf(borders, line);
        const state = hashToState(metaExplorerHref(BASE, { rule: RULE, combo: '110000001', chain: worldChainOf(chain, tile), level: 1, trace: seed }));
        expect(state.traceSeed).toBeDefined();
        const at = locateSeed(unrootedEngineFor(1, 'hex', state.worldChain), state.traceSeed!);
        expect(at).not.toBeNull();
        expect(at!.type).toBe(tile.type);
        // the Explorer's walk leaves by the seed's first point: it entered by the line's a
        expect(at!.edge).toBe(borders.end(0, tile.type, a).j);
        // and the seed's first point is nearer the edge the line leaves by
        const mid = (j: number): Pt => ({ x: (HEX_PTS[j].x + HEX_PTS[(j + 1) % 6].x) / 2, y: (HEX_PTS[j].y + HEX_PTS[(j + 1) % 6].y) / 2 });
        const leave = mid(borders.end(0, tile.type, mate[a]).j), enter = mid(borders.end(0, tile.type, a).j);
        const d = (p: Pt): number => Math.hypot(p.x - state.traceSeed![0], p.y - state.traceSeed![1]);
        if (Math.hypot(leave.x - enter.x, leave.y - enter.y) > 1e-9) expect(d(leave)).toBeLessThan(d(enter));
      }
    }
  });
});

describe('the Explorer zoom level for a view', () => {
  it('is the level whose patch has as many tiles as the view shows, and goes up one a level', () => {
    // 1100 × 820 pixels at 150 pixels a side: about 15 tiles
    expect(explorerZoomLevel(0, 1100, 820, 150)).toBe(1);
    for (const l of [0, 0.4, 1, 2.7, 5]) expect(explorerZoomLevel(l + 1, 1100, 820, 150)).toBe(explorerZoomLevel(l, 1100, 820, 150) + 1);
    expect(explorerZoomLevel(0, 300, 200, 150)).toBe(0);
  });
});

describe('what the page asks the engine for', () => {
  it('the tile under the middle of the view: the first tile to begin with, and a tile of the supertile in view after zooming out', () => {
    const engine = new MetaEngine({ rule: RULE, combo: '110000001', unit: 150 });
    const first = engine.tileUnder(0, { x: 0, y: 0 });
    expect(first).not.toBeNull();
    expect(first!.exact).toBe(true);
    expect(first!.node.up).toEqual([]);
    expect(first!.node.type).toBe(engine.chain.typeAt(0));
    // a side to the right of the middle is the tile across an edge
    const next = engine.tileUnder(0, { x: -1.8 * 150, y: 0 })!;
    expect(next.exact).toBe(true);
    expect([0, 1, 2, 3, 4, 5].map((j) => nodeKey(across(engine.chain, 0, first!.node, j)!.node))).toContain(nodeKey(next.node));
    engine.setLevel(2);
    const far = engine.tileUnder(2.3, { x: 0, y: 0 })!;
    expect(far.exact).toBe(true);
    // zoomed out about the first tile, the middle is still in the first tile's level-3 supertile or one next to it
    expect(far.node.up.length).toBeLessThanOrEqual(4);
  });

  it('the traced strand\'s start as a line of a tile, whatever level it was tapped at', () => {
    const engine = new MetaEngine({ rule: RULE, combo: '110000001', unit: 150 });
    const follower = new Follower(engine);
    expect(follower.startLine()).toBeNull();
    const placed = engine.around(1, engine.camera(1, { x: 0, y: 0 }), 1000, 700);
    const p = placed.find((q) => q.node.up.length === 0)!;
    follower.pick(1, p.key, false, 0, 1.3);
    follower.walk(1, 2.5, null);
    const line = follower.startLine()!;
    expect(line.level).toBe(0);
    // it is a line of a tile of the supertile tapped
    const parent = parentOf(engine.chain, 1, parentOf(engine.chain, 0, line.node));
    expect(parent.up).toEqual(p.node.up);
    expect(engine.borders.state(0)[line.node.type].mate[line.a]).toBe(line.b);
  });
});
