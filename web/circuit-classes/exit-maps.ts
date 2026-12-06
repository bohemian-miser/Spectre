/**
 * The routing of a supertile and the exit maps of its children, as nodes of
 * a `RouteStore`: shared by no-monsters-exits.ts and no-monsters-closure.ts.
 *
 * - `tops(k)`: every type's own routing at level k, one node per pair of
 *   its edges (`T|e|f`).
 * - `exits(P)`: inside a level-P supertile of each type, for every child
 *   edge, where a strand entering the child there leaves the supertile, one
 *   node per (entry child edge, exit child edge) (`T|s.e|s2.e2`); also how
 *   many weld crossings lie on circuits closing at P.
 */
import type { Level, Tables } from './edge-machine';
import { RouteStore, edgeStarts } from '../src/pages/foundations/routeStore';
import { TYPES } from '../fass-theorem/geom';

export function exitMaps(tb: Tables, levels: readonly Level[], store: RouteStore) {
  const counts = levels.map((l) => l.counts);
  /** Top routing of every type at level k: node per (type, e, e'). */
  function tops(k: number): Map<string, number> {
    const out = new Map<string, number>();
    for (const T of TYPES) {
      const c = counts[k - 1][T];
      const st = edgeStarts(c);
      const partner = levels[k - 1].partner[T];
      for (let e = 0; e < 6; e++) for (let f = 0; f < 6; f++) {
        const map = new Int32Array(c[e]).fill(-1);
        for (let p = 0; p < c[e]; p++) {
          const y = partner[st[e] + p];
          if (y >= st[f] && y < st[f + 1]) map[p] = y - st[f];
        }
        const id = store.intern(k, T, e, T, f, map);
        if (id >= 0) out.set(`${T}|${e}|${f}`, id);
      }
    }
    return out;
  }

  /** Exit maps of every type at level P, one node per (type, slot, edge, exit slot, exit edge); also counts weld crossings on circuits. */
  function exits(Pl: number): { ids: Map<string, number>; onCircuits: number } {
    const prev = levels[Pl - 2];
    const ids = new Map<string, number>();
    let onCircuits = 0;
    for (const T of TYPES) {
      const child = (s: number) => tb.rules[T][s];
      const base = new Int32Array(9);
      const start: number[][] = [];
      for (let s = 0; s < 8; s++) {
        const c = child(s) === 'null' ? [0, 0, 0, 0, 0, 0] : prev.counts[child(s)];
        start.push(edgeStarts(c).slice(0, 6));
        base[s + 1] = base[s] + c.reduce((a, b) => a + b, 0);
      }
      const N = base[8];
      const slotOf = new Int8Array(N), edgeOf = new Int8Array(N), posOf = new Int32Array(N);
      for (let s = 0; s < 8; s++) {
        if (child(s) === 'null') continue;
        const c = prev.counts[child(s)];
        for (let e = 0; e < 6; e++) for (let i = 0; i < c[e]; i++) {
          const x = base[s] + start[s][e] + i;
          slotOf[x] = s; edgeOf[x] = e; posOf[x] = i;
        }
      }
      const arcP = new Int32Array(N);
      for (let s = 0; s < 8; s++) {
        if (child(s) === 'null') continue;
        const st = prev.partner[child(s)];
        for (let i = 0; i < st.length; i++) arcP[base[s] + i] = base[s] + st[i];
      }
      const node = (s: number, e: number, i: number) => base[s] + start[s][e] + i;
      const weld = new Int32Array(N).fill(-1);
      for (const [a, b] of tb.G[T]) {
        const n = prev.counts[child(a.s)][a.e];
        for (let i = 0; i < n; i++) {
          weld[node(a.s, a.e, i)] = node(b.s, b.e, n - 1 - i);
          weld[node(b.s, b.e, n - 1 - i)] = node(a.s, a.e, i);
        }
      }
      // exit[x]: the border crossing (child crossing on an outer child edge) a strand entering the child at x leaves by, -1 on a circuit
      const exit = new Int32Array(N).fill(-2);
      for (let x0 = 0; x0 < N; x0++) {
        if (exit[x0] !== -2) continue;
        const path: number[] = [];
        let x = x0, res = -1;
        for (;;) {
          if (exit[x] !== -2) { res = exit[x]; break; }
          path.push(x);
          const y = arcP[x];
          if (weld[y] < 0) { res = y; break; }
          x = weld[y];
          if (x === x0) { res = -1; break; }
        }
        for (const z of path) exit[z] = res;
      }
      for (let x = 0; x < N; x++) if (exit[x] === -1 && weld[x] >= 0) onCircuits++;
      for (let s = 0; s < 8; s++) {
        if (child(s) === 'null') continue;
        const c = prev.counts[child(s)];
        for (let e = 0; e < 6; e++) {
          const maps = new Map<number, Int32Array>();
          for (let i = 0; i < c[e]; i++) {
            const y = exit[node(s, e, i)];
            if (y < 0) continue;
            const key = slotOf[y] * 8 + edgeOf[y];
            let m = maps.get(key);
            if (!m) maps.set(key, (m = new Int32Array(c[e]).fill(-1)));
            m[i] = posOf[y];
          }
          for (const [key, m] of maps) {
            const s2 = key >> 3, e2 = key & 7;
            const id = store.intern(Pl - 1, child(s), e, child(s2), e2, m);
            ids.set(`${T}|${s}.${e}|${s2}.${e2}`, id);
          }
        }
      }
    }
    return { ids, onCircuits };
  }
  return { tops, exits };
}
