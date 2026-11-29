/**
 * Chain members walked by the address machine (`walker-machine.ts`), checked
 * tile for tile against the renormalisation's circuits, then compared.
 *
 *   vite-node circuit-classes/walker-chain.ts -- <rule> <combo> <level> <type> <family:level,...> [outDir]
 *
 * Per member: rows fired, heights, visits by level (passes run from one edge
 * of a supertile to another, pokes go in and out by one edge), the acceptor
 * of its tile set. Per pair of members one or two levels apart: new rows,
 * count ratios, whether the heights above a cut agree, whether the kept
 * visits agree, and whether the stretch of the larger is a function of the
 * stretch of the smaller.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { leafOrder, addressFromId, hexTransducer, runTransducer, type HexType } from '../src/core';
import { buildShapes, cancelCyclic, readVisits } from '../src/pages/foundations/foundations';
import { familyOf } from '../src/pages/shapes/circuitShapes';
import { T, UP, DOWN, CHILD, tIndex, pairOf, walk, fromTop, reversed, visits, edgeAddress, upName, downName, type Walk } from './walker-machine';

const args = process.argv.slice(2).filter((a) => a !== '--');
const [rule, combo, lvArg, type, memArg, outDir] = args;
const L = Number(lvArg);
const BT = leafOrder('hex') as readonly string[];
const t0 = Date.now();
const cs = buildShapes([...rule].map(Number), combo, 1);
for (let n = 2; n <= L; n++) cs.extend(n);
console.log(`built ${rule}-${combo} to level ${L}: ${((Date.now() - t0) / 1000).toFixed(0)} s, rss ${(process.memoryUsage().rss / 1e6).toFixed(0)} MB`);
const pair = pairOf(rule, combo);
console.log(`PAIR rows (type entry>exit): ${[...pair].map((x, i) => (x < 0 ? '' : `${T[Math.floor(i / 6)]} ${i % 6}>${x}`)).filter(Boolean).join(', ')}`);
console.log(`UP rows ${UP.filter(Boolean).length} (inside ${UP.filter((u) => u?.inside).length}), DOWN rows ${DOWN.reduce((a, d) => a + d.length, 0)}, DOWN states ${DOWN.length}`);

interface Member { name: string; fam: string; level: number; w: Walk; r: Walk }
const members: Member[] = [];
for (const spec of memArg.split(',')) {
  const [fam, lv] = spec.split(':');
  const n = Number(lv);
  let c: (typeof cs.born)[number] | undefined;
  for (const b of cs.born) if (b.type === type && b.level === n && familyOf(b) === fam && (c?.length ?? 0) < b.length) c = b;
  if (!c) { console.log(`no circuit of family ${fam} at level ${n} in ${type}`); continue; }
  const v0 = readVisits(cs, c, 0)[0]!;
  const root = tIndex.get(type)!;
  const w0 = walk(pair, root, n, v0.rawIds[0], v0.rawPlaces[0]);
  if (!w0) { console.log(`${c.length}@${n}: the machine does not close`); continue; }
  let bad = w0.N === c.length ? 0 : -1;
  if (bad === 0) for (let i = 0; i < w0.N; i++) if (w0.id[i] !== v0.rawIds[i] || T[w0.type[i]] !== BT[v0.rawTypes[i]] || w0.entry[i] !== v0.rawPlaces[i]) bad++;
  console.log(`\n== ${c.length}@${n} family ${fam}: machine walk ${w0.N} tiles; against the builder (address, type, entry edge per tile): ${bad === 0 ? 'identical' : bad < 0 ? 'LENGTH DIFFERS' : `${bad} DIFFER`}`);
  const w = fromTop(pair, w0);
  console.log(`   a tile of it: ${w0.id[0].toString(8).padStart(n, '0')} entered by edge ${w0.entry[0]}`);
  members.push({ name: `${c.length}@${n}`, fam, level: n, w, r: reversed(pair, w) });
}

// ---------------------------------------------------------------------------
// Per member
// ---------------------------------------------------------------------------
const heightHist = (w: Walk): number[] => { const h = new Array(w.L + 1).fill(0); for (let i = 0; i < w.N; i++) h[w.height[i]]++; return h; };
const used = (a: Int32Array): number => a.reduce((n, x) => n + (x ? 1 : 0), 0);

/** The acceptor of the tile set: per level, each supertile's signature (children's signatures by slot; a tile's is its type and entry edges). Shared across members. */
const sigs: Map<string, number>[] = Array.from({ length: L + 1 }, () => new Map());
function acceptor(w: Walk): Set<number>[] {
  let cur = new Map<number, string[]>();
  const masks = new Map<number, number>();
  for (let i = 0; i < w.N; i++) masks.set(w.id[i], (masks.get(w.id[i]) ?? 0) | (1 << w.entry[i]) | (w.type[i] << 8));
  const out: Set<number>[] = [];
  let level = new Map<number, number>();
  for (const [id, m] of masks) { const key = String(m); level.set(id, sigs[0].get(key) ?? sigs[0].set(key, sigs[0].size).get(key)!); }
  out.push(new Set(level.values()));
  for (let m = 1; m <= w.L; m++) {
    cur = new Map();
    for (const [id, s] of level) { const p = Math.floor(id / 8); (cur.get(p) ?? cur.set(p, []).get(p)!).push(`${id % 8}:${s}`); }
    level = new Map();
    for (const [id, kids] of cur) { const key = kids.sort().join(','); level.set(id, sigs[m].get(key) ?? sigs[m].set(key, sigs[m].size).get(key)!); }
    out.push(new Set(level.values()));
  }
  return out;
}
const acc = new Map<string, Set<number>[]>();

