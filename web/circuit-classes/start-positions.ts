/**
 * Starting positions: what comes out when levels are put under a circuit
 * from every place a strand can start, and what is left of the strands found
 * when those levels are forgotten again (`src/pages/breakdowns/starts.ts`).
 *
 *   up      for each circuit: the stacks of ancestors it occurs in
 *           (`lowStacks`: up to one level above the lowest it fits in),
 *           and in some of them, spread evenly over the list, the strands
 *           from every (tile, slots under it, edge) one and two levels down
 *           (`startsOver`). The closed strands most choices lead to are then
 *           read at every level (`forget`) beside the circuit, measured for
 *           how far their supertiles lie from the circuit's tiles (`reach`),
 *           and, when they lie within `NEAR` steps, turned round: the strands
 *           through the supertiles they run through, with how near those lie. One JSON line per circuit; circuits already in the
 *           file are skipped, and no new one is started after `minutes`.
 *           `which` is a list of combinations (all their circuits) or
 *           `sample:N` (N circuits up to `SAMPLE_MAX` tiles, taken in turn
 *           from each symmetry and size, the combinations in turn).
 *   down    every circuit of the index, in the placement the lift sweep
 *           found, with one and two levels forgotten: whether what is left
 *           is the tiles of a strand.
 *   report  the tables.
 *
 * Usage: vite-node start-positions.ts up <rule> <index.jsonl> <placements.jsonl> <which> <minutes> <out.jsonl>
 *        vite-node start-positions.ts down <rule> <index.jsonl> <placements.jsonl> <out.jsonl>
 *        vite-node start-positions.ts report <up.jsonl> [index.jsonl] [down.jsonl|-] [combo | combo/tiles | all ...]
 *   e.g. up 023468 data/breakdowns/hex-023468-recut.jsonl data/breakdowns/hex-023468-lifts.jsonl 140000001,120000001 120 data/breakdowns/hex-023468-starts.jsonl
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { addressFromId, type HexType, type StrandState } from '../src/core';
import { strandFrom, walkerOf, type Walker } from '../src/pages/breakdowns/lift';
import { apart, broken, forget, lowStacks, placedIn, reach, rooted, sameRound, startsOver, supertilesOf, visitsOf, type Hierarchy, type Reach, type StartStrand, type Visit } from '../src/pages/breakdowns/starts';
import { ringForm } from '../src/pages/breakdowns/template';

/** Strands are followed this far. */
export const CAP = 200000;
/** Tiles walked under one circuit in one stack at one depth before no new strand is started. */
const BUDGET = 1500000;
/** Closed strands read and measured per run: the ones most choices lead to. */
const ANALYSED = 8;
/** Stacks tried per circuit, by its length. */
const stacksTried = (tiles: number, main: boolean): number => (main ? (tiles <= 600 ? 12 : tiles <= 4000 ? 4 : 1) : 2);
/** Above this length a circuit is tried in the one stack it was found in: walking it on every tiling takes too long. */
const ENUMERATED = 4000;
/** A sampled circuit is no longer than this. */
const SAMPLE_MAX = 3500;
/** Steps between tiles are counted this far. */
const REACH = 4;
/** A strand is turned round when its supertiles and the circuit's tiles are no further apart than this. */
const NEAR = 3;
/** The strands through a lifted strand's supertiles are walked to this many tiles in all, each no further than `DOWN_CAP` times the supertiles there are: a strand that stays near them is shorter. */
const DOWN_BUDGET = 400000;
const DOWN_CAP = 20;

interface IndexCircuit { level: number; tiles: number; ring: string; repeat: number; same: number; near?: unknown }
interface IndexLine { combo: string; levels: number[]; circuits: IndexCircuit[] }
interface Place { root: HexType; id: string; entry: number }
interface PlaceLine { combo: string; circuits: { level: number; tiles: number; place?: Place }[] }

