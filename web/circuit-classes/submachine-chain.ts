/**
 * The arcs a chain member runs through at each level below its birth, named
 * by where their ends sit on the supertile's edges (edge, rank from the
 * nearer end, as `submachine-names.ts`).
 *
 * With `list` for the family: every family of the type with the longest
 * circuit it closes at each level.
 *
 *   vite-node circuit-classes/submachine-chain.ts -- <rule> <combo> <level> <family|list> [type] [listTop]
 */
import { leafOrder } from '../src/core';
import { buildShapes, readVisits } from '../src/pages/foundations/foundations';
import { familyOf } from '../src/pages/shapes/circuitShapes';

const args = process.argv.slice(2).filter((a) => a !== '--');
const [rule, combo, lvArg, fam, typeArg, listArg] = args;
const L = Number(lvArg);
const type = typeArg ?? 'Delta';
const LIST = Number(listArg ?? 40);
const TYPES = leafOrder('hex') as readonly string[];
const cs = buildShapes([...rule].map(Number), combo, 1);
for (let n = 2; n <= L; n++) cs.extend(n);
console.log(`built to ${L}, rss ${(process.memoryUsage().rss / 1e6).toFixed(0)} MB`);

const nameCache = new Map<string, { edge: Int8Array; rank: Int32Array; of: Int32Array }>();
function edges(n: number, t: string) {
  const key = `${n} ${t}`;
  let hit = nameCache.get(key);
  if (!hit) {
    const size = cs.levels[n][t].size;
    hit = { edge: new Int8Array(size).fill(-1), rank: new Int32Array(size), of: new Int32Array(size) };
    cs.border(n, t).forEach((row, e) => row.forEach((p, i) => { hit!.edge[p] = e; hit!.rank[p] = i < row.length - 1 - i ? i : i - row.length; hit!.of[p] = row.length; }));
    nameCache.set(key, hit);
  }
  return hit;
}
const nm = (n: number, t: string, k: number) => { const E = edges(n, t); return `${E.edge[k]}.${E.rank[k]}`; };

if (fam === 'list') {
  const fams = new Map<string, Map<number, number>>();
  for (const c of cs.born) if (c.type === type) { const f = fams.get(familyOf(c)) ?? fams.set(familyOf(c), new Map()).get(familyOf(c))!; f.set(c.level, Math.max(f.get(c.level) ?? 0, c.length)); }
  for (const [f, m] of [...fams].sort()) console.log(`  family ${f}: ${[...m].sort((a, b) => a[0] - b[0]).map(([n, l]) => `${l}@${n}`).join(' ')}`);
}
const byLevel = new Map<number, (typeof cs.born)[number]>();
for (const c of cs.born) if (c.type === type && familyOf(c) === fam && (byLevel.get(c.level)?.length ?? 0) < c.length) byLevel.set(c.level, c);
for (const n of [...byLevel.keys()].sort((a, b) => a - b)) {
  const c = byLevel.get(n)!;
  const v = readVisits(cs, c, 0);
  console.log(`\n${c.length} at level ${n} (${type}, family ${fam})`);
  for (let m = n - 1; m >= 0; m--) {
    const lv = v[m]!;
    const N = lv.rawIds.length;
    const arcs = new Set<string>();
    let oneEdge = 0, maxRank = 0, sumRank = 0;
    const lines: string[] = [];
    const through: string[] = [];
    for (let i = 0; i < N; i++) {
      const t = TYPES[lv.rawTypes[i]], k = lv.rawPlaces[i], mate = cs.levels[m][t].mate(k);
      const E = edges(m, t);
      const name = `${t}:${nm(m, t, k)}>${nm(m, t, mate)}`;
      arcs.add(name);
      if (E.edge[k] === E.edge[mate]) oneEdge++;
      else through.push(`${lv.rawIds[i].toString(8).padStart(n - m, '0')} ${name}`);
      const r = Math.max(E.rank[k] >= 0 ? E.rank[k] : -E.rank[k] - 1, E.rank[mate] >= 0 ? E.rank[mate] : -E.rank[mate] - 1);
      maxRank = Math.max(maxRank, r);
      sumRank += r;
      if (m >= 1 && N <= LIST) lines.push(`      ${lv.rawIds[i].toString(8).padStart(n - m, '0')} ${name} len ${cs.levels[m][t].len(k)} of=${E.of[k]}/${E.of[mate]}`);
    }
    console.log(`  level ${m}: ${N} visits, ${new Set(lv.rawIds).size} supertiles, ${lv.kept.length} kept, ${oneEdge} in and out by one edge, ${arcs.size} names, largest rank ${maxRank}`);
    for (const l of lines) console.log(l);
    if (!lines.length && through.length && through.length <= 16) console.log(`      edge to another edge: ${through.join('; ')}`);
  }
}
