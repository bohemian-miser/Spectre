/**
 * The strands of a level-k supertile, for the metatiles of the Strong
 * harmonics page: each strand that crosses the supertile's border, from the
 * edge it enters by to the edge it leaves by (the same edge for a U-turn),
 * with the tiles it runs through; the chords left over, which close inside
 * the supertile; and where to draw each strand's ends on the metatile, a
 * plain hexagon whose six sides stand for the supertile's six edges.
 *
 * Crossing i of edge j is border position offsets[j] + i, the i-th crossing
 * of `crossingsOn(T, j, k, rule)`. The border runs round the supertile edge
 * after edge, so along hexagon side j (vertex j to vertex j + 1) the
 * crossings sit in border order.
 */
import { buildSystem, edgeLabels, flatten, parseEdgeLabel, transPt, type HexType, type Pt } from '../../core';
import { HEX_CENTRE, HEX_OUTLINE } from '../../lib/hexBoard';
import type { State } from '../period/period';
import { edgeOfPos, offsets } from '../harmonicProof/simulation';
import type { Unfolder } from '../harmonicProof/unfold';
import { strandTiles, type Step } from '../routing/routing';
import { metaEdge } from './metaEdge';

export interface EdgePair {
  /** border positions of the two ends, p < q */
  readonly p: number;
  readonly q: number;
  /** edge and crossing index of each end */
  readonly from: { readonly j: number; readonly i: number };
  readonly to: { readonly j: number; readonly i: number };
}

/** Every strand that crosses the border of a level-k T, once each, in border order of its first end. */
export function edgePairs(states: readonly State[], k: number, T: HexType): EdgePair[] {
  const b = states[k][T];
  const o = offsets(b);
  const out: EdgePair[] = [];
  for (let p = 0; p < b.mate.length; p++) {
    const q = b.mate[p];
    if (q > p) out.push({ p, q, from: edgeOfPos(o, p), to: edgeOfPos(o, q) });
  }
  return out;
}

export interface SupertileStrands {
  readonly pairs: readonly (EdgePair & { readonly steps: readonly Step[] })[];
  /** chords of strands that close inside the supertile, one step each */
  readonly inside: readonly Step[];
  /** border crossings: twice the number of pairs */
  readonly crossings: number;
}

const strandCache = new WeakMap<Unfolder, Map<string, SupertileStrands>>();

/** The strands of a level-k T with the tiles each runs through, worked out once per combination. */
export function supertileStrands(u: Unfolder, k: number, T: HexType): SupertileStrands {
  let byKey = strandCache.get(u);
  if (!byKey) strandCache.set(u, (byKey = new Map()));
  const key = `${k}.${T}`;
  let hit = byKey.get(key);
  if (!hit) byKey.set(key, (hit = strandsOf(u, k, T)));
  return hit;
}

function strandsOf(u: Unfolder, k: number, T: HexType): SupertileStrands {
  const pairs = edgePairs(u.states, k, T).map((e) => ({ ...e, steps: strandTiles(u, k, T, e.p) }));
  const key = (path: readonly number[], a: number, b: number) => `${path.join('.')}|${Math.min(a, b)}|${Math.max(a, b)}`;
  const seen = new Set(pairs.flatMap((s) => s.steps.map((x) => key(x.path, x.entry, x.exit))));
  const inside: Step[] = [];
  for (const t of flatten(buildSystem('hex', k)[T])) {
    const type = t.type as HexType;
    const b = u.states[0][type];
    const o = offsets(b);
    const path = t.id === '' ? [] : t.id.split('.').map(Number);
    for (let p = 0; p < b.mate.length; p++) {
      if (b.mate[p] < p) continue;
      const entry = edgeOfPos(o, p).j, exit = edgeOfPos(o, b.mate[p]).j;
      if (!seen.has(key(path, entry, exit))) inside.push({ type, path, entry, exit });
    }
  }
  return { pairs, inside, crossings: u.states[k][T].mate.length };
}

/**
 * The edge number of edge j of a T (the number in the coloured circle by
 * that edge on the combination picker's tiles). A level-k T's edge j has
 * the same number.
 */
