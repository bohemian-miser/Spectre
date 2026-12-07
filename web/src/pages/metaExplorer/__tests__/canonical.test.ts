import { describe, expect, it } from 'vitest';
import { HEX_TYPES, childType, type HexType } from '../../../core';
import { across, chainNode, childOf, nodeKey, periodicChain, seededChain, type Chain, type Node } from '../address';
import {
  TERMS, canonicalSim, centreInCluster, chainCluster, chainThrough, constants, frameSim, hexagonCentre, hexagonInCluster, internal, internalOfChild, linksAbove, patches, positionOf, type C,
} from '../canonical';
import { Borders } from '../borders';
import { leastMeshArea } from '../check';
import { buildCluster } from '../cluster';
import { Layout, type Placed } from '../layout';
import { IDENTITY, STEP, facing, fx, fy, mod6, turn, type Fine } from '../lattice';
import { LINE_COMBO, LINE_RULE, lineChain } from '../line';
import { INFLATION, SCALE, clusterShape, handAt, type Sim } from '../shape';
import { COMBOS, RULE } from './helpers';

const R3 = Math.sqrt(3), R15 = Math.sqrt(15);
const OMEGA: C = [1 / 2, R3 / 2];
const mul = (p: C, q: C): C => [p[0] * q[0] - p[1] * q[1], p[0] * q[1] + p[1] * q[0]];
const sub = (p: C, q: C): C => [p[0] - q[0], p[1] - q[1]];
const plus = (p: C, q: C): C => [p[0] + q[0], p[1] + q[1]];
const conj = (p: C): C => [p[0], -p[1]];
const abs = (p: C): number => Math.hypot(p[0], p[1]);
const unit = (k: number): C => [Math.cos((k * Math.PI) / 3), Math.sin((k * Math.PI) / 3)];
const lattice = (p: Fine): C => [fx(p), fy(p)];
const apply = (s: Sim, z: C): C => [s.re * z[0] - s.im * z[1] + s.cx, s.im * z[0] + s.re * z[1] + s.cy];

/** a and its conjugate under √15 ↦ −√15. */
const A: C = [3 / 2 + R15 / 3, -R3 / 6], A_STAR: C = [3 / 2 - R15 / 3, -R3 / 6];

/** The page's chain (seed 7), the chains the morph tests use, and the infinite line's. */
const CHAINS: readonly [string, () => Chain][] = [
  ['023468 · 110000001, seed 7', () => seededChain('Delta', 7)],
  ['seed 5', () => seededChain('Delta', 5)],
  ['seed 11', () => seededChain('Delta', 11)],
  ['the infinite line 128 · 010100000', lineChain],
];

/** The slots of a node and its ancestors up to a fixed level: one name for a supertile whatever chain it is reached from. */
const fullKey = (chain: Chain, level: number, node: Node, top: number): string => {
  const at = linksAbove(chain, level, node);
  const out: number[] = [];
  for (let i = 0; level + i < top; i++) out.push(at(i).slot);
  return out.join('.');
};

