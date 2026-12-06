/**
 * The family count of every combination of a rule, from the foundations
 * sweep's output (no new build): families (chains and nuggets), the level of
 * the last new one, the level built, and how much of the chords the known
 * circuits have closed by the level above the build (exact, from the
 * account), with the forecast limit beside it. Flags the combinations where
 * the evidence is weakest.
 *
 * Reads web/circuit-classes/data/foundations/hex-<rule>/<combo>.json and
 * web/public/data/foundations/hex-<rule>/index.json; writes
 * web/public/data/foundations/hex-<rule>/families.json and prints a markdown
 * summary.
 *
 * Usage: vite-node circuit-classes/no-monsters-table.ts -- 023468
 */
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const rule = process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? '023468';
const here = (p: string): string => fileURLToPath(new URL(p, import.meta.url));
const sweepDir = here(`./data/foundations/hex-${rule}/`);
const pageIndex = JSON.parse(readFileSync(here(`../public/data/foundations/hex-${rule}/index.json`), 'utf8')) as {
  combos: { combo: string; limit: number; notForecast: unknown[]; monsters: number; unexplained: number }[];
};
const limitOf = new Map(pageIndex.combos.map((c) => [c.combo, c]));

interface Row {
  combo: string;
  floor: number;
  families: number;
  chains: number;
  nuggets: number;
  /** Highest level a foundational circuit first closes at. */
  lastNew: number;
  /** Levels classified; one more is built and its closings checked against the known words and predicted harmonics. */
  classified: number;
  built: number;
  /** Exact: share of chords on tails (strands not closed) at the level classified and the one above. */
  tailsClassified: number;
  tailsBuilt: number;
  /** Exact: share of chords on circuits of the known families by the level built (1 - tails there; every closing there is known or predicted). */
  knownByBuilt: number;
  /** Ratio of the tails' share, built over classified. */
  tailRatio: number;
  /** Exact: share on tails certified as infinite lines at the level built. */
  lines: number;
  /** Forecast (not exact): share of chords on known families in the limit, from the Foundations page. */
  limit: number | null;
  chainsNotForecast: number;
  unseenAbove: number;
  missedPredictions: number;
  /** Per floor tried: last new level and foundational count, to show how much the count depends on the floor. */
  floors: { floor: number; lastNew: number; foundational: number }[];
  weak: string[];
}

const rows: Row[] = [];
for (const f of readdirSync(sweepDir).filter((x) => /^[0-9a-z]{9}\.json$/.test(x)).sort()) {
  const d = JSON.parse(readFileSync(sweepDir + f, 'utf8'));
  const found = d.closings.filter((c: { status: string }) => c.status === 'foundational');
  const nuggets = found.filter((c: { nugget: boolean }) => c.nugget).length;
  const tails: number[] = d.shares.tails;
  const L: number = d.levels;
  const page = limitOf.get(d.combo);
  const missed = d.predictions.filter((p: { verdict: string }) => p.verdict === 'missed').length;
  const row: Row = {
    combo: d.combo,
    floor: d.floor,
    families: found.length,
    chains: found.length - nuggets,
    nuggets,
    lastNew: d.lastNew,
    classified: L,
    built: d.above.level,
    tailsClassified: tails[L],
    tailsBuilt: tails[L + 1],
    knownByBuilt: Number((1 - tails[L + 1]).toPrecision(7)),
    tailRatio: Number((tails[L + 1] / tails[L]).toPrecision(4)),
    lines: d.shares.lines?.[L + 1] ?? 0,
    limit: page ? page.limit : null,
    chainsNotForecast: page ? page.notForecast.length : 0,
    unseenAbove: d.above.unseen.length,
    missedPredictions: missed,
    floors: d.floors,
    weak: [],
  };
  if (row.lastNew - row.floor >= 4) row.weak.push('a new family at floor + 4');
  if (row.lastNew >= L - 2) row.weak.push(`a new family at level ${row.lastNew}, two below the last classified`);
  if (row.tailsBuilt > 0.5) row.weak.push(`over half the chords still open at level ${row.built}`);
  if (row.tailRatio > 0.85) row.weak.push(`tails shrink slowly (x${row.tailRatio} a level)`);
  if (row.limit !== null && Math.abs(row.limit - 1) > 0.005) row.weak.push(`forecast limit ${(row.limit * 100).toFixed(1)}%`);
  if (row.chainsNotForecast) row.weak.push('a chain not forecast');
  if (missed) row.weak.push(`${missed} harmonic prediction(s) missed`);
  const next = d.floors.find((x: { floor: number }) => x.floor === row.floor + 1);
  if (next && next.foundational !== row.families) row.weak.push(`count changes with the floor (${row.families} at ${row.floor}, ${next.foundational} at ${row.floor + 1})`);
  rows.push(row);
}

writeFileSync(here(`../public/data/foundations/hex-${rule}/families.json`), JSON.stringify({ rule, note: 'families per combination; exact = from the account at the levels built; limit = forecast', rows }, null, 1) + '\n');

// summary
const hist = (xs: number[]): string => {
  const m = new Map<number, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m].sort((a, b) => a[0] - b[0]).map(([k, v]) => `| ${k} | ${v} |`).join('\n');
};
const out: string[] = [];
out.push(`Rule ${rule}: ${rows.length} combinations, classified to level ${rows[0].classified}, built to ${rows[0].built}.`, '');
out.push('| families | combinations |', '|---|---|', hist(rows.map((r) => r.families)), '');
out.push('| last new level | combinations |', '|---|---|', hist(rows.map((r) => r.lastNew)), '');
out.push('| floor | combinations |', '|---|---|', hist(rows.map((r) => r.floor)), '');
const q = (xs: number[], p: number): number => [...xs].sort((a, b) => a - b)[Math.floor(p * (xs.length - 1))];
const kb = rows.map((r) => r.knownByBuilt);
out.push(`Known families' exact share by level ${rows[0].built}: min ${q(kb, 0).toFixed(3)}, median ${q(kb, 0.5).toFixed(3)}, max ${q(kb, 1).toFixed(3)}.`, '');
out.push(`Families in all: ${rows.reduce((s, r) => s + r.families, 0)} (${rows.reduce((s, r) => s + r.chains, 0)} chains, ${rows.reduce((s, r) => s + r.nuggets, 0)} nuggets).`, '');
const weak = rows.filter((r) => r.weak.length).sort((a, b) => b.weak.length - a.weak.length || a.combo.localeCompare(b.combo));
out.push(`Combinations with at least one flag: ${weak.length}.`, '');
out.push('| combination | floor | families | last new | open at top | ratio | limit | flags |', '|---|---|---|---|---|---|---|---|');
for (const r of weak) out.push(`| ${r.combo} | ${r.floor} | ${r.families} | ${r.lastNew} | ${r.tailsBuilt.toFixed(3)} | ${r.tailRatio} | ${r.limit === null ? '' : (r.limit * 100).toFixed(1) + '%'} | ${r.weak.join('; ')} |`);
console.log(out.join('\n'));
