/**
 * The strand walker as a machine on a tile's address.
 *
 * Tape: cell 0 holds the tile's type, cell k (1..L) holds (type of the
 * level-k supertile, slot of the level-(k-1) one in it). States:
 *
 *   STEP(e)     on cell 0, entered by edge e: read the type T, go to UP(PAIR[T][e]) on cell 1
 *   UP(e)       on cell k, read (P, s). UPTABLE[P][s][e] is either
 *                 inside (s', e'): write (P, s'), go to DOWN(child(P, s'), e') on cell k - 1
 *                 outside (j, i of n): write the mark i, go to UP(j) on cell k + 1
 *   DOWN(T, e)  on cell k >= 1, read the mark i: (s, e') = DOWNTABLE[T][e][n - 1 - i],
 *               write (T, s), go to DOWN(child(T, s), e') on cell k - 1
 *               on cell 0: write T, become STEP(e)
 *
 * UPTABLE and DOWNTABLE are `locateChildEdge` and `edgeParts` of
 * `core/transducer.ts`; PAIR is the combination. The marks left on the way up
 * are the crossing's address in the subdivision of the supertile edge.
 * The height of a step is the cell where UP turns into DOWN.
 */
import {
  HEX_TYPES, childType, edgeParts, locateChildEdge, type HexType,
} from '../src/core';
import { pairingTable, patternOf } from '../src/pages/walker/walk';

export const T = HEX_TYPES;
export const tIndex = new Map(T.map((t, i) => [t as string, i] as const));

/** UP rows: [P][s][e] -> inside: 1, s', e' ; outside: 0, j, i, n. Missing: null. */
export interface UpRow { readonly inside: boolean; readonly a: number; readonly b: number; readonly n: number }
export const UP: (UpRow | null)[] = new Array(9 * 48).fill(null);
/** DOWN rows: [T][e] -> list of (s, e') in order along the edge. */
export const DOWN: { s: number; e: number }[][] = [];
/** CHILD[P][s] = type index or -1. */
export const CHILD: Int8Array[] = T.map((P) => Int8Array.from({ length: 8 }, (_, s) => { const c = childType(P, s); return c ? tIndex.get(c)! : -1; }));
T.forEach((P, pi) => {
  for (let s = 0; s < 8; s++) {
    if (CHILD[pi][s] < 0) continue;
    for (let e = 0; e < 6; e++) {
      const loc = locateChildEdge(P, s, e);
      UP[pi * 48 + s * 6 + e] = loc.kind === 'inside' ? { inside: true, a: loc.s, b: loc.e, n: 0 } : { inside: false, a: loc.j, b: loc.i, n: loc.n };
    }
  }
  for (let e = 0; e < 6; e++) DOWN[pi * 6 + e] = edgeParts(P, e).map((p) => ({ s: p.s, e: p.e }));
});

/** PAIR[T * 6 + entry] = exit edge, -1 where the edge carries no crossing. */
export function pairOf(rule: string, combo: string): Int8Array {
  const tab = pairingTable(patternOf([...rule].map(Number), combo));
  const out = new Int8Array(54).fill(-1);
  T.forEach((t, ti) => { for (const [a, b] of tab.get(t as HexType) ?? []) out[ti * 6 + a] = b; });
  return out;
}

export const upName = (row: number): string => { const u = UP[row]!; const P = Math.floor(row / 48), s = Math.floor(row / 6) % 8, e = row % 6; return `${T[P]} ${s} ${e} -> ${u.inside ? `in ${u.a} ${u.b}` : `out ${u.a} ${u.b}/${u.n}`}`; };
export const downName = (row: number): string => { const te = Math.floor(row / 5), idx = row % 5; const p = DOWN[te][idx]; return `${T[Math.floor(te / 6)]} ${te % 6} [${idx}/${DOWN[te].length}] -> ${p.s} ${p.e}`; };

export interface Walk {
  readonly L: number;
  readonly root: number;
  readonly N: number;
  /** Per step: tile address (slots from the top, base 8), type, entry and exit edge, height of the crossing out of the tile. */
  readonly id: Int32Array;
  readonly type: Uint8Array;
  readonly entry: Uint8Array;
  readonly exit: Uint8Array;
  readonly height: Uint8Array;
  /** Per step and level m < height: the edge of the level-m supertile left, the edge of the level-m supertile arrived in, the mark at cell m (m >= 1) and its n. Index step * (L + 1) + m. */
  readonly outEdge: Uint8Array;
  readonly inEdge: Uint8Array;
  readonly mark: Uint8Array;
  readonly markN: Uint8Array;
  /** How often each row fired. */
  readonly pairCount: Int32Array;
  readonly upCount: Int32Array;
  readonly downCount: Int32Array;
  /** Rows by the cell they fired on: [cell][row]. */
  readonly upAt: Int32Array[];
  readonly downAt: Int32Array[];
}

