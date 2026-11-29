/**
 * Which crossings of the seams under its birth supertile a chain member uses:
 * for each child slot and edge at the level below its birth, the positions
 * along the edge of the crossings the member passes, as runs, out of the
 * edge's crossings; and the same one level further down for the seams inside
 * each child.
 *
 *   vite-node circuit-classes/submachine-seams.ts -- <rule> <combo> <level> <family> [type] [depth]
 */
import { leafOrder } from '../src/core';
import { buildShapes, readVisits } from '../src/pages/foundations/foundations';
import { familyOf, type BornCircuit } from '../src/pages/shapes/circuitShapes';

const TYPES = leafOrder('hex') as readonly string[];
const args = process.argv.slice(2).filter((a) => a !== '--');
const [rule, combo, lvArg, fam, typeArg, depthArg] = args;
const L = Number(lvArg), type = typeArg ?? 'Delta', DEPTH = Number(depthArg ?? 1);
const cs = buildShapes([...rule].map(Number), combo, 1);
for (let n = 2; n <= L; n++) cs.extend(n);
const runs = (xs: number[]): string => {
  xs.sort((a, b) => a - b);
  const out: string[] = [];
  for (let i = 0; i < xs.length; ) {
    let j = i;
    while (j + 1 < xs.length && xs[j + 1] === xs[j] + 1) j++;
    out.push(i === j ? `${xs[i]}` : `${xs[i]}-${xs[j]}`);
    i = j + 1;
  }
  return out.join(' ');
};
const byLevel = new Map<number, BornCircuit>();
for (const c of cs.born) if (c.type === type && familyOf(c) === fam && (byLevel.get(c.level)?.length ?? 0) < c.length) byLevel.set(c.level, c);
for (const n of [...byLevel.keys()].sort((a, b) => a - b)) {
  const c = byLevel.get(n)!;
  const v = readVisits(cs, c, Math.max(0, n - DEPTH));
  console.log(`\n${c.length}@${n}`);
  for (let m = n - 1; m >= Math.max(0, n - DEPTH); m--) {
    const lv = v[m]!;
    const used = new Map<string, number[]>();
    const total = new Map<string, number>();
    for (let i = 0; i < lv.rawIds.length; i++) {
      const t = TYPES[lv.rawTypes[i]];
      const rows = cs.border(m, t);
      for (const k of [lv.rawPlaces[i], cs.levels[m][t].mate(lv.rawPlaces[i])]) {
        const e = rows.findIndex((r) => r.includes(k));
        const key = `${lv.rawIds[i].toString(8).padStart(n - m, '0')} ${t} edge ${e}`;
        (used.get(key) ?? used.set(key, []).get(key)!).push(rows[e].indexOf(k));
        total.set(key, rows[e].length);
      }
    }
    console.log(`  level ${m}:`);
    for (const key of [...used.keys()].sort()) console.log(`    ${key}: ${used.get(key)!.length} of ${total.get(key)}: ${runs(used.get(key)!)}`);
  }
}