/** A closed strand found under a circuit. */
interface Found {
  /** Tiles, and a hash of its ring form. */
  n: number;
  h: string;
  /** Choices drawn that lead to it, and per slot path. */
  drawn: number;
  slots: number[];
  /** Tiles of the circuit it has a tile under; its own tiles under the circuit. */
  on: number;
  inside: number;
  /** Per level j from 0: visits left of it read at level k + j, and how many times they go round the circuit read at level j (0: they do not). */
  read: [number, number][];
  /** Visits read at level k that break the combination's pairing. */
  broken: number;
  /** `reach` from the circuit's tiles to its supertiles at level k. */
  reach: Reach;
  /** With `reach` within `NEAR`: the closed strands through its supertiles, each as tiles, hash, steps apart from the supertiles, and whether it is the circuit. */
  down?: { strands: [number, string, number, boolean][]; complete: boolean };
}
interface Run {
  k: number;
  choices: number;
  drawn: number;
  complete: boolean;
  slots: number[];
  /** The closed strands most choices lead to. */
  found: Found[];
  /** Every strand by how it ended, tiles and hash: [end, tiles, hash, strands, choices drawn]. */
  all: [string, number, string, number, number][];
  ms: number;
}
interface InStack {
  /** Which of the stacks, in the order `lowStacks` gives them, and its height. */
  at: number;
  height: number;
  stack: string;
  /** The circuit read at each level from 0: visits, and how many break the pairing. */
  read: [number, number][];
  runs: Run[];
}
interface Line {
  combo: string;
  level: number;
  tiles: number;
  h: string;
  /** Distinct tiles. */
  distinct: number;
  /** Stacks by height; null when the circuit was not walked on every tiling. */
  stacks: Record<number, number> | null;
  /** Stacks cut off at the height limit. */
  cut: number;
  inStacks: InStack[];
  ms: number;
  skipped?: string;
}

const hashOf = (ring: string): string => createHash('md5').update(ring).digest('hex').slice(0, 10);
const readLines = <T>(file: string): T[] => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as T) : []);
const stackText = (s: Hierarchy): string => s.map((l) => `${l.parent}.${l.slot}`).join(' ');

function runAt(walker: Walker, base: readonly StrandState[], k: number, baseRead: readonly (readonly Visit[])[]): Run {
  const t = Date.now();
  const r = startsOver(walker, base, { levels: k, cap: CAP, budget: BUDGET });
  const tiles = supertilesOf(base, 0);
  const groups = new Map<string, [string, number, string, number, number]>();
  const hashes = new Map<StartStrand, string>();
  for (const s of r.strands) {
    const h = s.end === 'circuit' ? hashOf(ringForm(s.word)) : '';
    hashes.set(s, h);
    const key = `${s.end} ${s.length} ${h}`;
    const g = groups.get(key) ?? [s.end, s.end === 'circuit' ? s.length : 0, h, 0, 0];
    g[3]++; g[4] += s.drawn;
    groups.set(key, g);
  }
  const closed = r.strands.filter((s) => s.end === 'circuit').sort((a, b) => b.drawn - a.drawn).slice(0, ANALYSED);
  const found = closed.map((s): Found => {
    const d = strandFrom(walker, s.start, CAP)!.states;
    const read = baseRead.map((c, j): [number, number] => { const v = forget(walker, d, k + j).visits; return [v.length, sameRound(v, c)]; });
    const supers = supertilesOf(d, k);
    const far = reach(tiles, supers, REACH);
    const out: Found = { n: s.length, h: hashes.get(s)!, drawn: s.drawn, slots: [...s.bySlots], on: s.tiles, inside: s.inside, read, broken: broken(walker, forget(walker, d, k).visits), reach: far };
    if (apart(far) <= NEAR) {
      // turned round: the strands through the supertiles, as tiles of the tiling k levels up
      const asTiles = [...supers.values()].map((address) => ({ address, entry: 0 }));
      const through = startsOver(walker, asTiles, { levels: 0, cap: Math.min(CAP, DOWN_CAP * supers.size), budget: DOWN_BUDGET });
      out.down = {
        complete: through.complete,
        strands: through.strands.filter((x) => x.end === 'circuit').map((x): [number, string, number, boolean] => {
          const c = strandFrom(walker, x.start, CAP)!.states;
          return [x.length, hashOf(ringForm(x.word)), apart(reach(supertilesOf(c, 0), supers, REACH)), sameRound(visitsOf(walker, c), baseRead[0]) > 0];
        }).filter((x) => x[2] <= NEAR),
      };
    }
    return out;
  });
  return { k, choices: r.choices, drawn: r.drawn, complete: r.complete, slots: [...r.bySlots], found, all: [...groups.values()].sort((a, b) => b[4] - a[4]), ms: Date.now() - t };
}

