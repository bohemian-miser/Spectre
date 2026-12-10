/**
 * The crossing graph of a level just before its first corner step: every
 * crossing of the nine metatiles is a node; a line inside a metatile links
 * its two crossings, and two crossings that lie on each other where two
 * edges meet (`adjacencies`) are linked across. A breadth-first search from
 * one crossing of the ring of the class the step takes off finds exactly
 * the ring: a closed component, every configuration's three arcs a circle
 * in it, so the step takes it all off.
 */
import { HEX_TYPES, type HexType } from '../../core';
import { Borders } from '../../lib/hierarchy/borders';
import { cornerClasses, cornerName, cornerStep, configName, type CornerClass } from '../../lib/hierarchy/corners';
import { depokeSteps, type DepokeIteration } from '../../lib/hierarchy/depoke';
import { tileColor } from '../../lib/palette';
import { adjacencies } from '../harmonicProof/adjacency';
import type { State } from '../period/period';
import { offsetsOf } from '../depoke/model';

export type LinkKind = 'line' | 'across';
export interface GraphNode { readonly id: string; readonly type: HexType; readonly edge: number; readonly i: number; readonly m: number }
export interface GraphLink { readonly a: string; readonly b: string; readonly kind: LinkKind }
/** One node of a search, in the order found: the node it was found from, and every link checked from it. */
export interface Visit { readonly node: string; readonly parent: string | null; readonly kind: LinkKind | null; readonly checked: readonly { readonly to: string; readonly kind: LinkKind; readonly fresh: boolean }[] }
export interface RingCorner { readonly corner: string; readonly at: readonly [string, string] | null; readonly arc: boolean }

export interface CornerGraph {
  readonly rule: string;
  readonly combo: string;
  readonly level: number;
  readonly types: readonly { readonly type: HexType; readonly color: string }[];
  readonly nodes: readonly GraphNode[];
  readonly edges: readonly GraphLink[];
  /** The class the first corner step takes off. */
  readonly cls: { readonly corners: readonly string[]; readonly ring: readonly RingCorner[] };
  readonly tree: readonly Visit[];
  readonly component: readonly string[];
  /** Per configuration of the class: tile by tile its arc, then the link across to the next tile. */
  readonly circles: readonly { readonly config: string; readonly cycle: readonly GraphLink[] }[];
  /** Whether the library's corner step takes off exactly the component. */
  readonly libraryAgrees: boolean;
  /** Whether every two crossings of the component are linked. */
  readonly isClique: boolean;
}