// The one-pass transducer (`core/transducer.ts`, Tatham's construction): states, and a partition refinement over a set of transitions.
const tr = hexTransducer();
/** Classes left when states are merged that agree, on every transition in `use` (state -> inputs), in output and in the class of the next state. */
function refine(use: Map<number, Set<string>>): number {
  let cls = new Map<number, number>();
  for (const q of use.keys()) cls.set(q, tr.states[q].accepting ? 1 : 0);
  for (;;) {
    const keys = new Map<string, number>();
    const next = new Map<number, number>();
    for (const [q, ins] of use) {
      const sig = `${cls.get(q)}|` + [...ins].sort().map((i) => { const [to, out] = tr.states[q].next.get(i)!; return `${i}>${out.join(',')}>${cls.get(to) ?? 'x'}`; }).join(';');
      next.set(q, keys.get(sig) ?? keys.set(sig, keys.size).get(sig)!);
    }
    if (keys.size === new Set(cls.values()).size) return keys.size;
    cls = next;
  }
}
{
  const all = new Map<number, Set<string>>();
  let trans = 0;
  for (const st of tr.states) { all.set(st.id, new Set(st.next.keys())); trans += st.next.size; }
  console.log(`one-pass transducer: ${tr.states.length} states, ${trans} transitions, ${refine(all)} classes after merging`);
}
function transducerUse(w: Walk): string {
  const use = new Map<number, Set<string>>();
  let trans = 0, wrong = 0;
  for (let i = 0; i < w.N; i++) {
    const idStr = w.id[i].toString(8).padStart(w.L, '0').split('').join('.');
    const run = runTransducer(tr, addressFromId(T[w.root] as HexType, idStr), w.exit[i]);
    for (const st of run.steps) { const u = use.get(st.from) ?? use.set(st.from, new Set()).get(st.from)!; if (!u.has(st.input)) { u.add(st.input); trans++; } if (!use.has(st.to)) use.set(st.to, new Set()); }
    const j = (i + 1) % w.N;
    const want = [`${T[w.type[j]]}:${w.entry[j]}`];
    if (!run.accepted || run.output[0] !== want[0] || run.output.slice(1).map((x) => x.split(':')[1]).reverse().join('') !== w.id[j].toString(8).padStart(w.L, '0')) wrong++;
  }
  return `one-pass transducer: ${use.size} states and ${trans} transitions used, ${refine(use)} classes after merging; steps where its output is not the next tile: ${wrong}`;
}