describe('the substitution in integers', () => {
  const ps = patches(8);

  it('a child is turned against its parent by one number per slot, whatever the types, the other way at even depth', () => {
    const k = constants();
    expect(k.turn).toEqual([5, 0, 0, 1, 2, 2, 3, 1]);
    for (let n = 1; n <= 8; n++) for (const type of HEX_TYPES) for (let s = 0; s < 8; s++) {
      if (!childType(type, s)) continue;
      expect(ps[n].offsets![type][s]!.r).toBe(n % 2 ? k.turn[s] : mod6(-k.turn[s]));
    }
    // depth 1 is the cluster the page draws
    for (const type of HEX_TYPES) for (let s = 0; s < 8; s++) {
      if (!childType(type, s)) continue;
      const m = clusterShape(type, 1).child[s]!, o = ps[1].offsets![type][s]!;
      expect([m.r, m.a, m.b]).toEqual([o.r, o.a, o.b]);
    }
  });

  it('corners obey c(n + 6) = 9·c(n + 4) − 9·c(n + 2) + c(n), exactly: the roots are 4 + √15, 1 and 4 − √15', () => {
    for (const n of [0, 1, 2]) for (const type of HEX_TYPES) for (let j = 0; j < 6; j++) {
      const c = (m: number): Fine => ps[m].corners[type][j];
      expect(c(n + 6).a - 9 * c(n + 4).a + 9 * c(n + 2).a - c(n).a).toBe(0);
      expect(c(n + 6).b - 9 * c(n + 4).b + 9 * c(n + 2).b - c(n).b).toBe(0);
    }
  });

  it('measured between anchors (−ω/2 in each frame), offsets obey k(n + 4) = 8·k(n + 2) − k(n), exactly', () => {
    // twice the offset between anchors: 2k + ω − e^(iπr/3)·ω, an integer point
    const twice = (n: number, type: HexType, s: number): Fine => {
      const o = ps[n].offsets![type][s]!;
      const w = turn({ a: 0, b: 1 }, o.r);
      return { a: 2 * o.a - w.a, b: 2 * o.b + 1 - w.b };
    };
    for (const n of [1, 2, 3, 4]) for (const type of HEX_TYPES) for (let s = 0; s < 8; s++) {
      if (!childType(type, s)) continue;
      const x = twice(n, type, s), y = twice(n + 2, type, s), z = twice(n + 4, type, s);
      expect([z.a - 8 * y.a + x.a, z.b - 8 * y.b + x.b]).toEqual([0, 0]);
    }
  });
});

describe('the constants in closed form', () => {
  const k = constants();
  const near = (got: C, want: C): void => expect(abs(sub(got, want))).toBeLessThan(1e-12);

  it('grow = a·ω with a = 3/2 + √15/3 − i√3/6, the page\'s INFLATION; shrink = a*·ω with a* = 3/2 − √15/3 − i√3/6', () => {
    near(A, [INFLATION.re, INFLATION.im]);
    near(k.grow, mul(A, OMEGA));
    near(k.shrink, mul(A_STAR, OMEGA));
    expect(abs(A) ** 2).toBeCloseTo(4 + R15, 12);
    expect(abs(A_STAR) ** 2).toBeCloseTo(4 - R15, 12);
    // a·a* = conj(ω), a + a* = 3 − i/√3, a − a* = 2√15/3
    near(mul(A, A_STAR), conj(OMEGA));
    near(plus(A, A_STAR), [3, -1 / R3]);
    near(sub(A, A_STAR), [(2 * R15) / 3, 0]);
  });

  it('the turn `clusterShape` finds by fitting corners is 0 for every type and hand: the linear part is a or conj(a), turned as the cluster is', () => {
    for (const type of HEX_TYPES) for (const hand of [1, -1]) expect(clusterShape(type, hand).turn).toBe(0);
    for (const seed of [1, 7, 23]) for (const M of [1, 2, 3, 4]) {
      const chain = seededChain('Delta', seed);
      const sim = canonicalSim(chain, M), r = chainCluster(chain, M).r;
      const want = mul(handAt(M - 1) > 0 ? A : conj(A), unit(r));
      near([sim.re, sim.im], want);
    }
  });

  it('anchor = −ω/2 and base = (a − ω)/2', () => {
    near(k.anchor, [-1 / 4, -R3 / 4]);
    near(k.base, [(A[0] - OMEGA[0]) / 2, (A[1] - OMEGA[1]) / 2]);
  });

  it('kappa depends on the slot alone: kappa = P/4 + Q·√15/60 with P and Q integer points', () => {
    // (P, Q) by slot, each as [a, b] for a + b·ω
    const TABLE: readonly [[number, number], [number, number]][] = [
      [[-3, 5], [13, -23]], [[0, 0], [0, 0]], [[-2, -2], [12, 6]], [[3, -4], [-11, 16]],
      [[5, -1], [-21, 3]], [[9, -3], [-39, 15]], [[6, 2], [-26, -8]], [[3, 2], [-11, -2]],
    ];
    for (const type of HEX_TYPES) for (let s = 0; s < 8; s++) {
      if (!childType(type, s)) continue;
      const [p, q] = TABLE[s];
      const P = lattice({ a: p[0], b: p[1] }), Q = lattice({ a: q[0], b: q[1] });
      near(k.kappa[type][s]!, [P[0] / 4 + (Q[0] * R15) / 60, P[1] / 4 + (Q[1] * R15) / 60]);
    }
  });

  it('a chain with a period has a closed form: all slot 1 gives 0, and the line\'s chain gives ω·a*·ω·conj(kappa₇)/(1 − ω/λ)', () => {
    const tower = periodicChain('Delta', [], [{ slot: 1, parent: 'Delta' }]);
    near(internal((i) => tower.linkAt(i)), [0, 0]);
    near(centreInCluster([0, 0], 1), k.base);
    // X = shrink·conj(X′), X′ = conj(ω)·(kappa₇ + shrink·conj(X)), so X·(1 − ω/λ) = shrink·ω·conj(kappa₇)
    const line = lineChain();
    const top = mul(mul(k.shrink, OMEGA), conj(k.kappa.Delta[7]!));
    const den: C = [1 - OMEGA[0] / k.lambda, -OMEGA[1] / k.lambda];
    const d = den[0] * den[0] + den[1] * den[1];
    near(internal((i) => line.linkAt(i)), [(top[0] * den[0] + top[1] * den[1]) / d, (top[1] * den[0] - top[0] * den[1]) / d]);
  });
});

