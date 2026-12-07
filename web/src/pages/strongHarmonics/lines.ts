/**
 * Strong harmonics: lines, the crossing each edge maps to, and the matrix.
 *
 * A **line** at level n is one route through a level-n supertile of some
 * type: from a crossing on its border to the crossing it leaves by (at n = 0,
 * a tile type and the chord the strand takes through it). There are finitely
 * many: every route of every type's level-n border (`period.ts`).
 *
 * Put the level-(n+2) supertile of the same type in place of a level-n one.
 * Each of its edges is the same edge two levels up, with more crossings on it.
 * A **match** picks, for each edge, one crossing two levels up to stand for
 * each crossing at level n, the same from both sides of every edge that two
 * supertiles share. A line **lifts** under a match when the level-(n+2) route
 * starting at the crossing standing for its entry leaves by the crossing
 * standing for its exit, with no side trips. The route then passes through
 * level-n supertiles again, and counting the lines it uses gives the line's
 * row of the matrix M.
 *
 * A circuit is a **strong harmonic** when one match lifts every line it uses.
 * Its strand two levels up is then the routes of its lines, one after
 * another, and its line counts are M times its own.
 *
 * Where a type's level-(n+2) metatile is the same as its level-n one
 * (`repeat.ts`), the match is fixed on that type's edges: crossing i stands
 * for crossing i, the line-for-line correspondence the repetition gives. Its
 * lines then lift exactly when the level-(n+2) route from a line's entry
 * leaves by the counterpart of its exit.
 */
import { childType, HEX_TYPES, type HexType } from '../../core';
import type { State } from '../period/period';
import { edgeClasses, edgeOfPos, offsets } from '../harmonicProof/simulation';
import { neighboursByEdge } from '../harmonicProof/adjacency';
import { Unfolder } from '../harmonicProof/unfold';

export interface Line {
  readonly type: HexType;
  /** border positions at level n, p < q */
  readonly p: number;
  readonly q: number;
  /** edge and crossing on it, for each end */
  readonly from: { readonly j: number; readonly i: number };
  readonly to: { readonly j: number; readonly i: number };
  readonly tiles: number;
}

export const lineKey = (type: HexType, a: number, b: number): string => `${type}.${Math.min(a, b)}.${Math.max(a, b)}`;

/** Every line at level n: each route of each type's border once. */
export function linesAt(states: readonly State[], n: number): Line[] {
  const out: Line[] = [];
  for (const type of HEX_TYPES) {
    const b = states[n][type];
    const o = offsets(b);
    for (let p = 0; p < b.mate.length; p++) {
      const q = b.mate[p];
      if (q <= p) continue;
      out.push({ type, p, q, from: edgeOfPos(o, p), to: edgeOfPos(o, q), tiles: b.chords[p] });
    }
  }
  return out;
}

/** A match: crossing at level n+2 for each crossing at level n, per edge class. */
export interface Match {
  /** (type, edge, crossing) at level n -> crossing on the same edge at level n+2, or undefined */
  get(type: HexType, j: number, i: number): number | undefined;
  readonly size: number;
}

export interface Lifts {
  readonly n: number;
  readonly lines: readonly Line[];
  readonly index: ReadonlyMap<string, number>;
  readonly match: Match;
  /** per line: does it lift under the match */
  readonly lifts: readonly boolean[];
  /** per line: the lines its level-(n+2) route uses, as [line, count], or null if the match leaves its entry open */
  readonly rows: readonly ((readonly (readonly [number, number])[]) | null)[];
}

/**
 * The crossings two levels up joined to a line's ends: for each crossing the
 * entry may stand for, where the level-(n+2) route from it leaves (no side
 * trips), as a function v -> exit crossing on the exit's edge, or -1.
 */
