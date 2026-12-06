/**
 * Is the edge machine closed under one substitution step? A finite check.
 *
 * Inside a level-(K + 1) supertile of type T, a strand entering child s
 * through edge e leaves the supertile by the exit map E(s.e -> s2.e2). The
 * exit maps are the unique solution, on every crossing that lies on a
 * route, of
 *
 *   E(s.e -> s2.e2) = M_s(e -> e2)                    if s2 = s and e2 is on T's border
 *                   ∪ ⋃_f  M_s(e -> f) ; rev ; E(s3.f3 -> s2.e2)   over f welded to s3.f3
 *
 * where M_s is child s's own routing and rev reverses a weld. (Backward
 * induction along a route from its exit; crossings on circuits do not
 * matter.) The parent's routing one level down is E between the child
 * edges its edges are made of.
 *
 * Every map is named by its depth-d class (`signatures`). Suppose that:
 *
 * 1. the classes are a deterministic machine above height hb (one row of
 *    moves per class), and every class has one exact map at height hb;
 * 2. for every equation, the two sides, unfolded through the rows, have the
 *    same moves at every depth and the same exact map at height hb.
 *
 * Then, by induction on height from hb up, both sides are the same map at
 * every height h >= hb. So if the children of a level-(K + 1) supertile are
 * the machine's unfoldings of a top tuple, the exit maps named by the
 * classes are the true exit maps, and the parent is again an unfolding.
 * `checkClosure` performs 2 coinductively (`pairs` explored) and reports
 * every way it fails. It does not check 1 or the top tuple's period: the
 * script does.
 */
import type { ResidualNode } from './machineClasses';

export type Term = { readonly kind: 'one'; readonly q: number } | { readonly kind: 'chain'; readonly q: number; readonly r: number };
export interface Equation { readonly label: string; readonly lhs: readonly Term[]; readonly rhs: readonly Term[] }

export interface Machine {
  /** Moves of each class: input digit, output digit, next class. */
  readonly rows: ReadonlyMap<number, readonly (readonly [number, number, number])[]>;
  /** The exact map of each class at height hb. */
  readonly base: ReadonlyMap<number, Int32Array>;
  /** Edge classes of each class's input and output edges. */
  readonly edges: ReadonlyMap<number, { readonly from: string; readonly to: string }>;
  /** Nondeterministic rows met while building (classes with two different rows) and classes with two exact maps at hb. */
  readonly splits: number;
  readonly baseConflicts: number;
}

/** Rows from every node at height >= hb + 1, bases from the nodes at height hb (and hb + 1 too when `twoBases`, for a machine whose states keep their parity). */
export function machineOf(nodes: readonly ResidualNode[], cls: Int32Array, hb: number, maps: ReadonlyMap<number, Int32Array>, twoBases = false): Machine {
  const rows = new Map<number, (readonly [number, number, number])[]>();
  const rowKey = new Map<number, string>();
  const base = new Map<number, Int32Array>();
  const baseKey = new Map<number, string>();
  const edges = new Map<number, { from: string; to: string }>();
  let splits = 0, baseConflicts = 0;
  nodes.forEach((n, i) => {
    const c = cls[i];
    edges.set(c, { from: n.from, to: n.to });
    if (n.m >= hb + 1) {
      const moves = n.next.map(([a, b, x]) => [a, b, cls[x]] as const).sort((x, y) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2]);
      const key = JSON.stringify(moves);
      const have = rowKey.get(c);
      if (have === undefined) { rowKey.set(c, key); rows.set(c, moves); }
      else if (have !== key) splits++;
    }
    if (n.m === hb || (twoBases && n.m === hb + 1)) {
      const map = maps.get(i);
      if (!map) return;
      const key = n.hash;
      const have = baseKey.get(c);
      if (have === undefined) { baseKey.set(c, key); base.set(c, map); }
      else if (have !== key) baseConflicts++;
    }
  });
  return { rows, base, edges, splits, baseConflicts };
}

const termKey = (t: Term): string => (t.kind === 'one' ? `${t.q}` : `${t.q}|${t.r}`);
const setKey = (ts: readonly Term[]): string => [...new Set(ts.map(termKey))].sort().join(',');

export interface ClosureResult {
  readonly pairs: number;
  /** Pairs whose two sides move differently at the top digit. */
  readonly moveMismatches: readonly string[];
  /** Pairs whose exact maps at hb differ. */
  readonly baseMismatches: readonly string[];
  /** Pairs with a class that has no row, or no exact map at hb: the check cannot go on there. */
  readonly noRow: number;
  readonly noBase: number;
  readonly basesCompared: number;
  /** The states met in the coinduction that have no row, and those with no exact map at hb. */
  readonly rowless: ReadonlySet<number>;
  readonly baseless: ReadonlySet<number>;
}