function upOne(walker: Walker, c: IndexCircuit, place: Place | undefined, main: boolean): Line {
  const t = Date.now();
  const line: Line = { combo: walker.combo, level: c.level, tiles: c.tiles, h: hashOf(c.ring), distinct: 0, stacks: null, cut: 0, inStacks: [], ms: 0 };
  const found = place && strandFrom(walker, { address: addressFromId(place.root, place.id), entry: place.entry }, c.tiles + 1);
  if (!found || found.end !== 'circuit' || ringForm(found.word) !== c.ring) return { ...line, skipped: 'not placed' };
  line.distinct = supertilesOf(found.states, 0).size;
  let stacks: Hierarchy[] = [found.states[0].address.path];
  if (c.tiles <= ENUMERATED) {
    const all = lowStacks(walker, found.states, c.level - 2);
    stacks = [...all.stacks];
    line.cut = all.cut;
    line.stacks = {};
    for (const s of stacks) line.stacks[s.length] = (line.stacks[s.length] ?? 0) + 1;
  }
  const tried = Math.min(stacks.length, stacksTried(c.tiles, main));
  for (let i = 0; i < tried; i++) {
    const at = Math.floor((i * stacks.length) / tried);
    const placed = placedIn(walker, found.states[0], stacks[at], c.tiles + 1);
    if (placed.end !== 'circuit' || placed.word !== found.word) throw new Error(`${walker.combo} ${c.tiles}: stack ${at} does not hold the circuit`);
    const base = rooted(placed.states, 2);
    const baseRead = Array.from({ length: stacks[at].length + 1 }, (_, j) => (j ? forget(walker, base, j).visits : visitsOf(walker, base)));
    line.inStacks.push({
      at, height: stacks[at].length, stack: stackText(stacks[at]),
      read: baseRead.map((v) => [v.length, broken(walker, v)]),
      runs: [1, 2].map((k) => runAt(walker, base, k, baseRead)),
    });
  }
  line.ms = Date.now() - t;
  return line;
}

const sizeOf = (n: number): string => (n <= 30 ? 'up to 30' : n <= 100 ? '31-100' : n <= 500 ? '101-500' : n <= 3500 ? '501-3500' : 'over 3500');
const SIZES = ['up to 30', '31-100', '101-500', '501-3500', 'over 3500'];
const symmetryOf = (c: IndexCircuit): string => `${c.repeat > 1 ? `A*${c.repeat}` : c.near ? 'but for one slice' : 'no repeat'}${c.same ? ', mirror axis' : ''}`;

/** `count` circuits up to `SAMPLE_MAX` tiles: from each (symmetry, size) in turn, and within one, from each combination in turn. */
function sampleOf(index: readonly IndexLine[], count: number): { combo: string; c: IndexCircuit }[] {
  const cells = new Map<string, Map<string, IndexCircuit[]>>();
  for (const l of index) for (const c of l.circuits) {
    if (c.tiles > SAMPLE_MAX) continue;
    const key = `${symmetryOf(c)} | ${sizeOf(c.tiles)}`;
    const cell = cells.get(key) ?? new Map<string, IndexCircuit[]>();
    cell.set(l.combo, [...(cell.get(l.combo) ?? []), c]);
    cells.set(key, cell);
  }
  // within a cell: the first circuit of each combination, then the second of each, and so on
  const queues = [...cells.values()].map((cell) => {
    const q: { combo: string; c: IndexCircuit }[] = [];
    for (let i = 0; ; i++) {
      const row = [...cell].filter(([, cs]) => cs[i]).map(([combo, cs]) => ({ combo, c: cs[i] }));
      if (!row.length) return q;
      q.push(...row);
    }
  });
  const out: { combo: string; c: IndexCircuit }[] = [];
  for (let i = 0; out.length < count && queues.some((q) => q[i]); i++) for (const q of queues) if (q[i] && out.length < count) out.push(q[i]);
  return out;
}