function routeTable(states: readonly State[], n: number, line: Line): Int32Array {
  const hi = states[n + 2][line.type];
  const o = offsets(hi);
  const M = hi.perEdge[line.from.j];
  const t = new Int32Array(M).fill(-1);
  for (let v = 0; v < M; v++) {
    const x = edgeOfPos(o, hi.mate[o[line.from.j] + v]);
    if (x.j === line.to.j) t[v] = x.i;
  }
  return t;
}

/**
 * The search for a match. `required` lines must all lift (else null);
 * then each of `wanted`, in order, is kept if it can lift together with
 * everything kept so far. Arc consistency with backtracking; each line is a
 * one-to-one constraint between the crossing classes of its two ends.
 */
export function findMatch(
  states: readonly State[],
  n: number,
  required: readonly Line[],
  wanted: readonly Line[] = [],
  /** Among the first `cap` matches lifting the required lines, take the first this accepts (else the first). */
  accept?: (m: Match) => boolean,
  cap = 400,
  /** types whose level-(n+2) metatile is their level-n one: on their edges crossing i stands for crossing i */
  identity: ReadonlySet<HexType> = new Set(),
): { match: Match; kept: Set<string>; accepted: boolean } | null {
  const lo = states[n], hi = states[n + 2];
  const { find, selfFlip } = edgeClasses(lo, hi, neighboursByEdge());
  // edge classes held to the identity; canonical crossing x then stands for canonical x
  const fixedClasses = new Set<string>();
  for (const T of identity) for (let j = 0; j < 6; j++) if (lo[T].perEdge[j] === hi[T].perEdge[j]) fixedClasses.add(find(`${T}.${j}`)[0]);
  const fresh = (r: string, x: number, M: number) => new Set(fixedClasses.has(r) ? [x] : Array.from({ length: M }, (_, v) => v));
  const canon = (T: HexType, j: number, i: number) => {
    const [r, fl] = find(`${T}.${j}`);
    const m = lo[T].perEdge[j], M = hi[T].perEdge[j];
    return { key: `${r}#${fl ? m - 1 - i : i}`, to: (v: number) => (fl ? M - 1 - v : v), M, r, m, i: fl ? m - 1 - i : i };
  };
  type Rel = { a: string; b: string; pairs: [number, number][] };
  const domains = new Map<string, Set<number>>();
  /** A line's relation, and the mirror relations of the self-meeting edge classes its ends lie on. */
  const relOf = (line: Line): { rel: Rel; selfs: Rel[] } => {
    const a = canon(line.type, line.from.j, line.from.i), b = canon(line.type, line.to.j, line.to.i);
    const t = routeTable(states, n, line);
    const pairs: [number, number][] = [];
    t.forEach((x, v) => { if (x >= 0) pairs.push([a.to(v), b.to(x)]); });
    for (const c of [a, b]) if (!domains.has(c.key)) domains.set(c.key, fresh(c.r, c.i, c.M));
    // an edge class met by itself reversed: crossing i and m-1-i stand for v and M-1-v
    const selfs: Rel[] = [];
    for (const c of [a, b]) if (selfFlip.has(c.r)) {
      const mk = `${c.r}#${c.m - 1 - c.i}`;
      if (!domains.has(mk)) domains.set(mk, fresh(c.r, c.m - 1 - c.i, c.M));
      selfs.push({ a: c.key, b: mk, pairs: Array.from({ length: c.M }, (_, v) => [v, c.M - 1 - v] as [number, number]) });
    }
    return { rel: { a: a.key, b: b.key, pairs }, selfs };
  };
  // the mirror relations in force: those of the lines kept, and of lines rejected whose mirrors still fit
  const selfRels: Rel[] = [];
  const consistent = (dom: Map<string, Set<number>>, list: readonly Rel[]): boolean => {
    for (let changed = true; changed;) {
      changed = false;
      for (const { a, b, pairs } of list) {
        const da = dom.get(a)!, db = dom.get(b)!;
        const ka = new Set<number>(), kb = new Set<number>();
        for (const [x, y] of pairs) if (da.has(x) && db.has(y)) { ka.add(x); kb.add(y); }
        if (ka.size !== da.size) { dom.set(a, ka); changed = true; }
        if (kb.size !== db.size) { dom.set(b, kb); changed = true; }
        if (!ka.size || !kb.size) return false;
      }
      // one-to-one on each edge class
      const groups = new Map<string, string[]>();
      for (const k of dom.keys()) { const r = k.split('#')[0]; (groups.get(r) ?? groups.set(r, []).get(r)!).push(k); }
      for (const ks of groups.values()) {
        const fixed = new Map<number, string>();
        for (const k of ks) { const d = dom.get(k)!; if (d.size === 1) { const v = [...d][0]; if (fixed.has(v)) return false; fixed.set(v, k); } }
        for (const k of ks) { const d = dom.get(k)!; if (d.size > 1) for (const v of fixed.keys()) if (d.delete(v)) changed = true; if (!d.size) return false; }
      }
    }
    return true;
  };
  const clone = (d: Map<string, Set<number>>) => new Map([...d].map(([k, s]) => [k, new Set(s)]));
  /** Full assignments within these domains satisfying every relation, in order; `each` returns true to stop. */
  const solve = (dom: Map<string, Set<number>>, list: readonly Rel[], each: (d: Map<string, Set<number>>) => boolean): boolean => {
    if (!consistent(dom, list)) return false;
    let pick: string | null = null;
    for (const [k, s] of dom) if (s.size > 1 && (!pick || s.size < dom.get(pick)!.size)) pick = k;
    if (!pick) return each(dom);
    for (const v of [...dom.get(pick)!].sort((x, y) => x - y)) {
      const d = clone(dom);
      d.set(pick, new Set([v]));
      if (solve(d, list, each)) return true;
    }
    return false;
  };
  const first = (dom: Map<string, Set<number>>, list: readonly Rel[]): Map<string, Set<number>> | null => {
    let out: Map<string, Set<number>> | null = null;
    solve(dom, list, (d) => { out = d; return true; });
    return out;
  };
  const asMatch = (dom: Map<string, Set<number>>): Match => {
    const values = new Map([...dom].map(([k, s]) => [k, [...s][0]]));
    return { size: values.size, get: (T, j, i) => { const c = canon(T, j, i); const v = values.get(c.key); return v === undefined ? undefined : c.to(v); } };
  };
  const keptRels: Rel[] = required.map((l) => { const r = relOf(l); selfRels.push(...r.selfs); return r.rel; });
  // the required lines: the first accepted of the first `cap` matches
  let base: Map<string, Set<number>> | null = null;
  let accepted = false;
  let seen = 0;
  solve(clone(domains), [...keptRels, ...selfRels], (d) => {
    seen++;
    if (!base) base = d;
    if (accept && accept(asMatch(d))) { base = d; accepted = true; return true; }
    return !accept || seen >= cap;
  });
  if (!base) return null;
  const fixed = base as Map<string, Set<number>>;
  const pinned = () => new Map([...domains].map(([k, s]) => [k, fixed.has(k) ? new Set(fixed.get(k)!) : new Set(s)]));
  let dom: Map<string, Set<number>> = fixed;
  // the last solution of every relation in force, kept lines and mirrors alike
  let last: Map<string, Set<number>> = fixed;
  const kept = new Set(required.map((l) => lineKey(l.type, l.p, l.q)));
  for (const line of wanted) {
    const k = lineKey(line.type, line.p, line.q);
    if (kept.has(k)) continue;
    const { rel, selfs } = relOf(line);
    const r = first(pinned(), [...keptRels, rel, ...selfRels, ...selfs]);
    if (r) { keptRels.push(rel); selfRels.push(...selfs); kept.add(k); dom = r; last = r; continue; }
    // A line that cannot be kept leaves its mirrors in force only if they fit with what is kept: a mirror
    // that does not fit would leave its crossings with no value when everything is settled below.
    const m = selfs.length ? first(pinned(), [...keptRels, ...selfRels, ...selfs]) : null;
    if (m) { selfRels.push(...selfs); last = m; }
  }
  // Keys made after the last solve get settled with the rest. A crossing whose edge has no crossings at all at
  // level n + 2 has nothing to stand for it and stays unmatched; no relation in force can mention it.
  const settle = (from: Map<string, Set<number>>) => first(new Map([...domains].filter(([, s]) => s.size > 0).map(([k, s]) => [k, from.get(k) ? new Set(from.get(k)!) : new Set(s)])), [...keptRels, ...selfRels]);
  const done = settle(dom) ?? settle(last);
  if (!done) throw new Error('findMatch: no match settles every crossing');
  return { kept, accepted, match: asMatch(done) };
}

