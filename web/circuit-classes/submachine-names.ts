/**
 * Arc states named by where their ends sit on the supertile's edges: is the
 * expansion "name -> child names" the same rule at every level?
 *
 * A crossing of a level-n supertile is named (edge, rank), the rank counted
 * from the nearer end of its edge (from the start: 0, 1, ...; from the end:
 * -1, -2, ...). An arc is named (type, entry name, exit name). Its expansion
 * is the list of (slot, child arc name) it runs through. For every name
 * present at levels n and n + d the two expansions are compared.
 *
 *   vite-node circuit-classes/submachine-names.ts -- <rule> <combo> <level>
 */
import { leafOrder } from '../src/core';
import { buildShapes } from '../src/pages/foundations/foundations';

const args = process.argv.slice(2).filter((a) => a !== '--');
const [rule, combo, lvArg] = args;
const L = Number(lvArg);
const TYPES = leafOrder('hex') as readonly string[];
const t0 = Date.now();
const cs = buildShapes([...rule].map(Number), combo, 1);
for (let n = 2; n <= L; n++) cs.extend(n);
console.log(`built ${rule}-${combo} to ${L} in ${((Date.now() - t0) / 1000).toFixed(0)}s, rss ${(process.memoryUsage().rss / 1e6).toFixed(0)} MB`);

/** name[n][type][k]: the crossing's name as a string, and its rank from the nearer end. */
const names: Record<string, string[]>[] = [];
const ranks: Record<string, Int32Array>[] = [];
for (let n = 0; n <= L; n++) {
  names[n] = {};
  ranks[n] = {};
  const per: string[] = [];
  for (const t of TYPES) {
    const T = cs.levels[n][t];
    const nm: string[] = new Array(T.size);
    const rk = new Int32Array(T.size);
    const rows = cs.border(n, t);
    rows.forEach((row, e) => {
      const N = row.length;
      for (let i = 0; i < N; i++) {
        const r = i < N - 1 - i ? i : i - N; // from the start if nearer, else negative from the end
        nm[row[i]] = `${e}.${r}`;
        rk[row[i]] = r >= 0 ? r : -r - 1;
      }
    });
    names[n][t] = nm;
    ranks[n][t] = rk;
    per.push(`${t} ${rows.map((r) => r.length).join('/')}`);
  }
  console.log(`level ${n} crossings per edge: ${per.join('  ')}`);
}

/** Expansion of every named arc at level n: name -> "slot:childname,..." */
function table(n: number): Map<string, { exp: string; len: number; rank: number }> {
  const out = new Map<string, { exp: string; len: number; rank: number }>();
  for (const t of TYPES) {
    const T = cs.levels[n][t];
    for (const k of T.crossings()) {
      const m = T.mate(k);
      if (m < 0) continue;
      const st = cs.enters(n, t, k);
      const exp = st.map((e) => `${e.slot}:${e.type}:${names[n - 1][e.type][e.k]}>${names[n - 1][e.type][cs.levels[n - 1][e.type].mate(e.k)]}`).join(',');
      out.set(`${t}:${names[n][t][k]}>${names[n][t][m]}`, { exp, len: st.length, rank: Math.max(ranks[n][t][k], ranks[n][t][m]) });
    }
  }
  return out;
}
const tabs: (Map<string, { exp: string; len: number; rank: number }> | null)[] = [null];
for (let n = 1; n <= L; n++) tabs[n] = table(n);
for (let n = 1; n <= L; n++) {
  const T = tabs[n]!;
  let longest = 0;
  for (const v of T.values()) longest = Math.max(longest, v.len);
  console.log(`level ${n}: ${T.size} directed arcs, longest route ${longest} child arcs`);
}
const buckets = [0, 1, 2, 4, 8, 16, 32, 1e9];
for (const d of [1, 2]) {
  console.log(`\nname present at level n and n+${d}: same expansion / present, by larger rank of the two ends (<=0, <=1, <=2, <=4, <=8, <=16, <=32, any)`);
  for (let n = 1; n + d <= L; n++) {
    const A = tabs[n]!, B = tabs[n + d]!;
    const same = buckets.map(() => 0), both = buckets.map(() => 0);
    for (const [name, a] of A) {
      const b = B.get(name);
      if (!b) continue;
      for (let i = 0; i < buckets.length; i++) if (a.rank <= buckets[i]) { both[i]++; if (a.exp === b.exp) same[i]++; }
    }
    console.log(`  n=${n}: ` + buckets.map((_, i) => `${same[i]}/${both[i]}`).join('  ') + `   (arcs at n: ${A.size}, at n+${d}: ${B.size})`);
  }
}
console.log(`rss ${(process.memoryUsage().rss / 1e6).toFixed(0)} MB, ${((Date.now() - t0) / 1000).toFixed(0)}s`);
