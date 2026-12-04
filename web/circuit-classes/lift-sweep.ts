/**
 * Chains by lifting, for the Breakdowns page: every circuit of the index
 * (`breakdown-sweep.ts`) lifted a level at a time (`src/pages/breakdowns/lift.ts`).
 *
 *   sweep    walks the combinations of the index's progress file, the ones
 *            named first, and appends one JSON line each to its own. A
 *            circuit is found again by the sampling that found it
 *            (`findCircuits`, the same strands every run), set inside larger
 *            supertiles (`surrounded`) and lifted up to `LIFTS` times: one
 *            level where a strand follows it there, else two.
 *            Combinations already in the file are skipped, and no new one is
 *            started after `minutes`. Given the progress file of an earlier
 *            run as `placements`, the circuits are placed where that run
 *            found them and only levels up to `RESAMPLED` are sampled.
 *   pack     turns the progress file into the JSON the page loads.
 *   report   prints the counts: chains, growth, what was over the circuits
 *            with no chain, templates along a chain.
 *   choices  for circuits up to `maxTiles` of the named combinations, how
 *            many (tile, slot, edge) choices lead to the lift one level up,
 *            by slot and by the type of the tile.
 *
 * Usage: vite-node lift-sweep.ts sweep <rule> <breakdowns.jsonl> <firstCombos|-> <minutes> <progress.jsonl> [placements.jsonl]
 *        vite-node lift-sweep.ts pack <rule> <progress.jsonl> <out.json>
 *        vite-node lift-sweep.ts report <breakdowns.jsonl> <progress.jsonl>
 *        vite-node lift-sweep.ts choices <rule> <combos> <levels> <maxTiles>
 *   e.g. sweep 023468 data/breakdowns/hex-023468.jsonl 140000001,120000001 300 data/breakdowns/hex-023468-lifts.jsonl
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { addressFromId, idOf, type HexType, type StrandState } from '../src/core';
import { DEPTH } from '../src/pages/breakdowns/data';
import { childOf, chosen, follows, lift, strandFrom, strandsOver, surrounded, walkerOf, type Walker } from '../src/pages/breakdowns/lift';
import type { LiftData, LiftRow } from '../src/pages/breakdowns/liftData';
import { longestRepeatCut, ringForm, templateOfProgram } from '../src/pages/breakdowns/template';
import { findCircuits, type Hit } from '../src/pages/repeats/circuit';

/** Strands are followed this far, so no lifted circuit is longer. */
const CAP = 200000;
/** Tiles walked over one circuit before no new strand is started. */
const BUDGET = 2500000;
/** Over a circuit longer than this the walk stops at the first follower, and the share of choices that lead to it is not counted. */
const COUNTED = 1500;
/** Lifts made from each circuit, one on the other. */
const LIFTS = 4;
/** A circuit is lifted two levels when `CAP` is at least this many times its length. */
const TWO_UP = 20;
/** The breakdown sweep's cap: its circuits are no longer than this. */
const INDEX_CAP = 25000;
/** A lifted circuit that is not in the index gets templates when it is no longer than this. */
const TEMPLATE_CAP = 4000;
/** Placements of one circuit that are lifted, to see whether they agree. */
const PLACEMENTS = 3;
/** With placements from an earlier run, the levels still sampled for further placements: sampling above them takes most of a sweep. */
const RESAMPLED = 5;

interface IndexCircuit { level: number; tiles: number; ring: string; programs: string[] }
interface IndexLine { combo: string; levels: number[]; circuits: IndexCircuit[] }

/** One lifted circuit of a chain. */
interface Member {
  /** Tiles. */
  n: number;
  /** A hash of its ring form. */
  h: string;
  /** Levels above the circuit before it: 1 or 2. */
  up: number;
  /** How many of the tiles of the circuit below it is over, of how many. */
  on: number;
  of: number;
  /** How many of its own tiles are under tiles of the circuit below. */
  inside: number;
  /** The share of (tile, slot, edge) choices that lead to it or a copy of it. */
  share: number;
  /** Strands over the circuit below that are this ring. */
  copies: number;
  /** Every tile under the circuit below was tried: `share` and `copies` count them all. */
  complete: boolean;
  /** The level and tiles of the index's circuit with this ring. */
  index: [number, number] | null;
  /** Templates at depths 0 to `DEPTH`, for a circuit that is not in the index and is short enough. */
  t?: string[];
}
/**
 * What a lift that found no follower did find: the longer circuit over the most tiles, whatever
 * its share inside; the circuit lying mostly under the circuit that is over the most (`under`:
 * tiles, tiles it is over, its tiles inside); and the most tiles a strand that did not close is
 * over. Strands are followed no further than a follower could be long, so a long circuit that
 * passes over the tiles counts among those that did not close.
 */
