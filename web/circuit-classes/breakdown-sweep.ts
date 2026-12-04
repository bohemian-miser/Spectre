/**
 * The Breakdowns page's data: for every combination of a rule on the
 * hexagons, the circuits found by sampling strands in its supertiles
 * (`findCircuits`), each with its symmetry and the templates of its breakdown
 * (`src/pages/breakdowns/template.ts`).
 *
 *   sweep  walks the combinations, the ones named first, and appends one JSON
 *          line each to the progress file: its circuits with their ring forms
 *          and breakdowns. Combinations already in the file are skipped, and no
 *          new one is started after `minutes`.
 *   recut  writes a progress file from another's ring forms: the same
 *          circuits, their symmetry and breakdowns worked out again. For a
 *          change to the cutter, which needs no new sampling. Every circuit
 *          of a progress file has its ring form, whatever its length.
 *   pack   turns the progress file into the JSON the page loads.
 *
 * A circuit is told from another by its ring form, so two circuits of one
 * length are both kept when sampling meets both; its level is the lowest one
 * it was found at.
 *
 * Usage: vite-node breakdown-sweep.ts sweep <rule> <levels> <deepLevel> <deepCombos> <minutes> <progress.jsonl>
 *        vite-node breakdown-sweep.ts recut <progress.jsonl> <recut.jsonl>
 *        vite-node breakdown-sweep.ts pack <rule> <progress.jsonl> <out.json>
 *   e.g. sweep 023468 3,4,5,6 7 140000001,120000001 300 data/breakdowns/hex-023468.jsonl
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { comboDigitChar, comboDigitsFromIndex, comboOptionCounts } from '../src/core';
import { DEPTH, packWord, type BreakdownData, type CircuitRow } from '../src/pages/breakdowns/data';
import { longestRepeatCut, ringForm, symmetryOf, templateOfProgram } from '../src/pages/breakdowns/template';
import { circuitAt, findCircuits } from '../src/pages/repeats/circuit';
import { DRAWINGS } from '../src/pages/repeats/repeats';

/** Circuits longer than this are not followed. */
const CAP = 25000;
/** Breakdowns are kept in the progress file to this depth; the page's data holds templates to `DEPTH`. */
const SWEEP_DEPTH = 3;
/** Words up to this many letters are packed into the page's data, and the shortest of every family whatever its length. */
const WORD_CAP = 4000;

/** `programs`: the breakdown at depths 0 to `SWEEP_DEPTH`, as the cutter wrote it. */
interface Found { level: number; tiles: number; ring: string; repeat: number; same: number; near?: [slices: number, differs: number]; programs: string[] }
interface Line { combo: string; levels: number[]; ms: number; circuits: Found[] }

function combosOf(subset: readonly number[]): string[] {
  const counts = comboOptionCounts('hex', subset);
  const total = counts.reduce((a, b) => a * b, 1);
  return Array.from({ length: total }, (_, i) => comboDigitsFromIndex(counts, i).map((d) => comboDigitChar(d)).join(''));
}

const readLines = (file: string): Line[] => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Line) : []);

/** A circuit's line in the progress file, from its ring form. */
function foundOf(level: number, tiles: number, ring: string): Found {
  const s = symmetryOf(ring);
  const at = longestRepeatCut(ring);
  return {
    level, tiles, ring, repeat: s.repeat, same: s.same.reduce((m, d) => m | (1 << DRAWINGS.indexOf(d)), 0),
    ...(s.near && { near: [s.near.slices, s.near.differs] as [number, number] }),
    programs: Array.from({ length: SWEEP_DEPTH + 1 }, (_, d) => at(d)),
  };
}

function sweepOne(subset: readonly number[], combo: string, levels: readonly number[]): Found[] {
  const byRing = new Map<string, Found>();
  for (const level of levels) {
    for (const hit of findCircuits({ subset, combo, level, cap: CAP })) {
      const ring = ringForm(circuitAt(subset, combo, hit).word);
      if (!byRing.has(ring)) byRing.set(ring, foundOf(level, hit.length, ring));
    }
  }
  return [...byRing.values()].sort((a, b) => a.tiles - b.tiles || a.level - b.level);
}

