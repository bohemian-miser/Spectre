/**
 * Where a foundational circuit differs from the circuits two levels below it.
 *
 * The Foundations page calls B a harmonic of A only when B read at level
 * k + 2 equals A read at level k at every level from the floor up, and both
 * run through the same children. One differing token at any level makes B
 * foundational. This script takes each circuit the page calls foundational
 * (born at level 3 or above) and lines it up against every circuit born two
 * levels below it, of any family, level by level, with an edit alignment of
 * the two cyclic readings. For the best match it reports, per level, the
 * similarity and the defects: maximal runs of the alignment that are not
 * matches, each with the tokens A loses and B gains there.
 *
 * With --harmonics it instead lines each harmonic up against the circuit the
 * page says it is the harmonic of, at every level, the floor and below included.
 *
 * Usage: defects.ts <rule> <combo> <levels> [floor] [--harmonics] [--json out.json]
 */
import { writeFileSync } from 'node:fs';
import { buildShapes, closingGroups, foundations, readCircuit, tokenString, type TopReadings } from '../src/pages/foundations/foundations';

const args = process.argv.slice(2).filter((a) => a !== '--');
const jsonAt = args.indexOf('--json');
const jsonOut = jsonAt >= 0 ? args.splice(jsonAt, 2)[1] : null;
const hAt = args.indexOf('--harmonics');
const HARMONICS = hAt >= 0 && !!args.splice(hAt, 1);
const [rule, combo, levelsArg, floorArg] = args;
const L = Number(levelsArg ?? 8);
const FLOOR = Number(floorArg ?? 2);
const subset = [...rule].map(Number);

/** One defect: where in A (token index), how many A tokens are dropped or replaced, how many B tokens are put in, the B tokens, the A tokens lost, and A's two tokens either side. */
interface Defect { at: number; lost: number; gained: number; tokens: string[]; lostTokens: string[]; before: string[]; after: string[] }
interface LevelDiff { level: number; lenA: number; lenB: number; distance: number; similarity: number; defects: Defect[]; rough: boolean }

// --- alignment of two cyclic sequences -------------------------------------------------------------

function distanceOnly(a: Int32Array, b: Int32Array): number {
  const n = a.length, m = b.length;
  let prev = new Uint32Array(m + 1), cur = new Uint32Array(m + 1);
  for (let j = 0; j <= m; j++) prev[j] = j;
  for (let i = 1; i <= n; i++) {
    cur[0] = i;
    const ai = a[i - 1];
    for (let j = 1; j <= m; j++) {
      const s = prev[j - 1] + (ai === b[j - 1] ? 0 : 1);
      const d = prev[j] + 1, ins = cur[j - 1] + 1;
      cur[j] = s < d ? (s < ins ? s : ins) : d < ins ? d : ins;
    }
    [prev, cur] = [cur, prev];
  }
  return prev[m];
}

/** Full DP with traceback: the ops in A order ('M' match, 'S' substitute, 'D' A token dropped, 'I' B token put in). */
function align(a: Int32Array, b: Int32Array): { distance: number; ops: { op: string; i: number; j: number }[] } {
  const n = a.length, m = b.length, W = m + 1;
  const D = new Uint32Array((n + 1) * W);
  for (let j = 0; j <= m; j++) D[j] = j;
  for (let i = 1; i <= n; i++) {
    D[i * W] = i;
    for (let j = 1; j <= m; j++) {
      const s = D[(i - 1) * W + j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1);
      const d = D[(i - 1) * W + j] + 1, ins = D[i * W + j - 1] + 1;
      D[i * W + j] = Math.min(s, d, ins);
    }
  }
  const ops: { op: string; i: number; j: number }[] = [];
  let i = n, j = m;
  while (i > 0 || j > 0) {
    const here = D[i * W + j];
    if (i > 0 && j > 0 && here === D[(i - 1) * W + j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)) {
      ops.push({ op: a[i - 1] === b[j - 1] ? 'M' : 'S', i: i - 1, j: j - 1 });
      i--; j--;
    } else if (i > 0 && here === D[(i - 1) * W + j] + 1) {
      ops.push({ op: 'D', i: i - 1, j });
      i--;
    } else {
      ops.push({ op: 'I', i, j: j - 1 });
      j--;
    }
  }
  return { distance: D[n * W + m], ops: ops.reverse() };
}

const rotate = (b: Int32Array, r: number): Int32Array => {
  const out = new Int32Array(b.length);
  for (let k = 0; k < b.length; k++) out[k] = b[(r + k) % b.length];
  return out;
};

