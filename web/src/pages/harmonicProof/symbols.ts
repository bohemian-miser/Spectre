/**
 * The substitution phi induces on level-f arcs with their neighbourhoods.
 *
 * A symbol is a level-f arc (type, border positions p < q) together with the
 * patch of pieces around it to radius R (`patchKey`). The image of a symbol
 * is read off one occurrence: the level-(f+2) walk from phi(p) to phi(q) on
 * that occurrence's pieces (`segment`), taken two levels down, each child arc
 * again a symbol. `close` repeats this from a starting set until no new
 * symbol appears, solving phi on every symbol's arc as it goes, and checks
 * that every occurrence met of a symbol has the same image.
 */
import type { HexType } from '../../core';
import type { State } from '../period/period';
import { solveArcs, type Arc, type PartialPhi } from './csp';
import { twoDown } from './chain';
import { patchHash } from './patch';
import { edgeOfPos, offsets, PieceGraph } from './simulation';
import type { RawVisit, Unfolder } from './unfold';

export interface Occurrence { readonly type: HexType; readonly p: number; readonly q: number; readonly id: string }

export const symbolOf = (g: PieceGraph, R: number, v: RawVisit): { key: string; occ: Occurrence } => {
  const id = v.path.join('.');
  const p = Math.min(v.enter, v.exit), q = Math.max(v.enter, v.exit);
  return { key: `${v.type}.${p}.${q}|${patchHash(g, id, R)}`, occ: { type: v.type, p, q, id } };
};

/**
 * The level-(f+2) walk realising one arc: from phi(p) entering piece `id`,
 * up to the exit through phi(q) at which the walk, backtracks cancelled, is
 * back at the piece alone. Null if it leaves the top supertile, or gets more
 * than `depth` pieces away, first.
 */
export function segment(hi: State, lo: State, g: PieceGraph, occ: Occurrence, phi: PartialPhi, depth: number): { visits: RawVisit[]; maxDepth: number } | null {
  const oLo = offsets(lo[occ.type]);
  const P = edgeOfPos(oLo, occ.p), Q = edgeOfPos(oLo, occ.q);
  const vp = phi.get(occ.type, P.j, P.i), vq = phi.get(occ.type, Q.j, Q.i);
  if (vp === undefined || vq === undefined) return null;
  const visits: RawVisit[] = [];
  const stack = [occ.id];
  let cur = occ.id;
  let T = occ.type;
  let pos = offsets(hi[T])[P.j] + vp;
  let maxDepth = 0;
  for (let s = 0; s < 1e6; s++) {
    const b = hi[T], o = offsets(b);
    const exit = b.mate[pos];
    visits.push({ path: cur === '' ? [] : cur.split('.').map(Number), type: T, enter: pos, exit });
    const x = edgeOfPos(o, exit);
    if (cur === occ.id && stack.length === 1 && x.j === Q.j && x.i === vq) return { visits, maxDepth };
    const n = g.neighbours(cur)[x.j];
    if (!n) return null;
    if (stack.length >= 2 && stack[stack.length - 2] === n.id) stack.pop();
    else stack.push(n.id);
    maxDepth = Math.max(maxDepth, stack.length - 1);
    if (stack.length - 1 > depth) return null;
    const m = b.perEdge[x.j];
    cur = n.id;
    T = n.type;
    pos = offsets(hi[T])[n.jj] + (m - 1 - x.i);
  }
  return null;
}

export interface SymbolSystem {
  /** symbol key -> index */
  readonly index: Map<string, number>;
  readonly keys: string[];
  /** per symbol: its arc's chords at level f */
  readonly chords: number[];
  /** per symbol: image as [child symbol index, count][] */
  readonly image: (readonly [number, number][] | null)[];
  readonly occurrences: Occurrence[];
  readonly phi: PartialPhi | null;
  readonly closed: boolean;
  readonly failures: string[];
  /** occurrences whose image was recomputed and compared, and how many disagreed */
  readonly checked: number;
  readonly disagreed: number;
  readonly maxDepth: number;
}

