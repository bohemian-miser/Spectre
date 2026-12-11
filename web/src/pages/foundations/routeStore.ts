/**
 * Partial maps between supertile edges, interned with their sub-maps: the
 * residual trees of `circuit-classes/edge-machine.ts`, for any map between
 * two edges of the same level, not only a supertile's own routing.
 *
 * An edge of a level-m supertile is named by its class (an edge's crossings
 * and its pieces depend only on its class). A crossing has an own position
 * along the edge. Edge e of a type S at level m is the parts of B[S][e],
 * each a child edge traversed backwards: own position p lies in part i,
 * at own position n_i - 1 - (p - off_i) of that child edge
 * (`descend` in edge-machine.ts).
 *
 * `intern(m, A, B, map)` stores the map from edge A's crossings to edge B's
 * (each `S.e`), -1 where undefined, and recursively every non-empty
 * sub-map between a part of A and a part of B. Two maps with the same level,
 * edge classes and values are one node.
 */
import type { ResidualNode } from './machineClasses';

export interface EdgeTables {
  readonly B: Record<string, readonly { s: number; e: number }[][]>;
  readonly rules: Record<string, readonly string[]>;
  readonly classes: Record<string, readonly number[]>;
  /** counts[m - 1][type][edge]: crossings on each edge of a level-m supertile, m >= 1 (index 0 is level 1). */
  readonly counts: readonly Record<string, readonly number[]>[];
}

interface Part { readonly type: string; readonly e: number; readonly off: number; readonly n: number }

export class RouteStore {
  readonly nodes: ResidualNode[] = [];
  /** The map itself, kept for nodes at levels up to `keepMaps`. */
  readonly maps = new Map<number, Int32Array>();
  private readonly ids = new Map<string, number>();
  private readonly partsMemo = new Map<string, Part[]>();
  constructor(private readonly t: EdgeTables, private readonly keepMaps = 0) {}

  /** Parts of an edge of the given class (the same for every edge of that class). */
  partCount(edge: string): number {
    for (const [type, cs] of Object.entries(this.t.classes)) {
      const e = cs.findIndex((c) => `c${c}` === edge);
      if (e >= 0) return this.t.B[type][e].length;
    }
    throw new Error(`no edge of class ${edge}`);
  }

  edgeName(type: string, e: number): string {
    return `c${this.t.classes[type][e]}`;
  }

  parts(m: number, type: string, e: number): Part[] {
    const key = `${m}|${type}|${e}`;
    let ps = this.partsMemo.get(key);
    if (!ps) {
      ps = [];
      let off = 0;
      for (const { s, e: ce } of this.t.B[type][e]) {
        const ct = this.t.rules[type][s];
        const n = this.t.counts[m - 2][ct][ce];
        ps.push({ type: ct, e: ce, off, n });
        off += n;
      }
      this.partsMemo.set(key, ps);
    }
    return ps;
  }

  /** Intern the map at level m from edge (ta, ea) to edge (tb, eb); returns its node id, or -1 for an empty map. */
  intern(m: number, ta: string, ea: number, tb: string, eb: number, map: Int32Array): number {
    let any = false;
    for (let i = 0; i < map.length; i++) if (map[i] >= 0) { any = true; break; }
    if (!any) return -1;
    let h1 = 0x811c9dc5, h2 = 0x1b873593;
    for (let i = 0; i < map.length; i++) {
      const v = map[i] + 2;
      h1 = Math.imul(h1 ^ v, 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ (v + i * 7919), 0x5bd1e995) >>> 0;
    }
    const from = this.edgeName(ta, ea), to = this.edgeName(tb, eb);
    const hash = `${map.length}:${h1.toString(36)}:${h2.toString(36)}`;
    const key = `${m}|${from}|${to}|${hash}`;
    const have = this.ids.get(key);
    if (have !== undefined) return have;
    const next: [number, number, number][] = [];
    if (m > 1) {
      const pa = this.parts(m, ta, ea), pb = this.parts(m, tb, eb);
      const partOf = (ps: Part[], p: number): number => {
        let i = 0;
        while (p >= ps[i].off + ps[i].n) i++;
        return i;
      };
      const subs = new Map<number, Int32Array>();
      for (let p = 0; p < map.length; p++) {
        const q = map[p];
        if (q < 0) continue;
        const i = partOf(pa, p), k = partOf(pb, q);
        const key2 = i * 64 + k;
        let sub = subs.get(key2);
        if (!sub) subs.set(key2, (sub = new Int32Array(pa[i].n).fill(-1)));
        sub[pa[i].n - 1 - (p - pa[i].off)] = pb[k].n - 1 - (q - pb[k].off);
      }
      for (const [key2, sub] of [...subs].sort((x, y) => x[0] - y[0])) {
        const i = key2 >> 6, k = key2 & 63;
        next.push([i, k, this.intern(m - 1, pa[i].type, pa[i].e, pb[k].type, pb[k].e, sub)]);
      }
    }
    const id = this.nodes.length;
    this.nodes.push({ m, from, to, hash, next });
    this.ids.set(key, id);
    if (m <= this.keepMaps) this.maps.set(id, map.slice());
    return id;
  }
}

/** Own positions of each edge of a level-m type within its boundary order (edges 0..5 in turn). */
export function edgeStarts(counts: readonly number[]): number[] {
  const out = [0];
  for (const c of counts) out.push(out[out.length - 1] + c);
  return out;
}