interface Tried { up: number; of: number; n?: number; h?: string; on?: number; inside?: number; under?: [number, number, number]; unclosed: number; complete: boolean }
/**
 * `stop`: why the chain ends. 'lifts': `LIFTS` were made; 'cap': the last is too long to lift;
 * 'none': no strand follows the last, one level up or two (`tried`); 'unplaced': sampling did not
 * find the circuit again.
 */
interface Chain { level: number; tiles: number; found: boolean; ms?: number; place?: { root: HexType; id: string; entry: number }; chain: Member[]; stop: string; tried?: Tried[]; alt?: string[] }
interface Line { combo: string; ms: number; circuits: Chain[] }

const hashOf = (ring: string): string => createHash('md5').update(ring).digest('hex').slice(0, 10);
const readLines = <T>(file: string): T[] => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as T) : []);

const placed = (walker: Walker, hit: Hit) => strandFrom(walker, { address: addressFromId(hit.root, hit.id), entry: hit.entry }, INDEX_CAP + 1)!;

/**
 * The circuits of `wanted` (ring form to its circuit) as sampling finds them, up to `PLACEMENTS`
 * hits each. With `known`, the placements an earlier run wrote, those come first and only the
 * levels up to `RESAMPLED` are sampled, for further placements.
 */
function placements(subset: readonly number[], walker: Walker, levels: readonly number[], wanted: ReadonlyMap<string, IndexCircuit>, known?: readonly Chain[]): Map<string, Hit[]> {
  const out = new Map<string, Hit[]>();
  for (const k of known ?? []) {
    if (!k.place) continue;
    const hit: Hit = { ...k.place, level: k.place.id.split('.').length, length: k.tiles };
    const ring = ringForm(placed(walker, hit).word);
    if (wanted.get(ring)?.tiles === k.tiles) out.set(ring, [hit]);
  }
  const done = {};
  for (const level of known ? levels.filter((l) => l <= RESAMPLED) : levels) {
    // sampling at a level stops once the circuits the index first met there are found
    const left = new Set([...wanted].filter(([, c]) => c.level === level).map(([ring]) => ring));
    try {
      findCircuits({ subset, combo: walker.combo, level, cap: INDEX_CAP }, (hit) => {
        const ring = ringForm(placed(walker, hit).word);
        if (!wanted.has(ring)) return;
        const hits = out.get(ring) ?? [];
        if (hits.length < PLACEMENTS && !hits.some((x) => x.root === hit.root && x.id === hit.id)) out.set(ring, [...hits, hit]);
        left.delete(ring);
        if (!known && !left.size) throw done;
      });
    } catch (e) {
      if (e !== done) throw e;
    }
  }
  return out;
}

/** A lift's follower: where to start walking it, and its ring form. */
interface Step { member: Member; start: StrandState; ring: string }
type Lift = { step: Step } | { tried: Tried[] };

/** One lift of a circuit, `up` levels: the follower, or what was there in its place. */
function liftOnce(walker: Walker, circuit: readonly StrandState[], up: number, rings: ReadonlyMap<string, IndexCircuit>, templates: boolean): { step: Step } | { tried: Tried } {
  const r = strandsOver(walker, circuit, { cap: CAP, budget: BUDGET, levels: up, followers: true, first: circuit.length > COUNTED });
  const best = chosen(r.strands);
  if (!best || !follows(best, r.tiles, circuit.length)) {
    const widest = r.strands.filter((s) => s.end === 'circuit' && s.length > circuit.length).sort((a, b) => b.tiles - a.tiles)[0];
    const unclosed = Math.max(0, ...r.strands.filter((s) => s.end !== 'circuit').map((s) => s.tiles));
    return { tried: { up, of: r.tiles, ...(widest ? { n: widest.length, h: hashOf(ringForm(widest.word)), on: widest.tiles, inside: widest.inside } : {}), ...(best ? { under: [best.length, best.tiles, best.inside] as [number, number, number] } : {}), unclosed, complete: r.complete } };
  }
  const ring = ringForm(best.word);
  const same = r.strands.filter((s) => s.end === 'circuit' && s.length === best.length && ringForm(s.word) === ring);
  const inIndex = rings.get(ring);
  const member: Member = {
    n: best.length, h: hashOf(ring), up, on: best.tiles, of: r.tiles, inside: best.inside,
    share: +(same.reduce((a, s) => a + s.starts, 0) / r.pairs).toFixed(3), copies: same.length, complete: r.complete,
    index: inIndex ? [inIndex.level, inIndex.tiles] : null,
  };
  if (templates && !inIndex && best.length <= TEMPLATE_CAP) {
    const at = longestRepeatCut(ring);
    member.t = Array.from({ length: DEPTH + 1 }, (_, d) => templateOfProgram(at(d)));
  }
  return { step: { member, start: best.start, ring } };
}