describe('Perron–Frobenius', () => {
  // counts[parent][child]: how many children of each type
  const counts = HEX_TYPES.map((p) => HEX_TYPES.map((c) => [0, 1, 2, 3, 4, 5, 6, 7].filter((s) => childType(p, s) === c).length));

  it('the substitution matrix has leading eigenvalue 4 + √15 = |a|², the mean number of children', () => {
    // frequencies f: f·counts = λ·f, by iteration
    let f = HEX_TYPES.map(() => 1 / 9), lambda = 0;
    for (let it = 0; it < 200; it++) {
      const g = HEX_TYPES.map((_, c) => f.reduce((sum, fp, p) => sum + fp * counts[p][c], 0));
      lambda = g.reduce((x, y) => x + y, 0);
      f = g.map((x) => x / lambda);
    }
    expect(lambda).toBeCloseTo(4 + R15, 12);
    expect(lambda).toBeCloseTo(constants().lambda, 12);
    expect(lambda).toBeCloseTo(abs(constants().grow) ** 2, 12);
    const children = f.reduce((sum, fp, p) => sum + fp * counts[p].reduce((x, y) => x + y, 0), 0);
    expect(children).toBeCloseTo(4 + R15, 12);
    // Gamma is the type with seven children: its frequency is 8 − λ = 4 − √15
    expect(f[HEX_TYPES.indexOf('Gamma')]).toBeCloseTo(4 - R15, 12);
  });

  it('counted with their turns, supertiles cancel: the turned matrix grows by less than 10 per two levels against (4 + √15)² ≈ 62', () => {
    const k = constants();
    for (const q of [1, 2, 3, 4, 5]) {
      // T[p][c] = sum over slots of e^(iπ·q·turn/3); two levels are T·conj(T) since the turn alternates
      const T = HEX_TYPES.map((p) => HEX_TYPES.map((c) => [0, 1, 2, 3, 4, 5, 6, 7].filter((s) => childType(p, s) === c).reduce<C>((z, s) => plus(z, unit(q * k.turn[s])), [0, 0])));
      const times = (X: C[][], Y: C[][]): C[][] => X.map((row) => Y[0].map((_, j) => row.reduce<C>((z, x, i) => plus(z, mul(x, Y[i][j])), [0, 0])));
      const two = times(T, T.map((row) => row.map(conj)));
      let P = two;
      const N = 24;
      for (let i = 1; i < N; i++) P = times(P, two);
      // the spectral radius is at most ‖two^N‖^(1/N) in any norm
      const rowSum = Math.max(...P.map((row) => row.reduce((x, z) => x + abs(z), 0)));
      expect(rowSum ** (1 / N)).toBeLessThan(10);
    }
  });
});