function up(rule: string, indexFile: string, placeFile: string, which: string, minutes: number, file: string): void {
  const subset = [...rule].map(Number);
  const index = readLines<IndexLine>(indexFile);
  const places = new Map(readLines<PlaceLine>(placeFile).map((l) => [l.combo, l.circuits]));
  const main = !which.startsWith('sample:');
  const todo = main
    ? which.split(',').flatMap((combo) => index.find((l) => l.combo === combo)!.circuits.map((c) => ({ combo, c })))
    : sampleOf(index, Number(which.slice(7)));
  const keyOf = (combo: string, c: { level: number; tiles: number }): string => `${combo} ${c.level} ${c.tiles}`;
  const done = new Set(readLines<Line>(file).map((l) => keyOf(l.combo, l)));
  mkdirSync(dirname(file), { recursive: true });
  const until = Date.now() + minutes * 60000;
  let left = 0;
  for (const { combo, c } of todo) {
    if (done.has(keyOf(combo, c))) continue;
    if (Date.now() > until) { left++; continue; }
    const place = places.get(combo)?.find((x) => x.level === c.level && x.tiles === c.tiles)?.place;
    const line = upOne(walkerOf(subset, combo), c, place, main);
    appendFileSync(file, JSON.stringify(line) + '\n');
    done.add(keyOf(combo, c));
    console.log(`${combo} ${c.tiles} (level ${c.level}): ${line.skipped ?? `${line.inStacks.length} of ${line.stacks ? Object.values(line.stacks).reduce((a, b) => a + b, 0) : 1} stacks`} ${(line.ms / 1000).toFixed(1)} s`);
  }
  console.log(left ? `${left} circuits left` : 'all done');
}

interface DownLine { combo: string; level: number; tiles: number; h: string; forgot: { k: number; raw: number; visits: number; broken: number; strand?: [number, string] }[] }

function down(rule: string, indexFile: string, placeFile: string, file: string): void {
  const subset = [...rule].map(Number);
  const places = new Map(readLines<PlaceLine>(placeFile).map((l) => [l.combo, l.circuits]));
  const done = new Set(readLines<DownLine>(file).map((l) => `${l.combo} ${l.level} ${l.tiles}`));
  mkdirSync(dirname(file), { recursive: true });
  for (const l of readLines<IndexLine>(indexFile)) {
    const walker = walkerOf(subset, l.combo);
    for (const c of l.circuits) {
      if (done.has(`${l.combo} ${c.level} ${c.tiles}`)) continue;
      const place = places.get(l.combo)?.find((x) => x.level === c.level && x.tiles === c.tiles)?.place;
      const found = place && strandFrom(walker, { address: addressFromId(place.root, place.id), entry: place.entry }, c.tiles + 1);
      if (!found || found.end !== 'circuit' || ringForm(found.word) !== c.ring) continue;
      const forgot = [1, 2].filter((k) => k < found.states[0].address.path.length).map((k) => {
        const f = forget(walker, found.states, k);
        const bad = broken(walker, f.visits);
        const row: DownLine['forgot'][number] = { k, raw: f.raw, visits: f.visits.length, broken: bad };
        if (!bad && f.visits.length > 2) {
          // the pairing holds at every visit: the visits are the tiles of the strand through the first
          const s = strandFrom(walker, { address: f.visits[0].address, entry: f.visits[0].entry }, f.visits.length + 1)!;
          row.strand = [s.states.length, hashOf(ringForm(s.word))];
        }
        return row;
      });
      appendFileSync(file, JSON.stringify({ combo: l.combo, level: c.level, tiles: c.tiles, h: hashOf(c.ring), forgot } satisfies DownLine) + '\n');
    }
    console.log(l.combo);
  }
}

const pc = (a: number, b: number): string => (b ? `${((100 * a) / b).toFixed(0)}%` : '-');
const tally = <K>(m: Map<K, number>, k: K, by = 1): void => { m.set(k, (m.get(k) ?? 0) + by); };
const rows = (m: Map<string, number>, n = 30): string => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `  ${String(v).padStart(6)}  ${k}`).join('\n');
const median = (v: number[]): number => (v.length ? [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] : NaN);

/** The highest level j at which a found strand does not go round the circuit's reading, among the levels where that reading has three visits or more; -1 when it goes round at all of them, null when there is no such level from `from` up. */
function lastMiss(f: Found, base: readonly [number, number][], from: number): number | null {
  const levels = base.map(([n], j) => (n >= 3 && j >= from ? j : -1)).filter((j) => j >= 0);
  if (!levels.length) return null;
  return Math.max(-1, ...levels.filter((j) => !f.read[j][1]));
}