export interface CloseOptions { readonly f: number; readonly R: number; readonly depth: number; readonly injective?: boolean; readonly maxSymbols?: number; readonly recheck?: number; readonly log?: (s: string) => void }

/** The closure of the symbols of `start` (raw level-f visits of one circuit) under phi's image. */
export function close(states: readonly State[], u: Unfolder, g: PieceGraph, start: readonly RawVisit[], opt: CloseOptions): SymbolSystem {
  const { f, R, depth } = opt;
  const lo = states[f], hi = states[f + 2];
  const index = new Map<string, number>();
  const keys: string[] = [];
  const occurrences: Occurrence[] = [];
  const extra: Occurrence[][] = [];
  const add = (v: RawVisit): number => {
    const { key, occ } = symbolOf(g, R, v);
    let i = index.get(key);
    if (i === undefined) {
      i = keys.length;
      index.set(key, i);
      keys.push(key);
      occurrences.push(occ);
      extra.push([]);
    } else if (extra[i].length < (opt.recheck ?? 2) && occ.id !== occurrences[i].id) extra[i].push(occ);
    return i;
  };
  for (const v of start) add(v);
  const image: ([number, number][] | null)[] = [];
  const failures: string[] = [];
  let phi: PartialPhi | null = null;
  const relCache = new Map<string, Map<number, readonly number[]>>();
  let done = 0;
  let maxDepth = 0;
  const imageOf = (occ: Occurrence): { img: [number, number][]; depth: number } | null => {
    const seg = segment(hi, lo, g, occ, phi!, depth);
    if (!seg) return null;
    const counts = new Map<number, number>();
    for (const c of twoDown(u, f, seg.visits)) {
      const i = add(c);
      counts.set(i, (counts.get(i) ?? 0) + 1);
    }
    return { img: [...counts].sort((a, b) => a[0] - b[0]), depth: seg.maxDepth };
  };
  while (done < keys.length) {
    if (opt.maxSymbols && keys.length > opt.maxSymbols) {
      failures.push(`more than ${opt.maxSymbols} symbols`);
      break;
    }
    // phi on every symbol's arc so far
    const arcs: Arc[] = occurrences.map((o, i) => ({ T: o.type, p: o.p, q: o.q, at: { g, id: o.id, depth }, key: keys[i] }));
    const s = solveArcs(lo, hi, arcs, undefined, 1, relCache, opt.injective ?? true);
    if (!s.ok) {
      failures.push(`no phi on ${keys.length} symbols (wiped ${s.wiped})`);
      break;
    }
    // keep earlier values where possible: a fresh solve may choose differently, so images are recomputed
    phi = s.solutions[0];
    image.length = 0;
    const before = keys.length;
    for (let i = 0; i < before; i++) {
      const r = imageOf(occurrences[i]);
      if (!r) { failures.push(`symbol ${i} has no segment`); image.push(null); continue; }
      maxDepth = Math.max(maxDepth, r.depth);
      image.push(r.img);
    }
    opt.log?.(`symbols ${before} -> ${keys.length}`);
    done = before;
    if (failures.length) break;
  }
  // every recorded second occurrence must have the same image
  let checked = 0, disagreed = 0;
  if (phi && !failures.length) {
    for (let i = 0; i < image.length; i++) for (const occ of extra[i]) {
      const n = keys.length;
      const r = imageOf(occ);
      checked++;
      const same = r && image[i] && r.img.length === image[i]!.length && r.img.every((x, k) => x[0] === image[i]![k][0] && x[1] === image[i]![k][1]);
      if (!same || keys.length !== n) disagreed++;
    }
  }
  const chords = occurrences.map((o) => lo[o.type].chords[o.p]);
  return { index, keys, chords, image, occurrences, phi, closed: !failures.length && image.length === keys.length, failures, checked, disagreed, maxDepth };
}