export function edgeNumber(T: HexType, j: number): number {
  return parseEdgeLabel(edgeLabels('hex', T)[j]).major;
}

/** A strand's colour, by its index among the supertile's strands. */
export function strandColor(i: number): string {
  return `hsl(${Math.round((i * 137.508 + 20) % 360)} 75% 52%)`;
}

const HEX_ANGLE = (j: number): number => {
  const a = HEX_OUTLINE[j], b = HEX_OUTLINE[(j + 1) % 6];
  return Math.atan2((a.y + b.y) / 2 - HEX_CENTRE.y, (a.x + b.x) / 2 - HEX_CENTRE.x);
};

/**
 * The hexagon's six corners, turned and if need be flipped so that side j
 * points the way edge j of the level-k T does in its picture.
 */
export function hexCorners(T: HexType, k: number): Pt[] {
  const tiles = flatten(buildSystem('hex', k)[T]);
  const byId = new Map(tiles.map((t) => [t.id, t]));
  const all = tiles.flatMap((t) => [0, 2, 4].map((j) => transPt(t.xform, HEX_OUTLINE[j])));
  const c = { x: all.reduce((a, p) => a + p.x, 0) / all.length, y: all.reduce((a, p) => a + p.y, 0) / all.length };
  const want = [0, 1, 2, 3, 4, 5].map((j) => {
    let x = 0, y = 0;
    const pieces = metaEdge(T, j, k);
    for (const p of pieces) {
      const xf = byId.get(p.path.join('.'))!.xform;
      const a = transPt(xf, HEX_OUTLINE[p.edge]), b = transPt(xf, HEX_OUTLINE[(p.edge + 1) % 6]);
      x += a.x + b.x; y += a.y + b.y;
    }
    return Math.atan2(y / (2 * pieces.length) - c.y, x / (2 * pieces.length) - c.x);
  });
  const diff = (a: number, b: number) => { const d = Math.abs(a - b) % (2 * Math.PI); return Math.min(d, 2 * Math.PI - d); };
  let best = { cost: Infinity, flip: 1, turn: 0 };
  for (const flip of [1, -1]) for (let m = 0; m < 6; m++) {
    const turn = (m * Math.PI) / 3;
    const cost = want.reduce((a, w, j) => a + diff(w, flip * HEX_ANGLE(j) + turn) ** 2, 0);
    if (cost < best.cost) best = { cost, flip, turn };
  }
  return HEX_OUTLINE.map((v) => {
    const x = v.x - HEX_CENTRE.x, y = (v.y - HEX_CENTRE.y) * best.flip;
    const cs = Math.cos(best.turn), sn = Math.sin(best.turn);
    return { x: HEX_CENTRE.x + x * cs - y * sn, y: HEX_CENTRE.y + x * sn + y * cs };
  });
}

/** Where crossing i of m sits on side j of the hexagon: evenly spaced from corner j to corner j + 1. */
export function onSide(corners: readonly Pt[], j: number, i: number, m: number): Pt {
  const a = corners[j], b = corners[(j + 1) % 6], t = (i + 1) / (m + 1);
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

/** The line on the hexagon between two ends: bowed toward the centre, or a small loop on the side for a U-turn. */
export function hexLineD(a: Pt, b: Pt, uTurn: boolean): string {
  const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const toC = { x: HEX_CENTRE.x - m.x, y: HEX_CENTRE.y - m.y };
  const len = Math.hypot(toC.x, toC.y) || 1;
  if (uTurn) {
    const d = Math.hypot(b.x - a.x, b.y - a.y) * 0.7 + 0.08;
    const n = { x: (toC.x / len) * d, y: (toC.y / len) * d };
    return `M ${a.x} ${a.y} C ${a.x + n.x} ${a.y + n.y} ${b.x + n.x} ${b.y + n.y} ${b.x} ${b.y}`;
  }
  const c = { x: m.x + toC.x * 0.55, y: m.y + toC.y * 0.55 };
  return `M ${a.x} ${a.y} Q ${c.x} ${c.y} ${b.x} ${b.y}`;
}