/** Rotations of b worth trying: all when small, else those that agree longest with a's opening tokens. */
function candidateRotations(a: Int32Array, b: Int32Array, all: boolean): number[] {
  if (all) return [...b.keys()];
  const run = (r: number) => {
    let q = 0;
    while (q < 64 && q < a.length && a[q] === b[(r + q) % b.length]) q++;
    return q;
  };
  const scored: { r: number; q: number }[] = [];
  for (let r = 0; r < b.length; r++) if (b[r] === a[0]) scored.push({ r, q: run(r) });
  scored.sort((x, y) => y.q - x.q);
  return scored.length ? scored.slice(0, 12).map((x) => x.r) : [0];
}

const MAX_CELLS = 4e7;

function diffLevel(level: number, a: Int32Array, b: Int32Array): LevelDiff | null {
  const n = a.length, m = b.length;
  if (!n || !m) return null;
  if (n * m > MAX_CELLS) {
    // too long to align: lengths only
    return { level, lenA: n, lenB: m, distance: Math.abs(n - m), similarity: 1 - Math.abs(n - m) / Math.max(n, m), defects: [], rough: true };
  }
  const all = n * m * m * 2 <= 2e8;
  let best = { d: Infinity, b: b as Int32Array };
  for (const bb of [b, b.slice().reverse()]) {
    for (const r of candidateRotations(a, bb, all)) {
      const rb = rotate(bb, r);
      const d = distanceOnly(a, rb);
      if (d < best.d) best = { d, b: rb };
      if (d === 0) break;
    }
  }
  const { distance, ops } = align(a, best.b);
  // defects: maximal runs of non-matches; join the last to the first round the cycle
  const runs: (typeof ops)[] = [];
  let cur: typeof ops = [];
  for (const o of ops) {
    if (o.op === 'M') { if (cur.length) runs.push(cur); cur = []; } else cur.push(o);
  }
  if (cur.length) {
    if (runs.length && ops[0].op !== 'M') runs[0] = [...cur, ...runs[0]];
    else runs.push(cur);
  }
  const defects = runs.map((r) => ({
    at: r[0].i,
    lost: r.filter((o) => o.op !== 'I').length,
    gained: r.filter((o) => o.op !== 'D').length,
    tokens: r.filter((o) => o.op !== 'D').map((o) => tokenString(best.b[o.j])).slice(0, 24),
    lostTokens: r.filter((o) => o.op !== 'I').map((o) => tokenString(a[o.i])).slice(0, 24),
    before: [2, 1].map((k) => tokenString(a[(r[0].i - k + 2 * n) % n])),
    after: (() => { const end = r[0].i + r.filter((o) => o.op !== 'I').length; return [0, 1].map((k) => tokenString(a[(end + k) % n])); })(),
  }));
  return { level, lenA: n, lenB: m, distance, similarity: 1 - distance / Math.max(n, m), defects, rough: !all };
}

// --- the build --------------------------------------------------------------------------------------

const t0 = Date.now();
const cs = buildShapes(subset, combo, 1);
for (let n = 2; n <= L; n++) cs.extend(n);
console.error(`built to ${L} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
const f = foundations(cs, { floor: FLOOR, upTo: L });
const places = closingGroups(cs, L);
const reads = new Map<number, TopReadings>();
const readOf = (id: number): TopReadings => {
  let r = reads.get(id);
  if (!r) reads.set(id, (r = readCircuit(cs, places[f.closings[id].places[0]].rep, 0, 3e6, 0)));
  return r;
};
console.error(`classified at floor ${FLOOR}: ${f.closings.length} circuits, ${f.closings.filter((c) => c.status === 'foundational').length} foundational`);

interface Match { of: number; ofLength: number; ofFamily: string; ofStatus: string; levels: LevelDiff[]; top2: number }
const out: { id: number; level: number; length: number; family: string; nugget: boolean; best: Match | null; others: { of: number; ofLength: number; top2: number }[] }[] = [];

const compareLevels = (a: (typeof f.closings)[number], rb: TopReadings, stopBelow = 0.3): LevelDiff[] => {
  const ra = readOf(a.id);
  const levels: LevelDiff[] = [];
  for (let k = a.level - 1; k >= 0; k--) {
    const x = ra.levels[k], y = rb.levels[k + 2];
    if (!x || !y) continue;
    const d = diffLevel(k, x, y);
    if (d) levels.push(d);
    if (d && d.similarity < stopBelow) break;
  }
  return levels;
};

if (HARMONICS) {
  const rows = f.closings.filter((c) => c.status === 'harmonic').map((c) => {
    const a = f.closings[c.of!];
    return { id: c.id, level: c.level, length: c.length, of: a.id, ofLength: a.length, ofLevel: a.level, root: c.root, levels: compareLevels(a, readOf(c.id), -1) };
  });
  console.log(`# ${rule} / ${combo}, built to ${L}, floor ${FLOOR}: harmonics against their parents\n`);
  for (const r of rows) {
    console.log(`## ${r.length} at ${r.level} <- ${r.ofLength} at ${r.ofLevel} (root ${f.closings[r.root].length})`);
    for (const l of r.levels) {
      const big = l.defects.map((d) => d.lost + d.gained).sort((x, y) => y - x);
      console.log(`  A level ${l.level}: ${l.lenA} vs ${l.lenB}, distance ${l.distance}, similarity ${l.similarity.toFixed(3)}${l.rough ? ' (sampled)' : ''}, ${l.defects.length} defects${big.length ? ` ${big.slice(0, 10).join(' ')}${big.length > 10 ? ' …' : ''}` : ''}`);
    }
  }
  if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ rule, combo, levels: L, floor: FLOOR, harmonics: rows }));
  process.exit(0);
}