interface Case { l: Line; s: InStack; r: Run }
/** Ways of saying a longer closed strand `f` is the circuit's harmonic, each a test on what a run recorded. */
const TESTS: Record<string, (f: Found, c: Case) => boolean> = {
  'most choices lead to it': (f, { r }) => f.drawn === r.all[0][4] && r.all[0][0] === 'circuit',
  'under every tile': (f, { l }) => f.on === l.distinct,
  'under half the tiles, half of it under them': (f, { l }) => 2 * f.on >= l.distinct && 2 * f.inside >= f.n,
  'within 1 step': (f) => apart(f.reach) <= 1,
  'within 2 steps': (f) => apart(f.reach) <= 2,
  'within 3 steps': (f) => apart(f.reach) <= 3,
  'every tile within 1 step of it': (f) => f.reach.there.slice(2).every((n) => !n),
  'same tiles, address for address': (f) => f.read[0][1] > 0,
  'same reading from level 1 up': (f, { s }) => lastMiss(f, s.read, 1) === -1,
  'same reading from level 2 up': (f, { s }) => lastMiss(f, s.read, 2) === -1,
};

function report(file: string, indexFile: string | undefined, downFile: string | undefined, detail: readonly string[]): void {
  const lines = readLines<Line>(file).filter((l) => !l.skipped);
  const names = new Map<string, string>();
  if (indexFile) for (const l of readLines<IndexLine>(indexFile)) for (const c of l.circuits) names.set(`${l.combo} ${hashOf(c.ring)}`, `${c.tiles}`);
  const name = (combo: string, n: number, h: string): string => (names.has(`${combo} ${h}`) ? `${n}` : `${n}*`);
  const by = detail.find((d) => d.startsWith('by='))?.slice(3) ?? 'under half the tiles, half of it under them';
  console.log(`${lines.length} circuits in ${new Set(lines.map((l) => l.combo)).size} combinations; by size: ${SIZES.map((s) => `${s}: ${lines.filter((l) => sizeOf(l.tiles) === s).length}`).join(', ')}`);
  const enumerated = lines.filter((l) => l.stacks);
  const counts = enumerated.map((l) => Object.values(l.stacks!).reduce((a, b) => a + b, 0));
  const lowest = enumerated.map((l) => l.stacks![Math.min(...Object.keys(l.stacks!).map(Number))]);
  console.log(`${enumerated.length} circuits walked on every tiling. Stacks at the lowest height: least ${Math.min(...lowest)}, median ${median(lowest)}, most ${Math.max(...lowest)}; with one more level: least ${Math.min(...counts)}, median ${median(counts)}, most ${Math.max(...counts)}; cut off above that: median ${median(enumerated.map((l) => l.cut))}`);
  console.log(`starting positions per circuit (stacks to one level above the lowest x tiles): median ${median(enumerated.map((l, i) => counts[i] * l.tiles))}, most ${Math.max(...enumerated.map((l, i) => counts[i] * l.tiles))}; stacks tried in all: ${lines.reduce((a, l) => a + l.inStacks.length, 0)}`);

  for (const k of [1, 2]) {
    console.log(`\n== k = ${k} ==`);
    const runs: Case[] = lines.flatMap((l) => l.inStacks.map((s) => ({ l, s, r: s.runs.find((x) => x.k === k)! })));
    console.log(`runs (a circuit in a stack): ${runs.length}; every choice tried in ${runs.filter((x) => x.r.complete).length}; choices per run, median ${median(runs.map((x) => x.r.choices))}, most ${Math.max(...runs.map((x) => x.r.choices))}`);
    const kinds = new Map<string, number>();
    for (const { l, r } of runs) {
      for (const [end, n, , , drawn] of r.all) {
        const kind = end !== 'circuit' ? (end === 'cap' ? `a strand longer than ${CAP}` : 'a strand that leaves the root') : n < l.tiles ? 'a shorter circuit' : n === l.tiles ? 'a circuit of the same length' : n <= 7 ** k * 2 * l.tiles ? `a circuit up to ${7 ** k * 2} times as long` : 'a circuit longer than that';
        tally(kinds, kind, drawn / r.drawn);
      }
    }
    console.log(`A. share of choices by what they lead to (mean over runs):\n${[...kinds].sort((a, b) => b[1] - a[1]).map(([kind, v]) => `  ${pc(v, runs.length).padStart(5)}  ${kind}`).join('\n')}`);
    const distinct = runs.map((x) => new Set(x.r.all.filter((a) => a[0] === 'circuit').map((a) => a[2])).size);
    console.log(`  distinct closed circuits per run: least ${Math.min(...distinct)}, median ${median(distinct)}, most ${Math.max(...distinct)}`);
    const tops = new Map<string, number>();
    for (const { l, r } of runs) { const [end, n] = r.all[0]; tally(tops, end !== 'circuit' ? (end === 'cap' ? `a strand longer than ${CAP}` : 'a strand that leaves the root') : n > l.tiles ? 'a longer circuit' : n === l.tiles ? 'a circuit of the same length' : 'a shorter circuit'); }
    console.log(`  the commonest outcome is:\n${rows(tops)}\n  its share: median ${pc(median(runs.map((x) => x.r.all[0][4] / x.r.drawn)), 1)}`);

    let foundAll = 0, exact0 = 0, strandLike = 0;
    for (const { r } of runs) for (const f of r.found) { foundAll++; if (f.read[0][1]) exact0++; if (!f.broken && f.read[0][0] > 2) strandLike++; }
    console.log(`B. closed strands read with ${k} level${k > 1 ? 's' : ''} forgotten: ${foundAll}; the visits left are the circuit's tiles, address for address: ${exact0}; the visits obey the pairing throughout (are the tiles of some strand): ${strandLike}`);
    console.log(`  tests on the longer closed strands of a run: runs where exactly one passes / none / several`);
    for (const [label, test] of Object.entries(TESTS)) {
      const n = runs.map((c) => c.r.found.filter((f) => f.n > c.l.tiles && test(f, c)).length);
      console.log(`  ${String(n.filter((x) => x === 1).length).padStart(5)} ${String(n.filter((x) => x === 0).length).padStart(5)} ${String(n.filter((x) => x > 1).length).padStart(5)}  ${label}`);
    }
    const test = TESTS[by];
    const chosenOf = (c: Case): Found[] => c.r.found.filter((f) => f.n > c.l.tiles && test(f, c));
    const one = runs.filter((c) => chosenOf(c).length === 1).map((c) => ({ c, f: chosenOf(c)[0] }));
    console.log(`  taking "${by}": ${one.length} runs with exactly one. Of those strands:`);
    for (const [label, t] of Object.entries(TESTS)) console.log(`  ${String(one.filter(({ c, f }) => t(f, c)).length).padStart(5)}  ${label}`);
    for (const from of [0, 1, 2]) {
      const m = one.map(({ c, f }) => lastMiss(f, c.s.read, from));
      console.log(`  read at levels ${k} + j against the circuit at j, for every j from ${from} up where the circuit's reading has three visits or more: the same in ${m.filter((x) => x === -1).length}, not in ${m.filter((x) => x !== null && x >= 0).length}, no such level in ${m.filter((x) => x === null).length}`);
    }
    const exact = one.filter(({ f }) => f.read[0][1] > 0);
    if (exact.length) console.log(`  the same tiles, address for address: ${[...new Set(exact.map(({ c, f }) => `${c.l.combo} ${c.l.tiles} -> ${name(c.l.combo, f.n, f.h)}${f.read[0][1] > 1 ? ` (${f.read[0][1]} times round)` : ''}`))].join(', ')}`);
    const spread = new Map<string, number[]>();
    for (const { c, f } of one) spread.set(`${c.l.combo} ${c.l.tiles}`, [...(spread.get(`${c.l.combo} ${c.l.tiles}`) ?? []), f.drawn / c.r.drawn]);
    const gaps = [...spread.values()].filter((v) => v.length > 1).map((v) => Math.max(...v) - Math.min(...v));
    if (gaps.length) console.log(`  its share of choices, between the stacks of one circuit: differs by at most ${(100 * Math.max(...gaps)).toFixed(1)} points (median ${(100 * median(gaps)).toFixed(1)}), over ${gaps.length} circuits`);
    const apartBy = new Map<string, number>(), growth: number[] = [], share: number[] = [], slotLow: number[] = [], slotHigh: number[] = [], on: number[] = [];
    for (const { c, f } of one) {
      tally(apartBy, `${apart(f.reach) > REACH ? `more than ${REACH}` : apart(f.reach)} steps`);
      growth.push(f.n / c.l.tiles); share.push(f.drawn / c.r.drawn); on.push(f.on / c.l.distinct);
      const per = c.r.slots.map((n, i) => (n ? f.slots[i] / n : -1)).filter((x) => x >= 0);
      slotLow.push(Math.min(...per)); slotHigh.push(Math.max(...per));
    }
    console.log(`  most steps between its level-${k} supertiles and the circuit's tiles:\n${rows(apartBy)}`);
    console.log(`  times as long as the circuit: quartiles ${[0.25, 0.5, 0.75].map((q) => [...growth].sort((a, b) => a - b)[Math.floor(q * growth.length)]?.toFixed(1)).join(' ')}; share of choices that lead to it: least ${pc(Math.min(...share), 1)}, median ${pc(median(share), 1)}, most ${pc(Math.max(...share), 1)}; share of the circuit's tiles it runs under: least ${pc(Math.min(...on), 1)}, median ${pc(median(on), 1)}`);
    console.log(`  by slot path: the share from the slot path that leads to it least, median ${pc(median(slotLow), 1)}, least ${pc(Math.min(...slotLow), 1)}; from the one that leads to it most, median ${pc(median(slotHigh), 1)}, most ${pc(Math.max(...slotHigh), 1)}`);

    // per circuit: do its stacks agree
    const byCircuit = new Map<string, Set<string>>();
    for (const c of runs) {
      const key = `${c.l.combo} ${c.l.tiles}`;
      byCircuit.set(key, (byCircuit.get(key) ?? new Set()).add(chosenOf(c).map((f) => name(c.l.combo, f.n, f.h)).sort().join(' + ') || 'none'));
    }
    const kindsOf = (v: Set<string>): string => (v.size > 1 ? 'stacks differ' : [...v][0] === 'none' ? 'none in any stack' : [...v][0].includes('+') ? 'several in every stack' : 'the same one in every stack');
    const circuitKinds = new Map<string, number>();
    for (const v of byCircuit.values()) tally(circuitKinds, kindsOf(v));
    console.log(`  per circuit, over the stacks tried (${[...byCircuit.keys()].length} circuits):\n${rows(circuitKinds)}`);
    const sizeKinds = new Map<string, number>();
    for (const [key, v] of byCircuit) tally(sizeKinds, `${sizeOf(Number(key.split(' ')[1]))}: ${kindsOf(v)}`);
    console.log(`  by size:\n${[...sizeKinds].sort((a, b) => SIZES.indexOf(a[0].split(':')[0]) - SIZES.indexOf(b[0].split(':')[0]) || b[1] - a[1]).map(([key, v]) => `  ${String(v).padStart(6)}  ${key}`).join('\n')}`);
    const differ = [...byCircuit].filter(([, v]) => v.size > 1);
    console.log(`  circuits whose stacks differ: ${differ.slice(0, detail.includes('all') ? 1000 : 30).map(([c, v]) => `${c} (${[...v].join(' / ')})`).join('; ') || 'none'}`);
    const several = [...byCircuit].filter(([, v]) => [...v].some((x) => x.includes('+')));
    console.log(`  circuits with several in some stack: ${several.slice(0, detail.includes('all') ? 1000 : 30).map(([c, v]) => `${c} (${[...v].join(' / ')})`).join('; ') || 'none'}`);
    if (detail.includes('all')) console.log(`  circuits with none in any stack: ${[...byCircuit].filter(([, v]) => kindsOf(v) === 'none in any stack').map(([c]) => c).join('; ')}`);

    // C: turned round
    const backs = new Map<string, number>();
    for (const { c, f } of one) {
      if (!f.down) { tally(backs, `not turned round (more than ${NEAR} steps apart)`); continue; }
      const d = apart(f.reach);
      const others = f.down.strands.filter((x) => x[2] <= d);
      const self = others.some((x) => x[3]);
      const rest = others.length - (self ? 1 : 0);
      tally(backs, `${self ? 'the circuit' : 'not the circuit'}${rest ? ` and ${rest} other${rest > 1 ? 's' : ''}` : ' alone'}${f.down.complete ? '' : ' (budget ran out)'}`);
      void c;
    }
    console.log(`C. each of those strands turned round: the closed strands through its supertiles that lie as near to them as the circuit does:\n${rows(backs)}`);
  }

  for (const want of detail.filter((d) => d !== 'all' && !d.startsWith('by='))) {
    for (const l of lines.filter((x) => `${x.combo}` === want || `${x.combo}/${x.tiles}` === want)) {
      console.log(`\n${l.combo} ${l.tiles} (level ${l.level}, ${l.distinct} distinct tiles): stacks ${l.stacks ? JSON.stringify(l.stacks) : 'the one it was found in'}, ${l.cut} cut`);
      for (const s of l.inStacks) {
        console.log(`  stack ${s.at} height ${s.height} [${s.stack}]: read ${s.read.map(([n, b]) => `${n}${b ? '' : '.'}`).join(' ')}`);
        for (const r of s.runs) {
          console.log(`   k=${r.k}: ${r.choices} choices, ${r.drawn} drawn${r.complete ? '' : ' (sample)'}: ${r.all.slice(0, 9).map(([end, n, h, count, drawn]) => `${end === 'circuit' ? name(l.combo, n, h) : end}${count > 1 ? ` x${count}` : ''} ${pc(drawn, r.drawn)}`).join(', ')}`);
          for (const f of r.found.slice(0, 4)) console.log(`      ${name(l.combo, f.n, f.h)}: ${pc(f.drawn, r.drawn)}, under ${f.on}/${l.distinct} tiles, ${f.inside} of its tiles under the circuit; apart ${apart(f.reach)} (circuit's tiles ${f.reach.there.join('/')}, its supertiles ${f.reach.back.join('/')}); read ${f.read.map(([n, laps]) => `${n}${laps ? '=' : ''}`).join(' ')}; breaks pairing at ${f.broken}${f.down ? `; turned round: ${f.down.strands.map((x) => `${name(l.combo, x[0], x[1])}@${x[2]}${x[3] ? ' (the circuit)' : ''}`).join(', ') || 'nothing near'}` : ''}`);
        }
      }
    }
  }

  if (downFile) {
    const dl = readLines<DownLine>(downFile);
    console.log(`\n== every circuit of the index, forgotten in the placement it was found in: ${dl.length} circuits ==`);
    for (const k of [1, 2]) {
      const f = dl.map((l) => ({ l, f: l.forgot.find((x) => x.k === k) })).filter((x) => x.f);
      const left = f.filter((x) => x.f!.visits > 2);
      const ok = left.filter((x) => !x.f!.broken);
      console.log(`k = ${k}: ${f.length} read; ${f.length - left.length} leave two visits or fewer; of the other ${left.length}, the visits are the tiles of a strand in ${ok.length}${ok.length ? `: ${ok.slice(0, 40).map((x) => `${x.l.combo} ${x.l.tiles} -> ${name(x.l.combo, x.f!.strand![0], x.f!.strand![1])}`).join(', ')}` : ''}`);
      console.log(`  share of visits that break the pairing, median ${pc(median(left.map((x) => x.f!.broken / x.f!.visits)), 1)}; visits cancelled, median ${pc(median(left.map((x) => 1 - x.f!.visits / x.f!.raw)), 1)}`);
    }
  }
}

const [cmd, ...args] = process.argv.slice(2);
if (cmd === 'up' && args.length === 6) up(args[0], args[1], args[2], args[3], Number(args[4]), args[5]);
else if (cmd === 'down' && args.length === 4) down(args[0], args[1], args[2], args[3]);
else if (cmd === 'report' && args.length >= 1) report(args[0], args[1], args[2] === '-' ? undefined : args[2], args.slice(3));
else {
  console.error('usage: start-positions.ts up <rule> <index.jsonl> <placements.jsonl> <combos|sample:N> <minutes> <out.jsonl>\n       start-positions.ts down <rule> <index.jsonl> <placements.jsonl> <out.jsonl>\n       start-positions.ts report <up.jsonl> [index.jsonl] [down.jsonl|-] [combo | combo/tiles | all ...]');
  process.exit(1);
}