/** The lines a level-(n+2) route uses, two levels down: [line index, count], and the position it leaves by. */
export function routeLines(u: Unfolder, index: ReadonlyMap<string, number>, n: number, type: HexType, enter: number): { counts: Map<number, number>; exit: number } {
  const counts = new Map<number, number>();
  const top = u.childPasses(n + 2, type, enter);
  for (const [s1, e1] of top) {
    const t1 = childType(type, s1)!;
    for (const [s2, e2, x2] of u.childPasses(n + 1, t1, e1)) {
      const t2 = childType(t1, s2)!;
      const i = index.get(lineKey(t2, e2, x2))!;
      counts.set(i, (counts.get(i) ?? 0) + 1);
    }
  }
  const last = top[top.length - 1];
  void last;
  const hi = u.states[n + 2][type];
  return { counts, exit: hi.mate[enter] };
}

/** Every line's lift and row under a match; with `only`, just those lines' (the rest: no lift, no row). */
export function liftsUnder(states: readonly State[], n: number, match: Match, u = new Unfolder(states), only?: ReadonlySet<number>): Lifts {
  const lines = linesAt(states, n);
  const index = new Map(lines.map((l, i) => [lineKey(l.type, l.p, l.q), i]));
  const lifts: boolean[] = [];
  const rows: ((readonly (readonly [number, number])[]) | null)[] = [];
  for (const [li, l] of lines.entries()) {
    const a = match.get(l.type, l.from.j, l.from.i), b = match.get(l.type, l.to.j, l.to.i);
    if (a === undefined || (only && !only.has(li))) { lifts.push(false); rows.push(null); continue; }
    const o = offsets(states[n + 2][l.type]);
    const r = routeLines(u, index, n, l.type, o[l.from.j] + a);
    const x = edgeOfPos(o, r.exit);
    lifts.push(b !== undefined && x.j === l.to.j && x.i === b);
    rows.push([...r.counts].sort((p, q) => p[0] - q[0]));
  }
  return { n, lines, index, match, lifts, rows };
}