for (const c of f.closings) {
  if (c.status !== 'foundational' || c.level < 3) continue;
  const rb = readOf(c.id);
  const matches: Match[] = [];
  for (const a of f.closings) {
    if (a.level + 2 !== c.level) continue;
    const ra = readOf(a.id);
    const levels: LevelDiff[] = [];
    for (let k = a.level - 1; k >= 0; k--) {
      const x = ra.levels[k], y = rb.levels[k + 2];
      if (!x || !y) continue;
      const d = diffLevel(k, x, y);
      if (d) levels.push(d);
      if (d && d.similarity < 0.3) break; // unrelated below here
    }
    const top = levels.slice(0, 2).map((l) => l.similarity);
    matches.push({ of: a.id, ofLength: a.length, ofFamily: a.families.join(' '), ofStatus: a.nugget ? 'nugget' : a.status, levels, top2: top.length ? Math.min(...top) : 0 });
  }
  // best: highest similarity at A's top two levels, then the most levels at 0.9 or above, then the sum
  const key = (m: Match) => [m.top2, m.levels.filter((l) => l.similarity >= 0.9).length, m.levels.reduce((s, l) => s + l.similarity, 0)];
  matches.sort((x, y) => {
    const kx = key(x), ky = key(y);
    for (let i = 0; i < kx.length; i++) if (kx[i] !== ky[i]) return ky[i] - kx[i];
    return 0;
  });
  out.push({
    id: c.id, level: c.level, length: c.length, family: c.families.join(' '), nugget: c.nugget,
    best: matches[0] ?? null,
    others: matches.slice(1, 4).map((m) => ({ of: m.of, ofLength: m.ofLength, top2: m.top2 })),
  });
}

// --- report -----------------------------------------------------------------------------------------

console.log(`# ${rule} / ${combo}, built to ${L}, floor ${FLOOR}\n`);
for (const r of out) {
  const b = r.best;
  console.log(`## ${r.length} tiles, born ${r.level}, ${r.nugget ? 'nugget' : 'chain root'}, family ${r.family}`);
  if (!b) { console.log('  nothing born two levels down\n'); continue; }
  console.log(`  closest two levels down: ${b.ofLength} tiles (${b.ofStatus}, family ${b.ofFamily}), top-two similarity ${b.top2.toFixed(3)}`);
  for (const l of b.levels) {
    const big = l.defects.map((d) => d.lost + d.gained).sort((x, y) => y - x);
    console.log(`  A level ${l.level}: ${l.lenA} vs ${l.lenB} tokens, distance ${l.distance}, similarity ${l.similarity.toFixed(3)}${l.rough ? ' (rotations sampled)' : ''}, ${l.defects.length} defects${big.length ? `, sizes ${big.slice(0, 8).join(' ')}${big.length > 8 ? ' …' : ''}` : ''}`);
  }
  const top = b.levels[0];
  if (top) for (const d of top.defects.slice(0, 4)) console.log(`    at A token ${d.at}: −${d.lost} +${d.gained} ${d.tokens.join(' ')}`);
  if (r.others.length) console.log(`  next: ${r.others.map((o) => `${o.ofLength} (${o.top2.toFixed(2)})`).join(', ')}`);
  console.log('');
}
if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ rule, combo, levels: L, floor: FLOOR, circuits: out }));
console.error(`done in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