/** The follower one level up, else two levels up when the circuit is short enough for that. */
function follower(walker: Walker, circuit: readonly StrandState[], rings: ReadonlyMap<string, IndexCircuit>, templates: boolean): Lift {
  const one = liftOnce(walker, circuit, 1, rings, templates);
  if ('step' in one) return one;
  if (circuit.length > CAP / TWO_UP) return { tried: [one.tried] };
  const two = liftOnce(walker, circuit, 2, rings, templates);
  return 'step' in two ? two : { tried: [one.tried, two.tried] };
}

/**
 * The chain above a circuit. `made` holds the lift of every ring lifted so far in the combination,
 * so a circuit that is on a shorter one's chain takes the rest of that chain, from the placement
 * the shorter one's lifts gave it.
 */
function chainOf(walker: Walker, ring: string, hit: Hit, rings: ReadonlyMap<string, IndexCircuit>, made: Map<string, Lift>): Pick<Chain, 'chain' | 'stop' | 'tried'> {
  const chain: Member[] = [];
  let at = ring;
  let cur: readonly StrandState[] | null = surrounded(placed(walker, hit).states);
  let length = cur.length;
  for (let k = 0; k < LIFTS; k++) {
    if (length > CAP / 4) return { chain, stop: 'cap' };
    let r = made.get(at);
    if (!r) made.set(at, (r = follower(walker, cur!, rings, true)));
    if (!('step' in r)) return { chain, stop: 'none', tried: r.tried };
    chain.push(r.step.member);
    at = r.step.ring;
    length = r.step.member.n;
    // walked only when the next lift is not made yet
    cur = made.has(at) || length > CAP / 4 || k + 1 === LIFTS ? null : strandFrom(walker, r.step.start, CAP)!.states;
  }
  return { chain, stop: 'lifts' };
}

function sweepOne(subset: readonly number[], line: IndexLine, known?: readonly Chain[]): Chain[] {
  const walker = walkerOf(subset, line.combo);
  const rings = new Map(line.circuits.map((c) => [c.ring, c]));
  const hits = placements(subset, walker, line.levels, rings, known);
  const made = new Map<string, Lift>();
  return line.circuits.map((c): Chain => {
    const at = hits.get(c.ring);
    if (!at) return { level: c.level, tiles: c.tiles, found: false, chain: [], stop: 'unplaced' };
    const [hit] = at;
    // a circuit on a shorter one's chain is lifted from the placement that chain gave it, so every hit is another placement
    const others = made.has(c.ring) ? at : at.slice(1);
    const t = Date.now();
    const out: Chain = { level: c.level, tiles: c.tiles, found: true, place: { root: hit.root, id: hit.id, entry: hit.entry }, ...chainOf(walker, c.ring, hit, rings, made) };
    // a short circuit's first lift from its other placements: levels up and the hash of what it gives, or 'none'
    if (others.length && c.tiles <= COUNTED) {
      out.alt = others.map((o) => {
        const r = follower(walker, surrounded(placed(walker, o).states), rings, false);
        return 'step' in r ? `${r.step.member.up} ${r.step.member.h}` : 'none';
      });
    }
    out.ms = Date.now() - t;
    return out;
  });
}