describe('the hexagon from the address', () => {
  it('the series converges: links past TERMS change nothing, and a child follows from its parent', () => {
    for (const seed of [1, 7, 23]) {
      const chain = seededChain('Delta', seed);
      const at = (i: number) => chain.linkAt(i);
      const x = internal(at), longer = internal(at, TERMS + 20);
      expect(abs(sub(x, longer))).toBeLessThan(1e-15);
      const parent = internal((i) => chain.linkAt(i + 1));
      expect(abs(sub(x, internalOfChild(parent, chain.linkAt(0))))).toBeLessThan(1e-15);
    }
  });

  for (const [name, make] of CHAINS) {
    it(`${name}: at levels 0 to 6 every hexagon is where its own address puts it, neighbours are one lattice step apart, and no hexagon is far from its children`, () => {
      const k = constants();
      // |centre − base| ≤ |a − a*|·max|kappa|/(1 − |a*|)
      let kmax = 0;
      for (const type of HEX_TYPES) for (const z of k.kappa[type]) if (z) kmax = Math.max(kmax, abs(z));
      const fromBase = (abs(sub(k.grow, k.shrink)) * kmax) / (1 - abs(k.shrink));
      const chain = make();
      for (let L = 0; L <= 6; L++) {
        const M = L + 1, layout = new Layout(chain, M), sim = canonicalSim(chain, M), childHand = handAt(L);
        const placed = layout.within(0, 0, 16);
        expect(placed.length).toBeGreaterThan(250);
        const centre = new Map<string, C>();
        for (const p of placed) centre.set(p.key, hexagonCentre(chain, M, p.node, p.cluster!));
        let worst = 0, pairs = 0;
        for (const p of placed) {
          const own = centre.get(p.key)!;
          // the lattice of level M under the one similarity
          expect(abs(sub(apply(sim, lattice(p.at)), own))).toBeLessThan(1e-9);
          // and the whole hexagon, corners too, from the supertile alone: cluster ∘ hexagonInCluster = sim ∘ at
          const local = hexagonInCluster(internal(linksAbove(chain, M, p.node)), childHand);
          for (const z of [[1, 0], [0, 1]] as C[]) {
            const viaSim = apply(sim, plus(mul(unit(p.at.r), z), lattice(p.at)));
            const viaCluster = plus(mul(unit(p.cluster!.r), apply(local, z)), lattice(p.cluster!));
            expect(abs(sub(viaSim, viaCluster))).toBeLessThan(1e-9);
          }
          // neighbours, each from its own address: exactly one step of the level-M lattice apart
          for (let j = 0; j < 6; j++) {
            const nb = across(chain, M, p.node, j);
            const q = nb && layout.byKey.get(nodeKey(nb.node));
            if (!q || !centre.has(q.key)) continue;
            const d = facing(p.at, layout.hand, j);
            const step = lattice(STEP[d]);
            const want: C = [sim.re * step[0] - sim.im * step[1], sim.im * step[0] + sim.re * step[1]];
            expect(abs(sub(sub(centre.get(q.key)!, own), want))).toBeLessThan(1e-9);
            pairs++;
          }
          // against the mean of its children's centres, in child sides
          const shape = clusterShape(p.node.type, childHand);
          const c = Math.cos((p.cluster!.r * Math.PI) / 3), s = Math.sin((p.cluster!.r * Math.PI) / 3);
          const mean: C = [c * shape.mx - s * shape.my + fx(p.cluster!), s * shape.mx + c * shape.my + fy(p.cluster!)];
          worst = Math.max(worst, abs(sub(own, mean)));
          // the proved bound: within `fromBase` of the base point of its cluster
          const base = centreInCluster([0, 0], childHand);
          const b: C = [c * base[0] - s * base[1] + fx(p.cluster!), s * base[0] + c * base[1] + fy(p.cluster!)];
          expect(abs(sub(own, b))).toBeLessThanOrEqual(fromBase);
        }
        expect(pairs).toBeGreaterThan(1200);
        // the bound over every address (CANONICAL.md, Theorem 3): 1.134, for a Gamma
        expect(worst).toBeLessThan(1.134);
      }
    });
  }

  it('a tile is within D/(SCALE − 1) < 2.35 hexagon sides of the centre of its level-M hexagon, at every M', () => {
    const k = constants();
    let kmax = 0;
    for (const type of HEX_TYPES) for (const z of k.kappa[type]) if (z) kmax = Math.max(kmax, abs(z));
    const fromBase = (abs(sub(k.grow, k.shrink)) * kmax) / (1 - abs(k.shrink));
    // D: the most a hexagon's centre can be from one of its children's
    let D = 0;
    for (const type of HEX_TYPES) for (const m of clusterShape(type, 1).child) if (m) D = Math.max(D, abs(sub(k.base, lattice(m))) + fromBase);
    expect(D / (SCALE - 1)).toBeLessThan(2.35);
    for (const [, make] of CHAINS) for (const seed of [0, 1, 2, 3]) {
      // other tiles of the same tiling: roots a few steps away
      const chain = seed === 0 ? make() : chainThrough(make(), 0, new Layout(make(), 0).within(0, 0, 4 + seed)[5 * seed].node);
      for (let M = 1; M <= 24; M++) {
        const p = positionOf(chain, M);
        expect(abs(p)).toBeLessThanOrEqual((D * (SCALE ** M - 1)) / (SCALE - 1));
      }
    }
  });
});