if (outDir) mkdirSync(outDir, { recursive: true });
for (const mb of members) {
  const { w } = mb;
  console.log(`\n-- ${mb.name} family ${mb.fam}`);
  console.log(`  rows fired: PAIR ${used(w.pairCount)}, UP ${used(w.upCount)}, DOWN ${used(w.downCount)}`);
  const hh = heightHist(w);
  console.log(`  heights 1..${w.L}: ${hh.slice(1).join(' ')}`);
  for (let m = w.L - 1; m >= 0; m--) {
    const v = visits(w, m);
    const V = v.start.length;
    let pokes = 0, eqH = 0, eqHPoke = 0, imm = 0, immPoke = 0, pokeTiles = 0;
    const passes: number[] = [];
    for (let q = 0; q < V; q++) {
      const poke = v.inE[q] === v.outE[q];
      if (poke) { pokes++; pokeTiles += (v.start[(q + 1) % V] - v.start[q] + w.N) % w.N || w.N; } else passes.push(q);
      if (v.inH[q] === v.outH[q]) { eqH++; if (poke) eqHPoke++; if (v.inH[q] === m + 1) { imm++; if (poke) immPoke++; } }
    }
    const kept = cancelCyclic(v.sid).length;
    const plen = new Map<number, number>();
    for (let q = 0; q < V; q++) if (v.inE[q] === v.outE[q]) { const n = (v.start[(q + 1) % V] - v.start[q] + w.N) % w.N || w.N; plen.set(n, (plen.get(n) ?? 0) + 1); }
    if (plen.size) console.log(`  level ${m} poke lengths in tiles (length x count): ${[...plen].sort((a, b) => a[0] - b[0]).slice(0, 14).map(([n, c]) => `${n}x${c}`).join(' ')}${plen.size > 14 ? ` ... ${plen.size} lengths, longest ${Math.max(...plen.keys())}` : ''}`);
    console.log(`  level ${m}: ${V} visits, ${new Set(v.sid).size} supertiles, ${V - pokes} passes, ${pokes} pokes holding ${pokeTiles} tiles, ${kept} kept; in and out at one height ${eqH} (pokes ${eqHPoke}); at height ${m + 1} both ${imm} (pokes ${immPoke})`);
    if (m >= 1 && passes.length <= 12) {
      for (const q of passes) {
        const a = v.start[q], prev = (a + w.N - 1) % w.N, last = (v.start[(q + 1) % V] + w.N - 1) % w.N;
        console.log(`      pass ${v.sid[q].toString(8).padStart(w.L - m, '0')} ${T[typeAt(w, a, m)]}: in ${edgeAddress(w, prev, m, true)}  out ${edgeAddress(w, last, m)}  (${(last - a + w.N) % w.N + 1} tiles)`);
      }
    }
  }
  console.log(`  ${transducerUse(w)}`);
  const A = acceptor(w);
  acc.set(mb.name, A);
  console.log(`  tile-set acceptor, states by level 0..${w.L}: ${A.map((s) => s.size).join(' ')} (total ${A.reduce((n, s) => n + s.size, 0)})`);
  if (outDir) {
    const lines = [`# ${rule}-${combo} ${mb.name} family ${mb.fam} in ${type}: height of each crossing in walk order, from just after the first top crossing`];
    const s = Array.from(w.height).join('');
    for (let i = 0; i < s.length; i += 120) lines.push(s.slice(i, i + 120));
    lines.push('', '# UP rows fired (type slot edge -> result: count)');
    w.upCount.forEach((n, row) => { if (n) lines.push(`${upName(row)}: ${n}`); });
    lines.push('', '# DOWN rows fired (type edge [mark] -> slot edge: count)');
    w.downCount.forEach((n, row) => { if (n) lines.push(`${downName(row)}: ${n}`); });
    lines.push('', '# PAIR rows fired');
    w.pairCount.forEach((n, row) => { if (n) lines.push(`${T[Math.floor(row / 6)]} ${row % 6}>${pair[row]}: ${n}`); });
    writeFileSync(`${outDir}/walk-${combo}-${mb.fam}-L${mb.level}.txt`, lines.join('\n') + '\n');
  }
}

function typeAt(w: Walk, step: number, m: number): number {
  let t = w.root;
  for (let k = w.L; k > m; k--) t = CHILD[t][Math.floor(w.id[step] / 8 ** (k - 1)) % 8];
  return t;
}

// ---------------------------------------------------------------------------
// Pairs
// ---------------------------------------------------------------------------
const cyc = (a: number[], r: number): number[] => [...a.slice(r), ...a.slice(0, r)];
/** The rotation of b that equals a, or -1. */
function rotationOf(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const n = a.length;
  if (n !== b.length) return -1;
  for (let r = 0; r < n; r++) {
    let ok = true;
    for (let i = 0; i < n && ok; i++) if (a[i] !== b[(i + r) % n]) ok = false;
    if (ok) return r;
  }
  return -1;
}