function sweep(rule: string, indexFile: string, first: string[], minutes: number, file: string, placementsFile?: string): void {
  const known = new Map((placementsFile ? readLines<Line>(placementsFile) : []).map((l) => [l.combo, l.circuits]));
  const subset = [...rule].map(Number);
  const index = readLines<IndexLine>(indexFile);
  const done = new Set(readLines<Line>(file).map((l) => l.combo));
  mkdirSync(dirname(file), { recursive: true });
  const until = Date.now() + minutes * 60000;
  const order = [...first.map((c) => index.find((l) => l.combo === c)!), ...index.filter((l) => !first.includes(l.combo))];
  for (const line of order) {
    if (done.has(line.combo)) continue;
    if (Date.now() > until) break;
    const t = Date.now();
    const circuits = sweepOne(subset, line, known.get(line.combo));
    appendFileSync(file, JSON.stringify({ combo: line.combo, ms: Date.now() - t, circuits } satisfies Line) + '\n');
    done.add(line.combo);
    console.log(`${done.size}/${index.length} ${line.combo} ${circuits.filter((c) => c.chain.length).length}/${circuits.length} lifted ${((Date.now() - t) / 1000).toFixed(1)} s`);
  }
  console.log(done.size === index.length ? 'all combinations done' : `${index.length - done.size} combinations left`);
}

function pack(rule: string, file: string, out: string): void {
  const lines = readLines<Line>(file).sort((a, b) => (a.combo < b.combo ? -1 : 1));
  const rows: LiftRow[] = [];
  for (const l of lines) {
    for (const c of l.circuits) {
      if (c.chain.length) rows.push({ c: l.combo, l: c.level, n: c.tiles, up: c.chain.map((m) => (m.index ? [m.n, m.up, m.index[0]] : [m.n, m.up])) });
    }
  }
  const data: LiftData = { rule, cap: CAP, swept: lines.length, lifts: rows };
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(data));
  console.log(`${rows.length} circuits with a chain, of ${lines.length} combinations, ${(JSON.stringify(data).length / 1024).toFixed(0)} kB`);
}

