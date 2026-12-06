/**
 * Arc consistency and search for a partial simulation phi: values only on
 * the crossings of a given set of level-f arcs, every one of which must be
 * walked again at level f + 2 (`stops`).
 */
import type { HexType } from '../../core';
import type { State } from '../period/period';
import { neighboursByEdge } from './adjacency';
import { PieceGraph, edgeClasses, edgeOfPos, offsets, stops, stopsIn, stopsOnGraph, type Context } from './simulation';

export interface Arc { readonly T: HexType; readonly p: number; readonly q: number; readonly ctx?: Context; readonly at?: { g: PieceGraph; id: string; depth: number }; readonly key?: string }

export interface PartialPhi {
  /** canonical crossing -> value at f + 2 (in the representative's orientation) */
  readonly values: Map<string, number>;
  /** (T, j, i) -> value at f + 2 */
  get(T: HexType, j: number, i: number): number | undefined;
}

export function solveArcs(lo: State, hi: State, arcs: readonly Arc[], initial?: Map<string, Set<number>>, cap = 2, cache?: Map<string, Map<number, readonly number[]>>, injective = true):
  { ok: boolean; solutions: PartialPhi[]; domains: Map<string, Set<number>>; wiped?: string } {
  const nb = neighboursByEdge();
  const { find, selfFlip } = edgeClasses(lo, hi, nb);
  const canon = (T: HexType, j: number, i: number) => {
    const [r, fl] = find(`${T}.${j}`);
    const m = lo[T].perEdge[j], M = hi[T].perEdge[j];
    return { key: `${r}#${fl ? m - 1 - i : i}`, to: (v: number) => (fl ? M - 1 - v : v), from: (v: number) => (fl ? M - 1 - v : v) };
  };
  // relation per arc: pairs (vp, vq) in the arc's own orientation
  const rels: { a: ReturnType<typeof canon>; b: ReturnType<typeof canon>; pairs: Map<number, readonly number[]> }[] = [];
  const domains = new Map<string, Set<number>>();
  for (const arc of arcs) {
    const o = offsets(lo[arc.T]);
    const P = edgeOfPos(o, arc.p), Q = edgeOfPos(o, arc.q);
    const a = canon(arc.T, P.j, P.i), b = canon(arc.T, Q.j, Q.i);
    let pairs = arc.key ? cache?.get(arc.key) : undefined;
    if (!pairs) {
      pairs = new Map<number, readonly number[]>();
      for (let v = 0; v < hi[arc.T].perEdge[P.j]; v++) {
      const s = arc.at ? stopsOnGraph(hi, arc.at.g, arc.at.id, P.j, v, Q.j, arc.at.depth) : arc.ctx ? stopsIn(hi, arc.ctx, arc.T, P.j, v, Q.j) : stops(hi, nb, arc.T, P.j, v, Q.j);
        if (s.length) pairs.set(v, s.map((x) => x.at));
      }
      if (arc.key && cache) cache.set(arc.key, pairs);
    }
    rels.push({ a, b, pairs });
    for (const c of [a, b]) if (!domains.has(c.key)) domains.set(c.key, new Set(Array.from({ length: hi[arc.T].perEdge[c === a ? P.j : Q.j] }, (_, v) => c.to(v))));
  }
  // an edge kind met by itself reversed: phi(i) = M - 1 - phi(m - 1 - i) within the class
  const id = (v: number) => v;
  for (const key of [...domains.keys()]) {
    const [r, istr] = key.split('#');
    if (!selfFlip.has(r)) continue;
    const [Tr, jr] = r.split('.');
    const m = lo[Tr as HexType].perEdge[Number(jr)], M = hi[Tr as HexType].perEdge[Number(jr)];
    const i = Number(istr), mirror = `${r}#${m - 1 - i}`;
    if (!domains.has(mirror)) domains.set(mirror, new Set(Array.from({ length: M }, (_, v) => v)));
    const pairs = new Map(Array.from({ length: M }, (_, v) => [v, [M - 1 - v]] as [number, number[]]));
    rels.push({ a: { key, to: id, from: id }, b: { key: mirror, to: id, from: id }, pairs });
  }
  if (initial) for (const [k, s] of initial) if (domains.has(k)) domains.set(k, new Set([...domains.get(k)!].filter((v) => s.has(v))));
  const ac = (dom: Map<string, Set<number>>): string | null => {
    for (let changed = true; changed;) {
      changed = false;
      for (const { a, b, pairs } of rels) {
        const da = dom.get(a.key)!, db = dom.get(b.key)!;
        const keepA = new Set<number>(), keepB = new Set<number>();
        for (const va of da) {
          const s = pairs.get(a.from(va));
          if (!s) continue;
          for (const vq of s) {
            const vb = b.to(vq);
            if (db.has(vb)) { keepA.add(va); keepB.add(vb); }
          }
        }
        if (keepA.size !== da.size) { dom.set(a.key, keepA); changed = true; }
        if (keepB.size !== db.size) { dom.set(b.key, keepB); changed = true; }
        if (!keepA.size) return a.key;
        if (!keepB.size) return b.key;
      }
    }
    return null;
  };
  const wiped = ac(domains);
  if (wiped) return { ok: false, solutions: [], domains, wiped };
  const solutions: PartialPhi[] = [];
  // phi one-to-one on each edge: a value fixed for one crossing is taken from the others of its edge class
  const groups = new Map<string, string[]>();
  for (const k of domains.keys()) { const r = k.split('#')[0]; (groups.get(r) ?? groups.set(r, []).get(r)!).push(k); }
  const distinct = (dom: Map<string, Set<number>>): string | null => {
    for (let changed = true; changed;) {
      changed = false;
      for (const ks of groups.values()) {
        const fixed = new Map<number, string>();
        for (const k of ks) {
          const d = dom.get(k)!;
          if (d.size !== 1) continue;
          const v = [...d][0];
          if (fixed.has(v)) return k;
          fixed.set(v, k);
        }
        for (const k of ks) {
          const d = dom.get(k)!;
          if (d.size === 1) continue;
          for (const v of fixed.keys()) if (d.delete(v)) changed = true;
          if (!d.size) return k;
        }
      }
      if (changed) { const w = ac(dom); if (w) return w; }
    }
    return null;
  };
  const settle = (dom: Map<string, Set<number>>): string | null => ac(dom) ?? (injective ? distinct(dom) : null);
  if (injective) {
    const w = distinct(domains);
    if (w) return { ok: false, solutions: [], domains, wiped: w };
  }
  const rec = (dom: Map<string, Set<number>>): void => {
    if (solutions.length >= cap) return;
    let pick: string | null = null;
    for (const [k, s] of dom) if (s.size > 1 && (!pick || s.size < dom.get(pick)!.size)) pick = k;
    if (!pick) {
      const values = new Map([...dom].map(([k, s]) => [k, [...s][0]]));
      solutions.push({ values, get: (T, j, i) => { const c = canon(T, j, i); const v = values.get(c.key); return v === undefined ? undefined : c.from(v); } });
      return;
    }
    for (const v of dom.get(pick)!) {
      const d = new Map([...dom].map(([k, s]) => [k, new Set(s)]));
      d.set(pick, new Set([v]));
      if (!settle(d)) rec(d);
      if (solutions.length >= cap) return;
    }
  };
  rec(domains);
  return { ok: solutions.length > 0, solutions, domains };
}

/** Crossings where phi, read from the two sides of an edge, disagrees: must be none. */
export function gluingViolations(lo: State, hi: State, phi: PartialPhi, adj: readonly { T: HexType; j: number; U: HexType; jj: number }[]): number {
  let bad = 0;
  for (const a of adj) {
    const m = lo[a.T].perEdge[a.j], M = hi[a.T].perEdge[a.j];
    for (let i = 0; i < m; i++) {
      const x = phi.get(a.T, a.j, i), y = phi.get(a.U, a.jj, m - 1 - i);
      if (x !== undefined && y !== undefined && x !== M - 1 - y) bad++;
    }
  }
  return bad;
}