describe('the morph over every placement', () => {
  it('no triangle folds at any t, for each type with its hexagon at the ends of the range its addresses give: levels 0→1 to 2→3', () => {
    let built = 0, least = Infinity;
    // per type: 300 addresses, and of those the ones furthest out in twelve directions
    const picks = new Map<HexType, C[]>();
    for (const T of HEX_TYPES) {
      const xs: C[] = [];
      for (let seed = 1; seed <= 300; seed++) { const chain = seededChain(T, seed); xs.push(internal((i) => chain.linkAt(i))); }
      const out: C[] = [];
      for (let d = 0; d < 12; d++) {
        const ux = Math.cos((d * Math.PI) / 6), uy = Math.sin((d * Math.PI) / 6);
        out.push(xs.reduce((best, x) => (x[0] * ux + x[1] * uy > best[0] * ux + best[1] * uy ? x : best)));
      }
      picks.set(T, out);
    }
    for (const [rule, combo] of [[RULE, COMBOS[0]], [LINE_RULE, LINE_COMBO]] as const) {
      const borders = new Borders(rule, combo);
      for (let level = 0; level < 3; level++) for (const T of HEX_TYPES) for (const x of picks.get(T)!) {
        const hand = handAt(level + 1);
        const cl = buildCluster(borders, { key: T, node: { type: T, up: [] }, type: T, level, at: IDENTITY, hand, cluster: IDENTITY, sim: hexagonInCluster(x, -hand), samples: 4 });
        const worst = leastMeshArea(cl);
        expect(worst.area, `${T} level ${level} ${combo}: triangle ${worst.tri} at t = ${worst.t}`).toBeGreaterThan(0);
        least = Math.min(least, worst.area);
        built++;
      }
    }
    expect(built).toBe(2 * 3 * 9 * 12);
    // measured: 0.007
    expect(least).toBeGreaterThan(0);
  }, 240_000);
});