const tally = <K>(m: Map<K, number>, k: K, by = 1): void => { m.set(k, (m.get(k) ?? 0) + by); };
const top = (m: Map<string, number>, n = 12): string => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${v}  ${k.replace(/\n/g, ' | ')}`).join('\n  ');
const quartiles = (v: number[]): string => { const s = [...v].sort((a, b) => a - b); return s.length ? [0, 0.25, 0.5, 0.75, 1].map((q) => s[Math.min(s.length - 1, Math.floor(q * s.length))].toFixed(2)).join(' ') : 'none'; };
const sizeOf = (n: number): string => (n <= 30 ? 'up to 30' : n <= 100 ? '31-100' : n <= 500 ? '101-500' : n <= 3500 ? '501-3500' : 'over 3500');
const SIZES = ['up to 30', '31-100', '101-500', '501-3500', 'over 3500'];

function report(indexFile: string, file: string): void {
  const index = new Map(readLines<IndexLine>(indexFile).map((l) => [l.combo, l]));
  const lines = readLines<Line>(file);
  const all = lines.flatMap((l) => l.circuits.map((c) => ({ combo: l.combo, ...c })));
  console.log(`${lines.length} combinations, ${all.length} circuits, ${all.filter((c) => !c.found).length} not found again`);
  const lifted = all.filter((c) => c.chain.length);
  console.log(`${lifted.length} have a follower (first one level up: ${lifted.filter((c) => c.chain[0].up === 1).length}, two: ${lifted.filter((c) => c.chain[0].up === 2).length}), in ${new Set(lifted.map((c) => c.combo)).size} combinations`);
  console.log(`lifts in a chain: ${[1, 2, 3, 4].map((k) => `${k}: ${lifted.filter((c) => c.chain.length === k).length}`).join(', ')}`);
  const bySize = new Map<string, [number, number]>();
  for (const c of all) { const g = bySize.get(sizeOf(c.tiles)) ?? [0, 0]; bySize.set(sizeOf(c.tiles), [g[0] + (c.chain.length ? 1 : 0), g[1] + 1]); }
  console.log(`with a follower, by tiles: ${SIZES.map((k) => `${k}: ${(bySize.get(k) ?? [0, 0]).join('/')}`).join(', ')}`);
  const stops = new Map<string, number>();
  for (const c of all) tally(stops, `${c.chain.length ? 'after a lift' : 'no lift'}: ${c.stop}`);
  console.log(`why chains end:\n  ${top(stops, 20)}`);
  console.log(`first lift in the index: ${lifted.filter((c) => c.chain[0].index).length}; some member in the index: ${lifted.filter((c) => c.chain.some((m) => m.index)).length}`);
  const firsts = lifted.filter((c) => c.chain[0].n <= INDEX_CAP);
  console.log(`first lifts short enough for the index (up to ${INDEX_CAP}): ${firsts.length}, of them in it: ${firsts.filter((c) => c.chain[0].index).length}`);

  const steps = lifted.flatMap((c) => c.chain.map((m, i) => ({ m, from: i ? c.chain[i - 1].n : c.tiles })));
  for (const up of [1, 2]) {
    const at = steps.filter((s) => s.m.up === up);
    const cuts = up === 1 ? [3, 4, 5, 6, 6.5, 7, 7.5, 8, 9, 12] : [8, 12, 16, 20, 25, 30, 40, 50, 60, 100];
    const counts = new Array<number>(cuts.length + 1).fill(0);
    for (const s of at) counts[cuts.findIndex((c) => s.m.n / s.from < c) < 0 ? cuts.length : cuts.findIndex((c) => s.m.n / s.from < c)]++;
    console.log(`growth over ${up} level${up > 1 ? 's' : ''}, ${at.length} lifts: ${counts.map((n, i) => `${i === 0 ? `<${cuts[0]}` : i === cuts.length ? `${cuts[i - 1]}+` : `${cuts[i - 1]}-${cuts[i]}`}: ${n}`).join(', ')}`);
    console.log(`  share of the circuit's tiles it is over (least, quartiles, most): ${quartiles(at.map((s) => s.m.on / s.m.of))}; share of its own tiles under the circuit: ${quartiles(at.map((s) => s.m.inside / s.m.n))}`);
    console.log(`  share of choices that lead to it: ${quartiles(at.filter((s) => s.m.complete).map((s) => s.m.share))}; in several copies: ${at.filter((s) => s.m.copies > 1).length}; not every choice counted: ${at.filter((s) => !s.m.complete).length}`);
  }
  const withAlt = all.filter((c) => c.alt?.length);
  const first = (c: Chain): string => (c.chain.length ? `${c.chain[0].up} ${c.chain[0].h}` : 'none');
  const agreeing = withAlt.filter((c) => c.alt!.every((h) => h === first(c)));
  console.log(`circuits lifted from more than one placement: ${withAlt.length}; every placement gives the same: ${agreeing.length} (${agreeing.filter((c) => c.chain.length).length} a follower, ${agreeing.filter((c) => !c.chain.length).length} none)`);
  const differ = withAlt.filter((c) => !c.alt!.every((h) => h === first(c)));
  console.log(`  placements that differ: ${differ.filter((c) => [first(c), ...c.alt!].some((h) => h === 'none')).length} between a follower and none, ${differ.filter((c) => [first(c), ...c.alt!].every((h) => h !== 'none')).length} between two followers`);
  console.log(`  e.g. ${differ.slice(0, 8).map((c) => `${c.combo} ${c.tiles}: ${[first(c), ...c.alt!].join(' / ')}`).join('; ')}`);

  // circuits with no follower: what was over them
  const none = all.filter((c) => c.found && !c.chain.length && c.stop === 'none');
  const why = new Map<string, number>();
  for (const c of none) {
    const t = c.tried ?? [];
    const passing = t.some((x) => x.on !== undefined && 2 * x.on >= x.of);
    const unclosed = t.some((x) => 2 * x.unclosed >= x.of);
    tally(why, `${t.length === 2 ? 'one and two levels tried' : 'one level tried'}: ${passing ? 'a longer circuit is over half the tiles but lies mostly elsewhere' : unclosed ? 'a strand that did not close is over half the tiles' : 'nothing is over half the tiles'}${t.some((x) => !x.complete) ? ', budget ran out' : ''}`);
  }
  console.log(`no follower, ${none.length} circuits:\n  ${top(why, 20)}`);

  // templates along a chain: each lift whose two ends both have templates
  for (const up of [1, 2]) {
    const agree = [0, 0, 0], changes = [new Map<string, number>(), new Map<string, number>()];
    let pairs = 0;
    for (const c of lifted) {
      const line = index.get(c.combo)!;
      const templatesOf = (level: number, tiles: number): string[] => line.circuits.find((x) => x.level === level && x.tiles === tiles)!.programs.slice(0, DEPTH + 1).map(templateOfProgram);
      let below: string[] | null = templatesOf(c.level, c.tiles);
      for (const m of c.chain) {
        const here = m.index ? templatesOf(m.index[0], m.index[1]) : m.t ?? null;
        if (below && here && m.up === up) {
          pairs++;
          for (let d = 0; d <= DEPTH; d++) if (below[d] === here[d]) agree[d]++;
          for (const d of [0, 1]) tally(changes[d], below[d] === here[d] ? `same: ${here[d]}` : `${below[d]}  ->  ${here[d]}`);
        }
        below = here;
      }
    }
    console.log(`lifts of ${up} level${up > 1 ? 's' : ''} with templates at both ends: ${pairs}; same template at depth 0: ${agree[0]}, depth 1: ${agree[1]}, depth 2: ${agree[2]}`);
    console.log(`  commonest at depth 0:\n  ${top(changes[0], 10)}`);
    console.log(`  commonest at depth 1:\n  ${top(changes[1], 10)}`);
  }
}

