/**
 * The tables of docs/SPECTRA.md, as markdown on stdout.
 *
 *   node_modules/.bin/vite-node circuit-classes/spectra-report.ts
 */
import { HEX_TYPES } from '../src/core/transducer';
import { spectrumKind } from '../src/lib/spectra/circuitSpectrum';
import { formatFactors, formatPoly } from '../src/lib/spectra/poly';
import { Q15, tilingSpectrum } from '../src/lib/spectra/substitution';
import { combosOf, diffraction, measure, SPECTRUM_RULES, sweep } from '../src/pages/spectra/compute';

const t = tilingSpectrum();
console.log(`Characteristic polynomial: ${formatPoly(t.charPoly)} = ${formatFactors(t.factors)}\n`);
console.log('| Type | Frequency | ≈ |\n| --- | --- | --- |');
for (const T of HEX_TYPES) console.log(`| ${T} | ${Q15.toString(t.frequency[T])} | ${Q15.toNumber(t.frequency[T]).toFixed(5)} |`);

console.log('\n| Kind | Line factors | Circuit factors | g | D | Combinations | For example |\n| --- | --- | --- | --- | --- | --- | --- |');
interface Group { readonly row: string; readonly d: number; readonly ex: string; readonly n: Record<string, number> }
const groups = new Map<string, Group>();
for (const rule of SPECTRUM_RULES) for (const { combo, spectrum: s } of sweep(rule)) {
  if (!s) { console.log(`no repeat: ${rule} ${combo}`); continue; }
  const kind = spectrumKind(s);
  const lines = kind === 'bounded' ? '' : formatFactors(s.lineFactors.filter((f) => f.poly.length > 2));
  const circ = kind === 'fractal' ? formatFactors(s.circuitFactors.filter((f) => f.poly.length > 2)) : '';
  const key = `${kind}|${lines}|${circ}`;
  const g = groups.get(key) ?? { row: `| ${kind} | ${lines || '·'} | ${circ || '·'} | ${s.circuitPerLevel.toFixed(4)} | ${s.dimension ? s.dimension.toFixed(4) : '0'} |`, d: s.dimension, ex: `${rule} · ${combo}`, n: {} };
  g.n[rule] = (g.n[rule] ?? 0) + 1;
  groups.set(key, g);
}
for (const g of [...groups.values()].sort((x, y) => y.d - x.d)) console.log(`${g.row} ${SPECTRUM_RULES.map((r) => `${r}: ${g.n[r] ?? 0}`).join(', ')} | ${g.ex} |`);
console.log(`\n(${SPECTRUM_RULES.map((r) => `${r}: ${combosOf(r).length}`).join(', ')} combinations)`);

console.log('\n| Combination | Level | Largest circuit | R | Measured D |\n| --- | --- | --- | --- | --- |');
for (const [rule, combo] of [['128', '000000000'], ['128', '011100000'], ['258', '000000110']]) {
  for (const m of measure([...rule].map(Number), combo, [3, 4, 5, 6])) console.log(`| ${rule} · ${combo} | ${m.level} | ${m.length} | ${m.gyration.toFixed(2)} | ${m.dimension === null ? '' : m.dimension.toFixed(3)} |`);
}

const d = diffraction(5, 1.2, 201, 8);
console.log(`\nDiffraction, level 5, ${d.points} Spectres, median I/N ${d.median.toFixed(3)}\n\n| kx | ky | I/N², level 3 | level 5 |\n| --- | --- | --- | --- |`);
for (const p of d.peaks) console.log(`| ${p.kx.toFixed(4)} | ${p.ky.toFixed(4)} | ${p.before.toFixed(4)} | ${p.at.toFixed(4)} |`);