/** A map symbol -> word with a[0] a[1] ... mapped onto the cyclic word b read from some rotation; `best` is the most letters of a read before every choice failed. */
function morphism(a: number[], b: string): { found: Map<number, string> | null; best: number; capped: boolean } {
  const n = b.length, bb = b + b;
  const count = new Map<number, number>();
  for (const x of a) count.set(x, (count.get(x) ?? 0) + 1);
  /** Letters of b already claimed by the images chosen, and occurrences of symbols with no image yet. */
  let claimed = 0, open = a.length;
  let best = 0, capped = false, nodes = 0, total = 0;
  const img = new Map<number, string>();
  const go = (i0: number, p0: number, end: number): boolean => {
    let i = i0, p = p0;
    for (; i < a.length; i++) {
      const w = img.get(a[i]);
      if (w === undefined) break;
      if (p + w.length > end || !bb.startsWith(w, p)) { if (i > best) best = i; return false; }
      p += w.length;
    }
    if (i === a.length) { if (p === end) return true; if (i - 1 > best) best = i - 1; return false; }
    if (i > best) best = i;
    const c = count.get(a[i])!;
    open -= c;
    for (let l = 1; claimed + c * l + open <= n; l++) {
      if (++nodes > 200000 || ++total > 3e7) { capped = true; break; }
      img.set(a[i], bb.slice(p, p + l));
      claimed += c * l;
      const ok = go(i + 1, p + l, end);
      claimed -= c * l;
      if (ok) return true;
    }
    open += c;
    img.delete(a[i]);
    return false;
  };
  for (let r = 0; r < n && total <= 3e7; r++) {
    img.clear();
    claimed = 0; open = a.length;
    nodes = 0;
    if (go(0, r, r + n)) return { found: new Map(img), best: a.length, capped };
  }
  return { found: null, best, capped };
}

/** Stretches at level m: the kept visits' first steps; each stretch runs to the next kept visit. */
function stretches(w: Walk, m: number): { sid: number[]; start: number[] } {
  const v = visits(w, m);
  const kept = cancelCyclic(v.sid);
  return { sid: Array.from(kept, (q) => v.sid[q]), start: Array.from(kept, (q) => v.start[q]) };
}
const word = (w: Walk, a: number, b: number, shift: number): string => {
  let s = '';
  for (let i = a; i !== b; i = (i + 1) % w.N) s += String.fromCharCode(48 + Math.max(0, w.height[i] - shift));
  return s;
};

