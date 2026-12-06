/**
 * The strong-harmonics sweep in tables, for the page and the report: per level
 * of the pieces, how many circuits are strong harmonics and what M v gives
 * for them; and how many lines lift under one match for all lines together.
 *
 *   node_modules/.bin/vite-node circuit-classes/strong-harmonics-summary.ts -- 023468
 *
 * Writes public/data/strong-harmonics/<rule>.json and prints the tables.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const rule = process.argv.slice(2).filter((a) => a !== '--')[0] ?? '023468';
const lines = readFileSync(new URL(`./data/strong-harmonics/${rule}.jsonl`, import.meta.url), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const rows = [0, 1, 2].map((n) => {
  let tested = 0, strong = 0, withHarmonic = 0, target = 0, copy = 0, other = 0, none = 0, nomatch = 0, combosWithStrong = 0;
  for (const l of lines) {
    let any = false;
    for (const c of l.circuits) {
      const x = c.byN?.find((y: any) => y.n === n);
      if (!x) continue;
      tested++;
      if (!x.strong) continue;
      strong++; any = true;
      if (x.harmonic !== null) { withHarmonic++; if (x.matches) target++; else nomatch++; }
      // what M v is: the build's harmonic, the circuit again (same length), another circuit closing two levels up, or none of these
      if (x.matches) continue;
      if (x.mvLength === c.length) copy++;
      else if (x.equals && x.equals.length) other++;
      else none++;
    }
    if (any) combosWithStrong++;
  }
  return { n, combos: lines.length, combosWithStrong, tested, strong, withHarmonic, target, nomatch, copy, other, none };
});
const tables = [0, 1, 2].map((n) => {
  const t = lines.map((l) => l.tables.find((x: any) => x.n === n));
  const all = t.filter((x) => x.lift === x.lines).length;
  return { n, combos: t.length, allLift: all, meanShare: t.reduce((a, x) => a + x.lift / x.lines, 0) / Math.max(1, t.length) };
});
const strong = lines.flatMap((l) => l.circuits.flatMap((c: any) => (c.byN ?? []).filter((x: any) => x.strong).map((x: any) => ({ combo: l.combo, length: c.length, level: c.level, status: c.status, n: x.n, kind: x.kind, harmonic: x.harmonic, matches: x.matches, mvLength: x.mvLength, equals: x.equals }))));
const out = { rule, combos: lines.length, rows, tables, strong };
const dir = new URL('../public/data/strong-harmonics/', import.meta.url).pathname;
mkdirSync(dir, { recursive: true });
writeFileSync(`${dir}${rule}.json`, JSON.stringify(out));
console.log(`combinations: ${lines.length}`);
console.table(rows);
console.table(tables);
console.log(`strong harmonics: ${strong.length}`);
for (const s of strong.slice(0, 40)) console.log(`  ${s.combo} ${s.length}@${s.level} (${s.status}) n=${s.n}: M v ${s.mvLength} (${s.kind}); build's harmonic ${s.harmonic ?? '—'}${s.matches === null ? '' : s.matches ? ', matched' : ', NOT matched'}; circuits two up with exactly these counts: ${s.equals?.join(', ') || 'none'}`);