function choices(rule: string, combos: string[], levels: number[], maxTiles: number): void {
  const subset = [...rule].map(Number);
  const slots = Array.from({ length: 8 }, () => [0, 0]);
  const types = new Map<string, [number, number]>(), kids = new Map<string, [number, number]>();
  let circuits = 0, slot0 = 0, someSlot = 0;
  for (const combo of combos) {
    const walker = walkerOf(subset, combo);
    const met = new Set<string>();
    for (const level of levels) {
      for (const hit of findCircuits({ subset, combo, level, cap: maxTiles })) {
        const c = placed(walker, hit);
        const ring = ringForm(c.word);
        if (met.has(ring)) continue;
        met.add(ring);
        const base = surrounded(c.states);
        const best = lift(walker, base, CAP);
        if (!best) continue;
        circuits++;
        const on = new Set(strandFrom(walker, best.start, CAP)!.states.flatMap((st) => [`${idOf(st.address)} ${st.entry}`, `${idOf(st.address)} ${walker.exits[st.address.leaf][st.entry]}`]));
        // per slot: whether every edge of that slot of every tile leads to the lift
        const always = new Array<boolean>(8).fill(true);
        for (const tile of new Map(base.map((st) => [idOf(st.address), st.address])).values()) {
          for (let slot = 0; slot < 8; slot++) {
            const child = childOf(tile, slot);
            if (!child) continue;
            for (let entry = 0; entry < 6; entry++) {
              if (walker.exits[child.leaf][entry] < 0) continue;
              const hitIt = on.has(`${idOf(child)} ${entry}`);
              slots[slot][0] += hitIt ? 1 : 0; slots[slot][1]++;
              for (const [m, k] of [[types, tile.leaf], [kids, child.leaf]] as const) {
                const g = m.get(k) ?? [0, 0];
                m.set(k, [g[0] + (hitIt ? 1 : 0), g[1] + 1]);
              }
              if (!hitIt) always[slot] = false;
            }
          }
        }
        if (always[0]) slot0++;
        if (always.some(Boolean)) someSlot++;
      }
    }
  }
  const pc = ([a, b]: readonly number[]): string => `${a}/${b} (${((100 * a) / b).toFixed(0)}%)`;
  console.log(`${circuits} circuits with a follower one level up; every edge of slot 0 of every tile leads to it in ${slot0}, of some one slot in ${someSlot}`);
  console.log(`choices that lead to it, by slot: ${slots.map((s, i) => `${i}: ${pc(s)}`).join(', ')}`);
  console.log(`by type of the circuit's tile: ${[...types].map(([k, v]) => `${k} ${pc(v)}`).join(', ')}`);
  console.log(`by type of the child: ${[...kids].map(([k, v]) => `${k} ${pc(v)}`).join(', ')}`);
}

const [cmd, ...args] = process.argv.slice(2);
if (cmd === 'sweep' && (args.length === 5 || args.length === 6)) sweep(args[0], args[1], args[2] === '-' ? [] : args[2].split(','), Number(args[3]), args[4], args[5]);
else if (cmd === 'pack' && args.length === 3) pack(args[0], args[1], args[2]);
else if (cmd === 'report' && args.length === 2) report(args[0], args[1]);
else if (cmd === 'choices' && args.length === 4) choices(args[0], args[1].split(','), args[2].split(',').map(Number), Number(args[3]));
else {
  console.error('usage: lift-sweep.ts sweep <rule> <breakdowns.jsonl> <firstCombos|-> <minutes> <progress.jsonl> [placements.jsonl]\n       lift-sweep.ts pack <rule> <progress.jsonl> <out.json>\n       lift-sweep.ts report <breakdowns.jsonl> <progress.jsonl>\n       lift-sweep.ts choices <rule> <combos> <levels> <maxTiles>');
  process.exit(1);
}
