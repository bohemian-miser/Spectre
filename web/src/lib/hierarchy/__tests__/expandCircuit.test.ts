import { describe, expect, it } from 'vitest';
import { compose } from '../../../pages/period/period';
import { chainNode, chainOf, childOf, linkOf, nodeKey, parentOf, type Chain, type ChainSpec, type Node } from '../../../pages/metaExplorer/address';
import { Layout } from '../../../pages/metaExplorer/layout';
import { cycleFrom } from '../../../pages/metaExplorer/view/circuitName';
import type { StrandSource } from '../../../pages/metaExplorer/follow';
import { baseLevels, setup, testAt } from '../../../pages/strongHarmonics/compute';
import { Borders } from '../borders';
import { circuitPieces, down, up } from '../climb';
import { depokedLevels } from '../depoke';
import { CircuitExpansion, Placer, fullLinesUsed, linesUsed, strongAt, type CircuitRef, type Depth, type Piece } from '../expandCircuit';
import { hausdorff, shapeOf } from '../shapeCompare';
import { NeighbourDependent, depokedCircuits, depokedTiles } from '../tileCount';

const CHAIN: ChainSpec = { leaf: 'Delta', links: [], seed: 7 };

/**
 * Circuits that close at level K through the children of the chain's
 * level-K supertile: the cycles of level-(K − 1) depoked lines that start
 * in one of them, as refs to their first line.
 */
function circuitsAt(rule: number[], combo: string, K: number, spec: ChainSpec = CHAIN, most = 3000): CircuitRef[] {
  const chain = chainOf(spec);
  const stack = depokedLevels(rule, combo);
  const top = chainNode(chain, K);
  const src = { chain, borders: { state: (l: number) => stack.state(l) }, lines: () => { throw new Error('not read'); } } as unknown as StrandSource;
  const seen = new Set<string>();
  const out: CircuitRef[] = [];
  for (const k of compose(stack.state(K - 1), top.type).kids) {
    const node = childOf(chain, K, top, k.slot)!;
    const mate = stack.state(K - 1)[node.type].mate;
    for (let a = 0; a < mate.length; a++) {
      if (seen.has(`${nodeKey(node)}|${Math.min(a, mate[a])}`)) continue;
      const cycle = cycleFrom(src, { level: K - 1, node, a, b: mate[a] }, most);
      if (!cycle) continue;
      for (const l of cycle) seen.add(`${nodeKey(l.node)}|${Math.min(l.a, l.b)}`);
      out.push({ rule, combo, chain: spec, level: K - 1, node: node.up.map((l) => l.slot), a });
    }
  }
  return out;
}

async function expandAll(x: CircuitExpansion): Promise<Depth[]> {
  const out = [x.first];
  while (out[out.length - 1].level >= 0) out.push((await x.expand(out[out.length - 1]))!);
  return out;
}

/** The tiles of the circuit through a tile line, from the full borders alone: climbed until it closes, then taken down. */
function rawCircuitTiles(rule: number[], combo: string, chain: Chain, node: Node, a: number): string[] {
  const b = new Borders(rule, combo);
  let level = 0, n = node, pos = a;
  for (;;) {
    const u = up(b, level, n.type, pos, linkOf(chain, level, n));
    n = parentOf(chain, level, n);
    if (u.closes) {
      const out: string[] = [];
      const walk = (lv: number, nd: Node, p: number): void => {
        if (lv === 0) { out.push(`${nodeKey(nd)}|${Math.min(p, b.state(0)[nd.type].mate[p])}`); return; }
        for (const c of down(b, lv - 1, nd.type, p)) walk(lv - 1, childOf(chain, lv, nd, c.slot)!, c.p);
      };
      for (const c of circuitPieces(b, level, n.type, u.circuit)) walk(level, childOf(chain, level + 1, n, c.slot)!, c.p);
      return out;
    }
    level++;
    pos = u.low;
  }
}