export function cornerGraph(rule: readonly number[], combo: string, level: number): CornerGraph {
  const steps = Object.fromEntries(HEX_TYPES.map((T) => [T, depokeSteps(rule, combo, level, T, { corners: 'circles' })])) as Record<HexType, DepokeIteration[]>;
  const k = steps[HEX_TYPES[0]].findIndex((_, i) => HEX_TYPES.some((T) => steps[T][i]?.corners?.length));
  if (k < 0) throw new Error(`${rule.join('')} · ${combo} level ${level}: no corner step`);
  const raw = new Borders(rule, combo).state(level);
  const before = Object.fromEntries(HEX_TYPES.map((T) => [T, k === 0 ? raw[T] : steps[T][k - 1].state])) as unknown as State;
  const O = Object.fromEntries(HEX_TYPES.map((T) => [T, offsetsOf(before[T].perEdge)])) as Record<HexType, number[]>;
  const id = (T: HexType, p: number): string => `${T}:${p}`;

  const nodes: GraphNode[] = [];
  for (const T of HEX_TYPES) before[T].perEdge.forEach((m, e) => { for (let i = 0; i < m; i++) nodes.push({ id: id(T, O[T][e] + i), type: T, edge: e, i, m }); });

  const adj = new Map<string, { to: string; kind: LinkKind }[]>(nodes.map((n) => [n.id, []]));
  const edges: GraphLink[] = [];
  const seen = new Set<string>();
  const link = (a: string, b: string, kind: LinkKind): void => {
    const key = `${[a, b].sort().join('|')}|${kind}`;
    if (seen.has(key)) return;
    seen.add(key);
    edges.push({ a, b, kind });
    adj.get(a)!.push({ to: b, kind });
    if (a !== b) adj.get(b)!.push({ to: a, kind });
  };
  for (const T of HEX_TYPES) before[T].mate.forEach((q, p) => { if (p < q) link(id(T, p), id(T, q), 'line'); });
  for (const a of adjacencies()) {
    const m = before[a.T].perEdge[a.j], n = before[a.U].perEdge[a.jj];
    if (m !== n) throw new Error(`${a.T}.${a.j} has ${m} crossings against ${n} of ${a.U}.${a.jj}`);
    for (let i = 0; i < m; i++) link(id(a.T, O[a.T][a.j] + i), id(a.U, O[a.U][a.jj] + m - 1 - i), 'across');
  }

  // the ring: on every corner of the class, the last crossing of edge c and the first of edge c + 1
  const ringOf = (cls: CornerClass): RingCorner[] => cls.corners.map((c) => {
    const b = before[c.type], o = O[c.type], c1 = (c.corner + 1) % 6;
    if (!b.perEdge[c.corner] || !b.perEdge[c1]) return { corner: cornerName(c), at: null, arc: false };
    const p = o[c.corner + 1] - 1, q = o[c1];
    return { corner: cornerName(c), at: [id(c.type, p), id(c.type, q)], arc: b.mate[p] === q };
  });
  const search = (start: string): Visit[] => {
    const order: Visit[] = [], found = new Set([start]);
    const queue: Omit<Visit, 'checked'>[] = [{ node: start, parent: null, kind: null }];
    while (queue.length) {
      const x = queue.shift()!;
      const checked = adj.get(x.node)!.map((y) => {
        const fresh = !found.has(y.to);
        if (fresh) { found.add(y.to); queue.push({ node: y.to, parent: x.node, kind: y.kind }); }
        return { to: y.to, kind: y.kind, fresh };
      });
      order.push({ ...x, checked });
    }
    return order;
  };

  const step = cornerStep(before);
  if (!step) throw new Error('no corner step');
  const T0 = HEX_TYPES.find((T) => step.types[T].corners.length)!, c0 = step.types[T0].corners[0].corner;
  const classes = cornerClasses();
  const cls = classes.find((x) => x.corners.some((c) => c.type === T0 && c.corner === c0))!, ring = ringOf(cls);
  const ringSet = new Set(ring.flatMap((r) => r.at ?? []));
  const tree = search(ring.find((r) => r.at)!.at![0]);
  const component = tree.map((x) => x.node);

  const circles = cls.configs.map((g) => {
    const cycle: GraphLink[] = [];
    g.forEach((c, i) => {
      const d = g[(i + 1) % 3], o = O[c.type], c1 = (c.corner + 1) % 6;
      const p = id(c.type, o[c.corner + 1] - 1), q = id(c.type, o[c1]), next = id(d.type, O[d.type][d.corner + 1] - 1);
      cycle.push({ a: p, b: q, kind: 'line' }, { a: q, b: next, kind: 'across' });
    });
    if (!cycle.every((e) => adj.get(e.a)!.some((y) => y.to === e.b && y.kind === e.kind))) throw new Error(`${configName(g)}: the circle is not in the graph`);
    return { config: configName(g), cycle };
  });

  const removed = HEX_TYPES.flatMap((T) => step.types[T].corners.filter((r) => cls.corners.some((c) => c.type === T && c.corner === r.corner)).flatMap((r) => r.at.map((p) => id(T, p))));
  return {
    rule: rule.join(''), combo, level,
    types: HEX_TYPES.map((T) => ({ type: T, color: tileColor(T) })),
    nodes, edges,
    cls: { corners: cls.corners.map(cornerName), ring },
    tree, component, circles,
    libraryAgrees: removed.length === ringSet.size && removed.every((n) => ringSet.has(n)) && component.length === ringSet.size && component.every((n) => ringSet.has(n)),
    isClique: component.every((a) => component.every((b) => a === b || adj.get(a)!.some((y) => y.to === b))),
  };
}
