/**
 * Independent check of repeating.json: pairings per type per level from
 * period.ts `run` + `edgePairs`, cross-checked against the Unfolder walk
 * (`supertileStrands`) and, to a lower level, a walk through the geometry
 * (buildSystem tiles glued by shared edge midpoints, no `compose`).
 *
 * Usage: vite-node sanity/pairings.ts <rule> <combo,...> [maxLevel] [geomLevel]
 * Prints JSON lines, one per combo.
 */
import { HEX_TYPES, buildSystem, flatten, leafOrder, transPt, type HexType } from '../src/core';
import { HEX_OUTLINE } from '../src/lib/hexBoard';
import { run, type State } from '../src/pages/period/period';
import { edgePairs, supertileStrands } from '../src/pages/strongHarmonics/edgeSummary';
import { Unfolder } from '../src/pages/harmonicProof/unfold';
import { crossingsOn } from '../src/pages/strongHarmonics/metaEdge';
import { edgeOfPos, offsets } from '../src/pages/harmonicProof/simulation';

const [rule, combos, maxArg, geomArg] = process.argv.slice(2);
const subset = [...rule].map(Number);
const MAX = Number(maxArg ?? 8);
const GEOM = Number(geomArg ?? 3);
const STRANDS = Number(process.argv[6] ?? 4);

if (leafOrder('hex').join() !== HEX_TYPES.join()) console.error('leafOrder differs from HEX_TYPES:', leafOrder('hex').join());

type Pair = string; // "j.i-j.i" with the smaller end first
const fmt = (a: { j: number; i: number }, b: { j: number; i: number }): Pair => {
  const x = `${a.j}.${a.i}`, y = `${b.j}.${b.i}`;
  return a.j < b.j || (a.j === b.j && a.i < b.i) ? `${x}-${y}` : `${y}-${x}`;
};
const keyOf = (perEdge: readonly number[], pairs: Pair[]): string => `${perEdge.join('')}:${[...pairs].sort().join(' ')}`;

/** Walk through the actual tiles of a level-k T. */
function geomPairs(states: readonly State[], k: number, T: HexType): string {
  const tiles = flatten(buildSystem('hex', k)[T]);
  const mid = (xf: Parameters<typeof transPt>[0], e: number): string => {
    const a = transPt(xf, HEX_OUTLINE[e]), b = transPt(xf, HEX_OUTLINE[(e + 1) % 6]);
    const f = (v: number): string => { const t = v.toFixed(3); return t === '-0.000' ? '0.000' : t; };
    return `${f((a.x + b.x) / 2)},${f((a.y + b.y) / 2)}`;
  };
  const at = new Map<string, { id: string; e: number }[]>();
  for (const t of tiles) for (let e = 0; e < 6; e++) {
    const m = mid(t.xform, e);
    (at.get(m) ?? at.set(m, []).get(m)!).push({ id: t.id, e });
  }
  const byId = new Map(tiles.map((t) => [t.id, t]));
  // border crossings in order per supertile edge
  const borderPos = new Map<string, { j: number; i: number }>();
  const perEdge: number[] = [];
  for (let j = 0; j < 6; j++) {
    const c = crossingsOn(T, j, k, subset);
    perEdge.push(c.length);
    c.forEach((x, i) => borderPos.set(`${x.path.join('.')}|${x.edge}`, { j, i }));
  }
  /** Tile chord: exit edge for an entry edge. */
  const exitOf = (type: HexType, e: number): number => {
    const b = states[0][type], o = offsets(b);
    let pos = -1;
    for (let p = 0; p < b.mate.length; p++) if (edgeOfPos(o, p).j === e) pos = p;
    if (pos < 0) throw new Error(`${type} has no crossing on edge ${e}`);
    return edgeOfPos(o, b.mate[pos]).j;
  };
  const pairs: Pair[] = [];
  const done = new Set<string>();
  for (const [key, start] of borderPos) {
    if (done.has(key)) continue;
    let [id, es] = key.split('|');
    let e = Number(es);
    for (let guard = 0; ; guard++) {
      if (guard > 1e6) throw new Error('walk does not end');
      const t = byId.get(id)!;
      const x = exitOf(t.type as HexType, e);
      const nb = at.get(mid(t.xform, x))!.find((n) => n.id !== id);
      if (!nb) {
        const k2 = `${id}|${x}`;
        const end = borderPos.get(k2);
        if (!end) throw new Error(`exit ${k2} is not a border crossing`);
        done.add(key); done.add(k2);
        pairs.push(fmt(start, end));
        break;
      }
      id = nb.id; e = nb.e;
    }
  }
  return keyOf(perEdge, pairs);
}

const digitsOf = (c: string): number[] => [...c].map((ch) => parseInt(ch, 36));
for (const combo of combos.split(',')) {
  const r = run(subset, digitsOf(combo), MAX);
  const u = new Unfolder(r.states);
  const levels: Record<string, string>[] = [];
  const problems: string[] = [];
  for (let L = 0; L < r.states.length; L++) {
    const row: Record<string, string> = {};
    for (const T of HEX_TYPES) {
      const b = r.states[L][T];
      const ep = keyOf(b.perEdge, edgePairs(r.states, L, T).map((x) => fmt(x.from, x.to)));
      row[T] = ep;
      if (L <= STRANDS) {
        // Unfolder walk (supertileStrands): the first tile the strand enters and the last it leaves
        // must be the border tile edges of its two ends, in metaEdge's border order.
        const s0 = supertileStrands(u, L, T);
        const piece = (e: { j: number; i: number }): string => { const x = crossingsOn(T, e.j, L, subset)[e.i]; return x ? `${x.path.join('.')}|${x.edge}` : 'none'; };
        for (const pr of s0.pairs) {
          const st = pr.steps, f = st[0], l = st[st.length - 1];
          const a = `${f.path.join('.')}|${f.entry}`, z = `${l.path.join('.')}|${l.exit}`;
          if (a !== piece(pr.from) || z !== piece(pr.to)) problems.push(`L${L} ${T}: walk ${a}..${z} vs ends ${piece(pr.from)}..${piece(pr.to)}`);
        }
      }
      if (L >= 1 && b.mate.length <= 5000) for (let p = 0; p < b.mate.length; p++) {
        const passes = u.childPasses(L, T, p);
        const last = passes[passes.length - 1];
        const q = u.comp(L, T).border.findIndex((c) => c.slot === last[0] && c.pos === last[2]);
        if (q !== b.mate[p]) problems.push(`L${L} ${T}: unfolder ends ${p}->${q}, edgePairs ${b.mate[p]}`);
      }
      if (L <= GEOM) {
        const g = geomPairs(r.states, L, T);
        if (g !== ep) problems.push(`L${L} ${T}: geometry ${g} vs edgePairs ${ep}`);
      }
    }
    levels.push(row);
  }
  console.log(JSON.stringify({ rule, combo, levels, problems }));
}