for (let ai = 0; ai < members.length; ai++) for (let bi = 0; bi < members.length; bi++) {
  const A = members[ai], B = members[bi];
  const g = B.level - A.level;
  if (A.fam !== B.fam || (g !== 1 && g !== 2)) continue;
  console.log(`\n== ${A.name} -> ${B.name} (family ${A.fam}, ${g} level${g > 1 ? 's' : ''} up), tiles x${(B.w.N / A.w.N).toFixed(3)}`);
  for (const [nm, ca, cb, name] of [['PAIR', A.w.pairCount, B.w.pairCount, null], ['UP', A.w.upCount, B.w.upCount, upName], ['DOWN', A.w.downCount, B.w.downCount, downName]] as const) {
    const fresh: string[] = [], lost: string[] = [];
    let lo = Infinity, hi = 0;
    ca.forEach((x, row) => {
      const y = cb[row];
      if (x && y) { lo = Math.min(lo, y / x); hi = Math.max(hi, y / x); }
      if (!x && y) fresh.push(name ? `${name(row)} (${y})` : `${T[Math.floor(row / 6)]} ${row % 6} (${y})`);
      if (x && !y) lost.push(name ? name(row) : `${T[Math.floor(row / 6)]} ${row % 6}`);
    });
    console.log(`  ${nm}: rows ${used(ca)} -> ${used(cb)}, new ${fresh.length}, gone ${lost.length}, count ratios ${lo.toFixed(2)} to ${hi.toFixed(2)}`);
    if (fresh.length && fresh.length <= 30) console.log(`      new: ${fresh.join('; ')}`);
  }
  const ha = heightHist(A.w), hb = heightHist(B.w);
  console.log(`  heights: A ${ha.slice(1).join(' ')} | B ${hb.slice(1).join(' ')} | B[h+${g}]/A[h]: ${ha.slice(1).map((x, i) => (hb[i + 1 + g] / x).toFixed(2)).join(' ')}`);
  // heights above a cut
  const cut: string[] = [];
  for (let f = 0; f < A.level; f++) {
    const sa: number[] = [], sb: number[] = [], sr: number[] = [];
    for (let i = 0; i < A.w.N; i++) if (A.w.height[i] > f) sa.push(A.w.height[i] + g);
    for (let i = 0; i < A.r.N; i++) if (A.r.height[i] > f) sr.push(A.r.height[i] + g);
    for (let i = 0; i < B.w.N; i++) if (B.w.height[i] > f + g) sb.push(B.w.height[i]);
    cut.push(`f=${f}: ${sa.length}/${sb.length}${sa.length === sb.length && sa.length <= 6000 && (rotationOf(sa, sb) >= 0 || rotationOf(sr, sb) >= 0) ? ' same' : ''}`);
  }
  console.log(`  crossings of A above f / of B above f+${g} (same = equal as cyclic words after adding ${g}): ${cut.join(', ')}`);
  for (const mode of ['height', 'type entry exit height'] as const) {
    const symOf = (w: Walk, i: number): number => (mode === 'height' ? w.height[i] : ((w.type[i] * 6 + w.entry[i]) * 6 + w.exit[i]) * 16 + w.height[i]);
    const bStr = Array.from(B.w.height).join('');
    let line = '';
    for (const [dir, wa] of [['same way', A.w], ['reversed', A.r]] as const) {
      const a = Array.from({ length: wa.N }, (_, i) => symOf(wa, i));
      const res = morphism(a, bStr);
      line += ` ${dir}: ${res.found ? `FOUND (longest image ${Math.max(...[...res.found.values()].map((x) => x.length))} of ${bStr.length}) ${[...res.found].map(([k, v]) => `${mode === 'height' ? k : `${T[Math.floor(k / 576)]}${Math.floor(k / 96) % 6}${Math.floor(k / 16) % 6}h${k % 16}`}->${v}`).join(' ')}`.slice(0, 300) : `none${res.capped ? ' (search capped)' : ''}, longest run of A read before a contradiction ${res.best} of ${a.length}`};`;
    }
    console.log(`  letter-to-word map from A's symbols (${mode}; ${new Set(Array.from({ length: A.w.N }, (_, i) => symOf(A.w, i))).size} symbols) onto B's heights:${line}`);
  }
  // acceptor states shared
  const SA = acc.get(A.name)!, SB = acc.get(B.name)!;
  console.log(`  acceptor states of B by level also in A at the same level: ${SB.map((s, m) => `${m < SA.length ? [...s].filter((x) => SA[m].has(x)).length : 0}/${s.size}`).join(' ')}`);
  // kept visits and stretches
  for (let m = A.level - 1; m >= 0; m--) {
    const sb = stretches(B.w, m + g);
    let done = false;
    for (const [dir, wa] of [['same way', A.w], ['reversed', A.r]] as const) {
      const sa = stretches(wa, m);
      if (sa.sid.length > 6000) continue;
      const r = rotationOf(sa.sid, sb.sid);
      if (r < 0) continue;
      done = true;
      const K = sa.sid.length;
      const bs = cyc(sb.start, r);
      const img = new Map<string, Set<string>>();
      const imgs = new Set<string>();
      let lenA = 0, lenB = 0;
      for (let q = 0; q < K; q++) {
        const a = word(wa, sa.start[q], sa.start[(q + 1) % K], 0);
        const b = word(B.w, bs[q], bs[(q + 1) % K], 0);
        (img.get(a) ?? img.set(a, new Set()).get(a)!).add(b);
        imgs.add(b);
        lenA += a.length || wa.N; lenB += b.length || B.w.N;
      }
      let pairsN = 0, worst = 0;
      for (const s of img.values()) { pairsN += s.size; worst = Math.max(worst, s.size); }
      console.log(`  A level ${m} / B level ${m + g}: kept visits agree (${K}, ${dir}); A stretches ${img.size} distinct, B stretches ${imgs.size} distinct, pairs ${pairsN}, most images of one A stretch ${worst}${pairsN === img.size ? '  => B stretch is a function of A stretch' : ''}`);
      if (pairsN === img.size && img.size <= 12) for (const [a, s] of img) console.log(`      ${a.length > 60 ? `${a.slice(0, 60)}...(${a.length})` : a} -> ${[...s][0].length > 100 ? `${[...s][0].slice(0, 100)}...(${[...s][0].length})` : [...s][0]}`);
      break;
    }
    if (!done) {
      const sa = stretches(A.w, m);
      console.log(`  A level ${m} / B level ${m + g}: kept visits differ (${sa.sid.length} against ${sb.sid.length})`);
    }
  }
}
console.log(`\nrss ${(process.memoryUsage().rss / 1e6).toFixed(0)} MB, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