/** M v, with M's rows as given and v as counts per line. */
export function multiply(rows: Lifts['rows'], v: readonly number[]): number[] | null {
  const out = new Array<number>(v.length).fill(0);
  for (let i = 0; i < v.length; i++) {
    if (!v[i]) continue;
    const r = rows[i];
    if (!r) return null;
    for (const [j, c] of r) out[j] += v[i] * c;
  }
  return out;
}

/**
 * A circuit's line counts at level n, without unfolding it: each arc's
 * counts are its children's, remembered per (level, type, entry).
 */
export class LineCounter {
  private readonly memo = new Map<string, Map<number, number>>();
  readonly lines: Line[];
  readonly index: Map<string, number>;
  constructor(readonly u: Unfolder, readonly n: number) {
    this.lines = linesAt(u.states, n);
    this.index = new Map(this.lines.map((l, i) => [lineKey(l.type, l.p, l.q), i]));
  }
  /** Counts of a level-`level` arc of a `type`, entered at border position `enter`. */
  arc(level: number, type: HexType, enter: number): Map<number, number> {
    if (level === this.n) {
      const x = this.u.states[level][type].mate[enter];
      return new Map([[this.index.get(lineKey(type, enter, x))!, 1]]);
    }
    const k = `${level}.${type}.${enter}`;
    const hit = this.memo.get(k);
    if (hit) return hit;
    const out = new Map<number, number>();
    for (const [s, e] of this.u.childPasses(level, type, enter)) {
      for (const [i, c] of this.arc(level - 1, childType(type, s)!, e)) out.set(i, (out.get(i) ?? 0) + c);
    }
    this.memo.set(k, out);
    return out;
  }
  /** Counts of a circuit closing in a level-`level` T, given as its child passes. */
  circuit(level: number, type: HexType, passes: readonly (readonly [number, number, number])[]): number[] {
    const v = new Array<number>(this.lines.length).fill(0);
    for (const [s, e] of passes) for (const [i, c] of this.arc(level - 1, childType(type, s)!, e)) v[i] += c;
    return v;
  }
}