/** Walks the circuit through the tile `startId` (slots from the top of a level-L supertile of type `root`) entered by `startEntry`, at most `cap` steps. Null when the strand leaves the supertile or does not close. */
export function walk(pair: Int8Array, root: number, L: number, startId: number, startEntry: number, cap = 4e6): Walk | null {
  const slot = new Int8Array(L + 1), ptype = new Int8Array(L + 1);
  ptype[L] = root;
  for (let k = L; k >= 1; k--) { slot[k] = Math.floor(startId / 8 ** (k - 1)) % 8; ptype[k - 1] = CHILD[ptype[k]][slot[k]]; if (ptype[k - 1] < 0) return null; }
  const W = L + 1;
  let capN = 1024;
  let id = new Int32Array(capN), type = new Uint8Array(capN), entry = new Uint8Array(capN), exit = new Uint8Array(capN), height = new Uint8Array(capN);
  let outEdge = new Uint8Array(capN * W), inEdge = new Uint8Array(capN * W), mark = new Uint8Array(capN * W), markN = new Uint8Array(capN * W);
  const grow = <A extends Int32Array | Uint8Array>(a: A): A => { const b = new (a.constructor as new (n: number) => A)(a.length * 2); b.set(a); return b; };
  const pairCount = new Int32Array(54), upCount = new Int32Array(9 * 48), downCount = new Int32Array(54 * 5);
  const upAt = Array.from({ length: W }, () => new Int32Array(9 * 48)), downAt = Array.from({ length: W }, () => new Int32Array(54 * 5));
  let cur = startId, e = startEntry, N = 0;
  const mk = new Int8Array(W), mn = new Int8Array(W);
  for (;;) {
    if (N === capN) { capN *= 2; id = grow(id); type = grow(type); entry = grow(entry); exit = grow(exit); height = grow(height); outEdge = grow(outEdge); inEdge = grow(inEdge); mark = grow(mark); markN = grow(markN); }
    const t = ptype[0];
    const x = pair[t * 6 + e];
    if (x < 0) return null;
    pairCount[t * 6 + e]++;
    id[N] = cur; type[N] = t; entry[N] = e; exit[N] = x;
    const base = N * W;
    let k = 1, ee = x;
    for (;;) {
      if (k > L) return null;
      outEdge[base + k - 1] = ee;
      const row = ptype[k] * 48 + slot[k] * 6 + ee;
      const u = UP[row]!;
      upCount[row]++; upAt[k][row]++;
      if (u.inside) {
        slot[k] = u.a;
        let tt = CHILD[ptype[k]][u.a];
        ee = u.b;
        height[N] = k;
        for (let m = k - 1; m >= 1; m--) {
          inEdge[base + m] = ee;
          const te = tt * 6 + ee;
          const idx = mn[m] - 1 - mk[m];
          const p = DOWN[te][idx];
          if (DOWN[te].length !== mn[m]) throw new Error('edge parts differ across a seam');
          downCount[te * 5 + idx]++; downAt[m][te * 5 + idx]++;
          ptype[m] = tt; slot[m] = p.s;
          tt = CHILD[tt][p.s]; ee = p.e;
        }
        inEdge[base] = ee;
        ptype[0] = tt;
        break;
      }
      mk[k] = u.b; mn[k] = u.n; mark[base + k] = u.b; markN[base + k] = u.n;
      ee = u.a;
      k++;
    }
    e = ee;
    cur = 0;
    for (let m = L; m >= 1; m--) cur = cur * 8 + slot[m];
    N++;
    if (cur === startId && e === startEntry) break;
    if (N >= cap) return null;
  }
  return { L, root, N, id: id.slice(0, N), type: type.slice(0, N), entry: entry.slice(0, N), exit: exit.slice(0, N), height: height.slice(0, N), outEdge: outEdge.slice(0, N * W), inEdge: inEdge.slice(0, N * W), mark: mark.slice(0, N * W), markN: markN.slice(0, N * W), pairCount, upCount, downCount, upAt, downAt };
}

/** The same walk started just after its first top-height crossing, so that visits at every level start at step 0. */
export function fromTop(pair: Int8Array, w: Walk): Walk {
  let i = 0;
  while (w.height[i] !== w.L) i++;
  const j = (i + 1) % w.N;
  return walk(pair, w.root, w.L, w.id[j], w.entry[j])!;
}

/** The walk the other way round. */
export const reversed = (pair: Int8Array, w: Walk): Walk => fromTop(pair, walk(pair, w.root, w.L, w.id[0], w.exit[0])!);

export interface Visits {
  /** Per visit: first step, supertile address (id >> 3m), edge entered by, edge left by, height of the crossing in and out. */
  readonly start: Int32Array;
  readonly sid: Int32Array;
  readonly inE: Uint8Array;
  readonly outE: Uint8Array;
  readonly inH: Uint8Array;
  readonly outH: Uint8Array;
}

/** The visits of a walk (from `fromTop`) to level-m supertiles. */
export function visits(w: Walk, m: number): Visits {
  const W = w.L + 1, N = w.N;
  const start: number[] = [];
  for (let i = 0; i < N; i++) if (w.height[(i + N - 1) % N] > m) start.push(i);
  const V = start.length;
  const out: Visits = { start: Int32Array.from(start), sid: new Int32Array(V), inE: new Uint8Array(V), outE: new Uint8Array(V), inH: new Uint8Array(V), outH: new Uint8Array(V) };
  for (let v = 0; v < V; v++) {
    const a = start[v], prev = (a + N - 1) % N, last = (start[(v + 1) % V] + N - 1) % N;
    out.sid[v] = Math.floor(w.id[a] / 8 ** m);
    out.inE[v] = w.inEdge[prev * W + m];
    out.outE[v] = w.outEdge[last * W + m];
    out.inH[v] = w.height[prev];
    out.outH[v] = w.height[last];
  }
  return out;
}

/** The address of step i's exit crossing on the edge of its level-m supertile: edge, then position/parts from level m down to 1. */
export function edgeAddress(w: Walk, i: number, m: number, entering = false): string {
  const W = w.L + 1;
  const parts: string[] = [];
  for (let k = m; k >= 1; k--) { const n = w.markN[i * W + k], x = w.mark[i * W + k]; parts.push(`${entering ? n - 1 - x : x}`); }
  return `${(entering ? w.inEdge : w.outEdge)[i * W + m]}:${parts.join('')}`;
}