/** The coinductive check of every equation (point 2 above). */
export function checkClosure(m: Machine, equations: readonly Equation[], partCount: (edge: string) => number, cap = 2_000_000): ClosureResult {
  const seen = new Set<string>();
  const moveMismatches: string[] = [];
  const baseMismatches: string[] = [];
  let noRow = 0, noBase = 0, basesCompared = 0;
  const rowless = new Set<number>(), baseless = new Set<number>();
  const note = (ts: readonly Term[]) => {
    for (const t of ts) for (const q of t.kind === 'one' ? [t.q] : [t.q, t.r]) {
      if (!m.rows.has(q)) rowless.add(q);
      if (!m.base.has(q)) baseless.add(q);
    }
  };
  const stack: [Term[], Term[], string][] = equations.map((e) => [[...e.lhs], [...e.rhs], e.label]);

  // whether a chain's composition is non-empty: least fixed point, from the exact maps up through the rows
  const nonEmpty = new Map<string, boolean>();
  {
    const chains = new Set<string>();
    const pending: [number, number][] = [];
    const add = (q: number, r: number) => { const k = `${q}|${r}`; if (!chains.has(k)) { chains.add(k); pending.push([q, r]); } };
    for (const e of equations) for (const t of [...e.lhs, ...e.rhs]) if (t.kind === 'chain') add(t.q, t.r);
    const subs = new Map<string, string[]>();
    while (pending.length) {
      const [q, r] = pending.pop()!;
      const rq = m.rows.get(q), rr = m.rows.get(r);
      const list: string[] = [];
      if (rq && rr) {
        const L = partCount(m.edges.get(q)!.to);
        for (const [, j, q2] of rq) for (const [j2, , r2] of rr) if (j2 === L - 1 - j) { add(q2, r2); list.push(`${q2}|${r2}`); }
      }
      subs.set(`${q}|${r}`, list);
    }
    for (const k of chains) {
      const [q, r] = k.split('|').map(Number);
      const mq = m.base.get(q), mr = m.base.get(r);
      let ok = false;
      if (mq && mr) for (let p = 0; p < mq.length && !ok; p++) if (mq[p] >= 0 && mr[mr.length - 1 - mq[p]] >= 0) ok = true;
      nonEmpty.set(k, ok);
    }
    for (let changed = true; changed;) {
      changed = false;
      for (const [k, list] of subs) if (!nonEmpty.get(k) && list.some((x) => nonEmpty.get(x))) { nonEmpty.set(k, true); changed = true; }
    }
  }
  const movesOf = (ts: readonly Term[]): Map<string, Term[]> | null => {
    const out = new Map<string, Term[]>();
    const put = (i: number, k: number, t: Term) => {
      const key = `${i},${k}`;
      (out.get(key) ?? out.set(key, []).get(key)!).push(t);
    };
    for (const t of ts) {
      const rq = m.rows.get(t.q);
      if (!rq) return null;
      if (t.kind === 'one') { for (const [i, k, q2] of rq) put(i, k, { kind: 'one', q: q2 }); continue; }
      const rr = m.rows.get(t.r);
      if (!rr) return null;
      const L = partCount(m.edges.get(t.q)!.to);
      for (const [i, j, q2] of rq) for (const [j2, k, r2] of rr) if (j2 === L - 1 - j && nonEmpty.get(`${q2}|${r2}`) !== false) put(i, k, { kind: 'chain', q: q2, r: r2 });
    }
    return out;
  };

  const exact = (ts: readonly Term[]): Int32Array | null => {
    let out: Int32Array | null = null;
    for (const t of ts) {
      const mq = m.base.get(t.q);
      if (!mq) return null;
      let mt: Int32Array;
      if (t.kind === 'one') mt = mq;
      else {
        const mr = m.base.get(t.r);
        if (!mr) return null;
        const n = mr.length;
        mt = new Int32Array(mq.length).fill(-1);
        for (let p = 0; p < mq.length; p++) if (mq[p] >= 0) mt[p] = mr[n - 1 - mq[p]];
      }
      if (!out) out = new Int32Array(mt.length).fill(-1);
      for (let p = 0; p < mt.length; p++) {
        if (mt[p] < 0) continue;
        if (out[p] >= 0 && out[p] !== mt[p]) return new Int32Array(0);
        out[p] = mt[p];
      }
    }
    return out ?? new Int32Array(0);
  };

  while (stack.length) {
    const [X, Y, label] = stack.pop()!;
    const key = `${setKey(X)}#${setKey(Y)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (seen.size > cap) throw new Error('closure check passed its cap of pairs');
    const ex = exact(X), ey = exact(Y);
    note(X);
    note(Y);
    if (!ex || !ey) noBase++;
    else {
      basesCompared++;
      const same = ex.length === ey.length && ex.every((v, i) => v === ey[i]);
      if (!same && baseMismatches.length < 20) baseMismatches.push(`${label}: ${key}`);
      else if (!same) baseMismatches.push('');
    }
    const mx = movesOf(X), my = movesOf(Y);
    if (!mx || !my) { noRow++; continue; }
    const kx = [...mx.keys()].sort().join(' '), ky = [...my.keys()].sort().join(' ');
    if (kx !== ky) { if (moveMismatches.length < 20) moveMismatches.push(`${label}: ${key} moves ${kx} | ${ky}`); else moveMismatches.push(''); continue; }
    for (const [ik, xs] of mx) stack.push([xs, my.get(ik)!, `${label}/${ik}`]);
  }
  return { pairs: seen.size, moveMismatches, baseMismatches, noRow, noBase, basesCompared, rowless, baseless };
}