export interface Verdict {
  readonly n: number;
  /** distinct lines the circuit uses */
  readonly used: number;
  readonly strong: boolean;
  /** lines that do not lift under the match found (all its lines if none) */
  readonly failing: readonly number[];
  readonly v: readonly number[];
  readonly mv: readonly number[] | null;
  /** what M v is: the target given, the circuit itself again (a copy), or something else */
  readonly kind: 'target' | 'copy' | 'other' | null;
  readonly lifts: Lifts;
  /** types whose level-(n+2) metatile is their level-n one, matched crossing for crossing */
  readonly identity: ReadonlySet<HexType>;
}

/**
 * Is a circuit a strong harmonic at level n? Among the matches that lift
 * every line it uses, prefer one whose M v is `target` (the build's harmonic
 * two levels up, as line counts) when given, else one whose M v is longer
 * than the circuit (not the circuit closing again).
 */
export function verdict(states: readonly State[], n: number, v: readonly number[], u = new Unfolder(states), target?: readonly number[], identity: ReadonlySet<HexType> = new Set(), allLines = true): Verdict {
  const lines = linesAt(states, n);
  const index = new Map(lines.map((l, i) => [lineKey(l.type, l.p, l.q), i]));
  const usedIdx = v.flatMap((c, i) => (c ? [i] : []));
  const used = usedIdx.map((i) => lines[i]);
  const length = (w: readonly number[]) => w.reduce((a, x, i) => a + x * lines[i].tiles, 0);
  const routes = new Map<string, Map<number, number>>();
  const mvUnder = (m: Match): number[] | null => {
    const out = new Array<number>(v.length).fill(0);
    for (const i of usedIdx) {
      const l = lines[i];
      const a = m.get(l.type, l.from.j, l.from.i);
      if (a === undefined) return null;
      const key = `${i}.${a}`;
      let r = routes.get(key);
      if (!r) {
        r = routeLines(u, index, n, l.type, offsets(states[n + 2][l.type])[l.from.j] + a).counts;
        routes.set(key, r);
      }
      for (const [j, c] of r) out[j] += v[i] * c;
    }
    return out;
  };
  const accept = (m: Match): boolean => {
    const w = mvUnder(m);
    if (!w) return false;
    return target ? w.every((x, i) => x === target[i]) : length(w) > length(v);
  };
  // `allLines`: settle every line's crossing too (the matrix needs them); else only the circuit's
  const all = findMatch(states, n, used, allLines ? lines : [], accept, 400, identity);
  const m = all ?? findMatch(states, n, [], allLines ? [...used, ...lines] : used, undefined, 400, identity)!;
  const lifts = liftsUnder(states, n, m.match, u, allLines ? undefined : new Set(usedIdx));
  const failing = usedIdx.filter((i) => !lifts.lifts[i]);
  const mv = multiply(lifts.rows, v);
  const kind = !mv ? null : target && mv.every((x, i) => x === target[i]) ? 'target' : mv.every((x, i) => x === v[i]) ? 'copy' : 'other';
  return { n, used: usedIdx.length, strong: all !== null && failing.length === 0, failing, v, mv, kind, lifts, identity };
}