describe.each([
  { rule: [2, 5, 8], combo: '001010110' },
  { rule: [1, 2, 8], combo: '011100000' },
])('expanding circuits of $rule · $combo', ({ rule, combo }) => {
  for (const K of [3, 4]) {
    it(`circuits closing at L${K} expand to the raw circuit's tiles, closed at every depth`, async () => {
      const refs = circuitsAt(rule, combo, K);
      expect(refs.length).toBeGreaterThan(0);
      for (const ref of refs.slice(0, 6)) {
        const x = new CircuitExpansion(ref);
        const depths = await expandAll(x);
        const total = x.tiles();
        expect(depths.map((d) => d.level)).toEqual(Array.from({ length: K + 1 }, (_, i) => K - 1 - i));
        for (const d of depths) {
          // the counts of each depth add up to the circuit's
          expect(x.tilesOf(d.pieces)).toBe(total);
          // each line ends where the next starts, round to the first
          const c = x.curves(d), n = d.pieces.length;
          for (let k = 0; k < n; k++) {
            const m = (k + 1) % n;
            expect(Math.hypot(c[8 * k + 6] - c[8 * m], c[8 * k + 7] - c[8 * m + 1])).toBeLessThan(1e-9);
          }
          // the lines of each line of the depth above are one run, in its order
          for (let k = 1; k < n; k++) expect(d.parent[k] - d.parent[k - 1]).toBeGreaterThanOrEqual(0);
        }
        for (let i = 1; i < depths.length; i++) expect(depths[i].parent[depths[i].pieces.length - 1]).toBe(depths[i - 1].pieces.length - 1);
        const tiles = depths[depths.length - 1];
        expect(BigInt(tiles.pieces.length)).toBe(total);
        const mine = tiles.pieces.map(({ line: l }) => `${nodeKey(l.node)}|${Math.min(l.a, l.b)}`).sort();
        const raw = rawCircuitTiles(rule, combo, x.chain, tiles.pieces[0].line.node, tiles.pieces[0].line.a).sort();
        expect(mine).toEqual(raw);
      }
    }, 300000);
  }
});

describe('expanding some lines only', () => {
  it.each([
    { rule: [2, 5, 8], combo: '001010110', K: 4, k: 0 },
    { rule: [0, 1, 2, 3, 4, 5, 6, 8], combo: '400420040', K: 3, k: 1 },
  ])('$rule · $combo: leaves a closed chain of lines at mixed levels, with the same tiles, down to the tiles', ({ rule, combo, K, k }) => {
    const x = new CircuitExpansion(circuitsAt(rule, combo, K)[k]);
    const total = x.tiles();
    let pieces: Piece[] = x.firstPieces();
    for (let round = 0; pieces.some((p) => p.level >= 0); round++) {
      // every other piece above the tiles, by place round the circuit
      pieces = pieces.flatMap((p, k) => (p.level >= 0 && (k + round) % 2 === 0 ? x.children(p) : [p]));
      const c = x.pieceCurves(pieces), n = pieces.length;
      for (let k = 0; k < n; k++) {
        const m = (k + 1) % n;
        expect(Math.hypot(c[8 * k + 6] - c[8 * m], c[8 * k + 7] - c[8 * m + 1])).toBeLessThan(1e-9);
      }
      expect(x.tilesOf(pieces)).toBe(total);
    }
    expect(BigInt(pieces.length)).toBe(total);
  }, 300000);
});