function sweep(rule: string, levels: number[], deepLevel: number, deep: string[], minutes: number, file: string): void {
  const subset = [...rule].map(Number);
  const all = combosOf(subset);
  for (const c of deep) if (!all.includes(c)) throw new Error(`${c} is not a combination of ${rule}`);
  const done = new Set(readLines(file).map((l) => l.combo));
  mkdirSync(dirname(file), { recursive: true });
  const until = Date.now() + minutes * 60000;
  const order = [...deep, ...all.filter((c) => !deep.includes(c))];
  for (const combo of order) {
    if (done.has(combo)) continue;
    if (Date.now() > until) break;
    const t = Date.now();
    const ls = deep.includes(combo) ? [...levels, deepLevel] : levels;
    const circuits = sweepOne(subset, combo, ls);
    const line: Line = { combo, levels: ls, ms: Date.now() - t, circuits };
    appendFileSync(file, JSON.stringify(line) + '\n');
    done.add(combo);
    console.log(`${done.size}/${all.length} ${combo} ${circuits.length} circuits ${((Date.now() - t) / 1000).toFixed(1)} s`);
  }
  console.log(done.size === all.length ? 'all combinations done' : `${all.length - done.size} combinations left`);
}

function recut(from: string, to: string): void {
  if (from === to) throw new Error('the recut file is written beside the one it is read from');
  const done = new Set(readLines(to).map((l) => l.combo));
  const lines = readLines(from);
  const t0 = Date.now();
  for (const l of lines) {
    if (done.has(l.combo)) continue;
    const t = Date.now();
    const circuits = l.circuits.map((c) => {
      if (c.ring.length !== c.tiles) throw new Error(`${l.combo}: the ring form of the ${c.tiles} has ${c.ring.length} letters`);
      return foundOf(c.level, c.tiles, c.ring);
    });
    appendFileSync(to, JSON.stringify({ ...l, circuits }) + '\n');
    done.add(l.combo);
    console.log(`${done.size}/${lines.length} ${l.combo} ${circuits.length} circuits ${((Date.now() - t) / 1000).toFixed(1)} s`);
  }
  console.log(`recut in ${((Date.now() - t0) / 60000).toFixed(1)} min`);
}

function pack(rule: string, file: string, out: string): void {
  const lines = readLines(file);
  const total = combosOf([...rule].map(Number)).length;
  const templates: string[] = [];
  const index = new Map<string, number>();
  const idOf = (t: string): number => {
    let i = index.get(t);
    if (i === undefined) { index.set(t, (i = templates.length)); templates.push(t); }
    return i;
  };
  const rows: (CircuitRow & { ring: string })[] = [];
  for (const l of lines.sort((a, b) => (a.combo < b.combo ? -1 : 1))) {
    for (const c of l.circuits) rows.push({ c: l.combo, l: c.level, n: c.tiles, k: c.repeat, s: c.same, ...(c.near && { d: c.near }), t: c.programs.slice(0, DEPTH + 1).map((p) => idOf(templateOfProgram(p))), ring: c.ring });
  }
  // the shortest circuit of every family keeps its word, for the family's picture
  const familyOf = (r: CircuitRow): string => `${r.k}/${r.s}/${r.d?.[0] ?? 0}/${r.t.join('/')}`;
  const shortest = new Map<string, number>();
  for (const r of rows) {
    const key = familyOf(r);
    if (!shortest.has(key) || r.n < shortest.get(key)!) shortest.set(key, r.n);
  }
  const circuits = rows.map(({ ring, ...r }): CircuitRow => (r.n <= WORD_CAP || shortest.get(familyOf(r)) === r.n ? { ...r, w: packWord(ring.slice(0, r.n / r.k)) } : r));
  // the levels every combination was sampled at, and the one above them that only some were
  const levels = [...new Set(lines.flatMap((l) => l.levels))].sort((a, b) => a - b).filter((v) => lines.every((l) => l.levels.includes(v)));
  const deep = lines.filter((l) => l.levels.length > levels.length);
  const deepLevel = deep.length ? Math.max(...deep.flatMap((l) => l.levels)) : null;
  const data: BreakdownData = { rule, levels, deepLevel, deep: deep.map((l) => l.combo), cap: CAP, combinations: total, swept: lines.length, templates, circuits };
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(data));
  console.log(`${circuits.length} circuits of ${lines.length}/${total} combinations, ${templates.length} templates, ${(JSON.stringify(data).length / 1024).toFixed(0)} kB`);
}

const [cmd, ...args] = process.argv.slice(2);
if (cmd === 'sweep' && args.length === 6) sweep(args[0], args[1].split(',').map(Number), Number(args[2]), args[3].split(','), Number(args[4]), args[5]);
else if (cmd === 'recut' && args.length === 2) recut(args[0], args[1]);
else if (cmd === 'pack' && args.length === 3) pack(args[0], args[1], args[2]);
else {
  console.error('usage: breakdown-sweep.ts sweep <rule> <levels> <deepLevel> <deepCombos> <minutes> <progress.jsonl>\n       breakdown-sweep.ts recut <progress.jsonl> <recut.jsonl>\n       breakdown-sweep.ts pack <rule> <progress.jsonl> <out.json>');
  process.exit(1);
}