describe('no root', () => {
  const TOP = 24;
  /** The map from the frame of level M rooted at b to the frame rooted at a: where a's layout puts b's supertile. */
  const between = (a: Chain, b: Chain, M: number, reach: number): { layout: Layout; turn: number; shift: C } => {
    const layout = new Layout(a, M);
    const want = fullKey(b, M, chainNode(b, M), TOP);
    const hit = layout.within(0, 0, reach).find((p) => fullKey(a, M, p.node, TOP) === want);
    if (!hit) throw new Error(`level ${M}: the other root is out of reach`);
    return { layout, turn: hit.at.r, shift: lattice(hit.at) };
  };
  const g = (f: { turn: number; shift: C }, z: C): C => plus(mul(unit(f.turn), z), f.shift);

  for (const [name, make] of CHAINS) {
    it(`${name}: another root gives the same similarity between levels and the same hexagons, to 1e-9`, () => {
      const a = make();
      // the other root: a tile 30 cells away, and a level-2 supertile 5 cells away
      for (const [level, far] of [[0, 30], [2, 5]] as const) {
        const ring = far * R3;
        const off = (p: Placed): number => Math.abs(Math.hypot(fx(p.at), fy(p.at)) - ring);
        const node = new Layout(a, level).within(0, 0, ring + 2).reduce((best, p) => (off(p) < off(best) ? p : best)).node;
        const b = chainThrough(a, level, node);
        // the two roots are joined well below TOP, so `fullKey` names a supertile the same from either
        expect(node.up.length + level).toBeLessThan(TOP - 8);
        const reach = (M: number): number => (ring + 3) * SCALE ** (level - M) + 6;
        const tile = between(a, b, 0, reach(0));
        let lower = tile, shared = 0;
        for (let M = 1; M <= 7; M++) {
          const upper = between(a, b, M, reach(M));
          const sa = canonicalSim(a, M), sb = canonicalSim(b, M);
          // one map: frame M of b → frame M − 1 of b → of a, and frame M of b → of a → frame M − 1 of a
          for (const z of [[0, 0], [1, 0], [0, 1]] as C[]) expect(abs(sub(g(lower, apply(sb, z)), apply(sa, g(upper, z))))).toBeLessThan(1e-9);
          // the same hexagons in one frame, the tile frame of a
          const Sa = frameSim(a, M), Sb = frameSim(b, M);
          const mine = new Map<string, Placed>();
          for (const p of upper.layout.within(upper.shift[0], upper.shift[1], 12)) mine.set(fullKey(a, M, p.node, TOP), p);
          for (const q of new Layout(b, M).within(0, 0, 8)) {
            const p = mine.get(fullKey(b, M, q.node, TOP));
            expect(p, `level ${M}: ${q.key}`).toBeDefined();
            expect(abs(sub(apply(Sa, lattice(p!.at)), g(tile, apply(Sb, lattice(q.at)))))).toBeLessThan(1e-9);
            shared++;
          }
          lower = upper;
        }
        expect(shared).toBeGreaterThan(500);
      }
    }, 120_000);
  }

  it('the mean of (hexagon − mean of its children) over the level-1 supertiles of a level-(1 + n) supertile shrinks as 1/√(their number)', () => {
    const chain = seededChain('Delta', 7);
    const layout = new Layout(chain, 1), sim = canonicalSim(chain, 1);
    const means: number[] = [];
    for (const n of [1, 2, 3, 4]) {
      // the level-1 descendants of the chain's level-(1 + n) supertile
      let nodes: Node[] = [chainNode(chain, 1 + n)];
      for (let m = 1 + n; m > 1; m--) nodes = nodes.flatMap((x) => [0, 1, 2, 3, 4, 5, 6, 7].map((s) => childOf(chain, m, x, s)).filter((c): c is Node => c !== null));
      layout.ensure(0, 0, 4 * SCALE ** n + 4);
      let sx = 0, sy = 0;
      for (const node of nodes) {
        const p = layout.byKey.get(nodeKey(node));
        expect(p, nodeKey(node)).toBeDefined();
        const shape = clusterShape(node.type, 1);
        const c = Math.cos((p!.cluster!.r * Math.PI) / 3), s = Math.sin((p!.cluster!.r * Math.PI) / 3);
        const h = apply(sim, lattice(p!.at));
        sx += h[0] - (c * shape.mx - s * shape.my + fx(p!.cluster!));
        sy += h[1] - (s * shape.mx + c * shape.my + fy(p!.cluster!));
      }
      means.push(Math.hypot(sx, sy) / nodes.length);
      // measured: 0.74, 0.53, 0.21 and 0.50 over √(the number)
      expect(means[n - 1]).toBeLessThan(1 / Math.sqrt(nodes.length));
    }
    expect(means.map((m) => m < 0.3)).toEqual([true, true, true, true]);
    expect(means[3]).toBeLessThan(means[0] / 30);
  }, 120_000);
});