describe('01234568 · 400420040, where the counts depend on what lies across', () => {
  it('counts each circuit in its own tiling: expanded to the tiles, it has that many', async () => {
    const rule = [0, 1, 2, 3, 4, 5, 6, 8], combo = '400420040';
    expect(() => depokedTiles(rule, combo, 1)).toThrow(NeighbourDependent);
    let checked = 0;
    for (const K of [2, 3]) {
      for (const ref of circuitsAt(rule, combo, K).slice(0, 6)) {
        const x = new CircuitExpansion(ref);
        const depths = await expandAll(x);
        const tiles = depths[depths.length - 1];
        expect(x.tiles()).toBe(BigInt(tiles.pieces.length));
        const mine = tiles.pieces.map(({ line: l }) => `${nodeKey(l.node)}|${Math.min(l.a, l.b)}`).sort();
        expect(mine).toEqual(rawCircuitTiles(rule, combo, x.chain, tiles.pieces[0].line.node, tiles.pieces[0].line.a).sort());
        // every depth counts the same in this tiling
        for (const d of depths.slice(0, -1)) expect(x.tilesOf(d.pieces)).toBe(x.tiles());
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
  }, 600000);
});

describe('128 · 010100000', () => {
  it('has no circuit at any level to 8, depoked: only its endless strand, so nothing to expand', () => {
    for (let l = 0; l <= 8; l++) expect(depokedCircuits([1, 2, 8], '010100000', l)).toHaveLength(0);
  });
});

describe('placement', () => {
  it("agrees with the Meta Explorer's layout of each level, hexagons and clusters", () => {
    const chain = chainOf(CHAIN);
    const p = new Placer(chain, 4);
    const norm = (m: { r: number; a: number; b: number }) => ({ r: m.r, a: m.a + 0, b: m.b + 0 });
    for (let level = 0; level <= 3; level++) {
      const lay = new Layout(chain, level);
      lay.ensure(0, 0, 12);
      for (const pl of lay.byKey.values()) {
        expect(norm(p.at(level, pl.node))).toEqual(norm(pl.at));
        if (level > 0) expect(p.cluster(level, pl.node)).toEqual(norm(pl.cluster!));
      }
    }
  });
});

/** The circuit of `tiles` tiles closing at level K through the children of the level-K supertile of the first seed's chain that has one there. */
function findCircuit(rule: number[], combo: string, K: number, tiles: bigint): CircuitExpansion {
  for (let seed = 1; seed < 40; seed++) {
    for (const ref of circuitsAt(rule, combo, K, { leaf: 'Delta', links: [], seed })) {
      const x = new CircuitExpansion(ref);
      if (x.tiles() === tiles) return x;
    }
  }
  throw new Error(`no ${tiles}-tile circuit closing at L${K}`);
}

/** The Strong harmonics page's verdict: the lowest level its test passes at for the circuit of that length. */
function pageFrom(rule: number[], combo: string, length: number): number {
  const s = setup(combo, rule, 6);
  const c = s.circuits.find((x) => x.length === length)!;
  return baseLevels(s, c).map((k) => testAt(s, c, k)).find((r) => r.strong)!.k;
}

describe('the exact harmonic test', () => {
  it.each([
    { rule: [1, 2, 8], combo: '011100000', K: 4, tiles: 2958, from: 1 },
    { rule: [0, 2, 3, 4, 6, 8], combo: '110000001', K: 4, tiles: 57, from: 2 },
  ])('$rule · $combo, the $tiles-tile circuit: on the full metatiles it is harmonic from L$from, as on the Strong harmonics page', async ({ rule, combo, K, tiles, from }) => {
    expect(pageFrom(rule, combo, tiles)).toBe(from);
    const x = findCircuit(rule, combo, K, BigInt(tiles));
    const depths = await expandAll(x);
    const full = fullLinesUsed(x, depths[depths.length - 1]);
    const pass = full.levels.slice(0, -1).map((u, k) => strongAt((l) => full.borders.state(l), k, u));
    expect(pass.indexOf(true)).toBe(from);
    expect(pass.slice(from).every(Boolean)).toBe(true);
    // on the depoked lines it passes at every level above the tiles
    const stack = depokedLevels(rule, combo);
    const dep = depths.filter((d) => d.level >= 0);
    expect(dep.map((d) => strongAt((l) => stack.state(l), d.level, linesUsed(d.pieces)))).toEqual(dep.map((d) => d.level > 0));
  }, 300000);
});

describe('shapes', () => {
  it('the drawing settles: the last two depths are nearer each other than the last is to the first', async () => {
    const x = new CircuitExpansion(circuitsAt([2, 5, 8], '001010110', 4)[0]);
    const depths = await expandAll(x);
    const shapes = depths.map((d) => shapeOf(x.curves(d), 256));
    const n = shapes.length;
    expect(hausdorff(shapes[n - 1], shapes[n - 2])).toBeLessThan(hausdorff(shapes[n - 1], shapes[0]));
  }, 300000);

  it('a drawing moved and scaled is the same shape', () => {
    const c = new CircuitExpansion(circuitsAt([2, 5, 8], '001010110', 3)[0]).curves(new CircuitExpansion(circuitsAt([2, 5, 8], '001010110', 3)[0]).first);
    const moved = c.map((v, i) => (i % 2 === 0 ? 3 * v + 5 : 3 * v - 2));
    expect(hausdorff(shapeOf(c, 128), shapeOf(moved, 128))).toBeLessThan(1e-9);
  });
});
