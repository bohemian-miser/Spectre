/**
 * Is a harmonic, below the floor, its parent run through a fixed rewrite
 * keyed on the supertile tree?
 *
 * For a harmonic B of A (the Foundations page's pairs) and a level j below
 * the floor, A's kept visits at level j are cut into segments, one per visit
 * of A's level-(j + 1) reading (`runs`), and B's at level j + 2 by its
 * level-(j + 3) reading. Above the floor those readings are equal, so the
 * segments are lined up exactly (rotation and direction);
 * then each A run, keyed on its parent's token, the parents either side and
 * its own tokens, is paired with the B run in the same position. A key that
 * meets two different B runs is a conflict. The table is built from the
 * harmonics up to `train` and used to predict, run by run, B's level-(j + 2)
 * reading of every harmonic above it; a prediction is exact when every run
 * is in the table and the joined runs are B's reading token for token.
 *
 * Usage: rewrite.ts <rule> <combo> <levels> <floor> [train level] [--table out.json]
 */
import { writeFileSync } from 'node:fs';
import { leafOrder } from '../src/core';
import { buildShapes, cancelCyclic, closingGroups, foundations, readVisits, tokenString, type LevelVisits } from '../src/pages/foundations/foundations';

const args = process.argv.slice(2).filter((a) => a !== '--');
const tAt = args.indexOf('--table');
const tableOut = tAt >= 0 ? args.splice(tAt, 2)[1] : null;
const [rule, combo, levelsArg, floorArg, trainArg] = args;
const L = Number(levelsArg), FLOOR = Number(floorArg);
const TRAIN = Number(trainArg ?? L - 1);
const subset = [...rule].map(Number);
const TYPES = leafOrder('hex') as readonly string[];

const cs = buildShapes(subset, combo, 1);
for (let n = 2; n <= L; n++) cs.extend(n);
const f = foundations(cs, { floor: FLOOR, upTo: L });
console.log(`routes at level ${FLOOR}: ` + TYPES.map((t) => `${t} ${cs.levels[FLOOR][t].routes()}`).join(', ') + `; at level ${FLOOR + 2}: ` + TYPES.map((t) => `${t} ${cs.levels[FLOOR + 2][t].routes()}`).join(', '));
const places = closingGroups(cs, L);
const repOf = (id: number) => places[f.closings[id].places[0]].rep;

/** A segment: its parent's token, the routes its parent's raw visits take through it (in order, each as entry crossing * 4096 + exit crossing, in the direction read), and its tokens. */
interface Run { parent: number; arcs: number[]; toks: number[]; ids: number[]; rel: string[]; common?: string; rim?: string }

/**
 * Kept visits at level j cut into runs by parent address, the parent's token
 * from level j + 1. The parents' sequence, cancelled, is the level-(j + 1)
 * reading; each kept parent visit takes the runs from it up to the next kept
 * one (its excursions across a seam and back), so the segments line up with
 * the cancelled reading one for one. Cyclic: the runs after the last kept
 * parent and before the first go with the last.
 */
function runs(v: (LevelVisits | null)[], j: number, u: number): Run[] | null {
  const lv = v[j], up = v[u];
  const scale = 8 ** (u - j);
  if (!lv || !up) return null;
  const tokOf = new Map<number, number>();
  for (let i = 0; i < up.rawIds.length; i++) tokOf.set(up.rawIds[i], up.rawToks[i]);
  const ancestor = (i: number): number => {
    let r = i;
    for (let m = j; m < u; m++) r = v[m]!.rawParents[r];
    return r;
  };
  const rs: { pid: number; arcs: number[]; toks: number[]; ids: number[] }[] = [];
  for (const i of lv.kept) {
    const pid = Math.floor(lv.rawIds[i] / scale);
    const r = ancestor(i);
    const k = up.rawPlaces[r];
    const arc = k * 4096 + cs.levels[u][TYPES[up.rawTypes[r]]].mate(k);
    const last = rs[rs.length - 1];
    if (last && last.pid === pid) {
      last.toks.push(lv.rawToks[i]);
      last.ids.push(lv.rawIds[i]);
      if (last.arcs[last.arcs.length - 1] !== arc) last.arcs.push(arc);
    } else rs.push({ pid, arcs: [arc], toks: [lv.rawToks[i]], ids: [lv.rawIds[i]] });
  }
  if (rs.length > 1 && rs[0].pid === rs[rs.length - 1].pid) {
    const tail = rs.pop()!;
    rs[0].toks = [...tail.toks, ...rs[0].toks];
    rs[0].arcs = [...tail.arcs, ...rs[0].arcs];
    rs[0].ids = [...tail.ids, ...rs[0].ids];
  }
  const keep = cancelCyclic(rs.map((r) => r.pid));
  const n = rs.length, k = keep.length;
  const out: Run[] = [];
  for (let t = 0; t < k; t++) {
    const from = keep[t], to = t + 1 < k ? keep[t + 1] : keep[0] + n;
    const toks: number[] = [], arcs: number[] = [], ids: number[] = [];
    for (let q = from; q < to; q++) {
      toks.push(...rs[q % n].toks);
      ids.push(...rs[q % n].ids);
      if (rs[q % n].pid === rs[from].pid) arcs.push(...rs[q % n].arcs);
    }
    // a place named inside the segment: its slots below the floor, after its floor ancestor's token when that is not the segment's own
    const own = rs[from].pid;
    const rel = ids.map((x) => {
      const pid = Math.floor(x / scale);
      return `${pid === own ? '' : tokOf.get(pid) + '/'}${x % scale}`;
    });
    out.push({ parent: tokOf.get(rs[from].pid)!, arcs, toks, ids, rel });
  }
  return out;
}

/** Every (offset, reversed) with B's parents, rotated by offset and read the given way, equal to A's. */
function lineUps(a: number[], b: number[]): { off: number; rev: boolean }[] {
  const n = a.length;
  if (b.length !== n) return [];
  const out: { off: number; rev: boolean }[] = [];
  for (const rev of [false, true]) {
    const bb = rev ? [...b].reverse() : b;
    for (let off = 0; off < n; off++) {
      let ok = true;
      for (let i = 0; i < n && ok; i++) ok = a[i] === bb[(off + i) % n];
      if (ok) out.push({ off, rev });
    }
  }
  return out;
}

/** The key a segment's rewrite is looked up by: `full` its parent, the parents either side and its own tokens; `ctx` the three parents; `wide` five parents; `arc` the three parents and the routes A takes through its parent; `arc1` its parent and those routes; `arc2` those, the parents either side and A's routes through them where it leaves and enters; `arc2a` that and A's segment, each visit with its place named inside the segment. */
const KEY = (process.env.KEY ?? 'arc1') as 'full' | 'ctx' | 'wide' | 'arc' | 'arc1' | 'arc2' | 'arc2a';
/** What is looked up: B's tokens (default); with VALUE=arcs B's routes through its parent; `common` B's tokens at places the A segment visits too (the repeat crossings); `rim` B's tokens at places the A segment does not visit, each with its position in the segment. */
const VALUE = process.env.VALUE ?? 'toks';
const valueOf = (r: Run): string => (VALUE === 'arcs' ? r.parent + '|' + r.arcs.join(',') : VALUE === 'common' ? r.common! : VALUE === 'rim' ? r.rim! : r.toks.join(','));
const keyOf = (a: Run[], i: number): string => {
  const n = a.length;
  const at = (d: number) => a[(i + d + 2 * n) % n].parent;
  if (KEY === 'arc') return [at(-1), at(0), at(1)].join(',') + '|' + a[i].arcs.join(',');
  if (KEY === 'arc2') {
    const p = a[(i - 1 + n) % n], q = a[(i + 1) % n];
    return [p.parent, p.arcs[p.arcs.length - 1], at(0), q.parent, q.arcs[0]].join(',') + '|' + a[i].arcs.join(',');
  }
  if (KEY === 'arc2a') {
    const p = a[(i - 1 + n) % n], q = a[(i + 1) % n];
    return [p.parent, p.arcs[p.arcs.length - 1], at(0), q.parent, q.arcs[0]].join(',') + '|' + a[i].arcs.join(',') + '|' + a[i].rel.map((x, k) => x + '=' + a[i].toks[k]).join(',');
  }
  if (KEY === 'arc1') return at(0) + '|' + a[i].arcs.join(',');
  if (KEY === 'ctx') return [at(-1), at(0), at(1)].join(',');
  if (KEY === 'wide') return [at(-2), at(-1), at(0), at(1), at(2)].join(',');
  return [at(-1), at(0), at(1)].join(',') + '|' + a[i].toks.join(',');
};

interface Pair { b: number; a: number; bLevel: number; j: number; ra: Run[]; rb: Run[] }

const pairs: Pair[] = [];
const notLined: string[] = [];
const split: string[] = [];
const local: string[] = [];
for (const c of f.closings) {
  if (c.status !== 'harmonic') continue;
  const a = f.closings[c.of!];
  const va = readVisits(cs, repOf(a.id), 0), vb = readVisits(cs, repOf(c.id), 0);
  for (let j = FLOOR - 1; j >= 0; j--) {
    const ra = runs(va, j, FLOOR), rb = runs(vb, j + 2, FLOOR + 2);
    if (!ra || !rb) continue;
    const ups = lineUps(ra.map((r) => r.parent), rb.map((r) => r.parent));
    if (!ups.length) {
      notLined.push(`${c.length} <- ${a.length} level ${j}: parents ${ra.length} vs ${rb.length}`);
      continue;
    }
    const { off, rev } = ups[0];
    const n = rb.length;
    const order = rev ? [...rb].reverse() : rb;
    const lined = ra.map((_, i) => {
      const r = order[(off + i) % n];
      return rev ? { parent: r.parent, arcs: [...r.arcs].reverse().map((x) => (x % 4096) * 4096 + Math.floor(x / 4096)), toks: [...r.toks].reverse(), ids: [...r.ids].reverse(), rel: [...r.rel].reverse() } : r;
    });
    // places: a level-j supertile of A and a level-(j + 2) one of B with the same address are the same place
    const inA = new Set(ra.flatMap((r) => r.ids)), inB = new Set(lined.flatMap((r) => r.ids));
    const mark = (r: Run, other: Set<string>) => {
      r.common = r.toks.filter((_, q) => other.has(r.rel[q])).join(',');
      r.rim = r.toks.map((t, q) => (other.has(r.rel[q]) ? '' : `${q}:${t}`)).filter(Boolean).join(',');
    };
    // for the tables, shared or not is decided inside each segment: whether the A segment (or the B one) visits that place
    ra.forEach((r, i) => mark(r, new Set(lined[i].rel)));
    lined.forEach((r, i) => mark(r, new Set(ra[i].rel)));
    const visits = (rs: Run[], other: Set<number>) => rs.reduce((acc, r) => { r.ids.forEach((x) => (other.has(x) ? acc[0]++ : acc[1]++)); return acc; }, [0, 0]);
    const [ac, ao] = visits(ra, inB), [bc, bo] = visits(lined, inA);
    const onlyB = [...inB].filter((x) => !inA.has(x)).length, onlyA = [...inA].filter((x) => !inB.has(x)).length;
    {
      const loc = (rs: Run[], other: Run[]) => rs.reduce((acc, r, i) => { const o = new Set(other[i].rel); r.rel.forEach((x) => (o.has(x) ? acc[0]++ : acc[1]++)); return acc; }, [0, 0]);
      const [la, lao] = loc(ra, lined), [lb, lbo] = loc(lined, ra);
      local.push(`  ${c.length} <- ${a.length} level ${j}: inside each segment, visits to shared places ${la} -> ${lb} (repeat crossings ${lb - la >= 0 ? '+' : ''}${lb - la}), B's places not in A's segment ${lbo} visits, A's not in B's ${lao}`);
    }
    split.push(`  ${c.length} <- ${a.length} level ${j}: places A ${inA.size}, B ${inB.size}, shared ${inA.size - onlyA}, B only ${onlyB}, A only ${onlyA}; visits to shared places ${ac} -> ${bc} (repeat crossings ${bc - ac >= 0 ? '+' : ''}${bc - ac}), to B-only ${bo}, to A-only ${ao}; tokens ${ac + ao} -> ${bc + bo}`);
    pairs.push({ b: c.id, a: a.id, bLevel: c.level, j, ra, rb: lined });
  }
}

console.log('places, A at level j against B at j + 2, over the whole circuit:\n' + split.join('\n'));
console.log('the same inside each segment:\n' + local.join('\n'));

for (const j of [...new Set(pairs.map((p) => p.j))].sort((x, y) => y - x)) {
  const at = pairs.filter((p) => p.j === j);
  const table = new Map<string, Map<string, number>>();
  for (const p of at.filter((p) => p.bLevel <= TRAIN)) {
    p.ra.forEach((_, i) => {
      const k = keyOf(p.ra, i), v = valueOf(p.rb[i]);
      const m = table.get(k) ?? table.set(k, new Map()).get(k)!;
      m.set(v, (m.get(v) ?? 0) + 1);
    });
  }
  const runsSeen = [...table.values()].reduce((s, m) => s + [...m.values()].reduce((x, y) => x + y, 0), 0);
  const conflicted = [...table.values()].filter((m) => m.size > 1);
  const inConflict = conflicted.reduce((s, m) => s + [...m.values()].reduce((x, y) => x + y, 0), 0);
  console.log(`\nlevel ${j} (floor ${FLOOR}): ${at.length} pairs, trained on harmonics born at ${TRAIN} or below`);
  console.log(`  runs ${runsSeen}, keys ${table.size}, keys with more than one B run ${conflicted.length} (${inConflict} runs)`);
  for (const m of conflicted.slice(0, 5)) console.log('   conflict:', [...m.entries()].map(([v, c]) => `${VALUE === 'arcs' || VALUE === 'rim' ? v : v.split(',').map(Number).map(tokenString).join(' ')} ×${c}`).join(' | '));
  for (const p of at) {
    let hit = 0, miss = 0, wrong = 0, la = 0, lb = 0;
    p.ra.forEach((r, i) => {
      la += r.toks.length; lb += p.rb[i].toks.length;
      const m = table.get(keyOf(p.ra, i));
      if (!m) { miss++; return; }
      const best = [...m.entries()].sort((x, y) => y[1] - x[1])[0][0];
      if (best === valueOf(p.rb[i])) hit++; else wrong++;
    });
    const tag = p.bLevel <= TRAIN ? 'train' : 'test';
    console.log(`  ${f.closings[p.b].length} <- ${f.closings[p.a].length} [${tag}]: runs ${p.ra.length}, tokens ${la} -> ${lb} (×${(lb / la).toFixed(3)}), predicted ${hit}, wrong ${wrong}, unseen key ${miss}${!wrong && !miss ? ', exact' : ''}`);
  }
  if (tableOut) {
    const rows = [...table.entries()].map(([k, m]) => {
      const [ctx, toks] = k.split('|');
      return { parents: ctx.split(',').map(Number).map(tokenString), a: toks ? toks.split(',').map(Number).map(tokenString) : null, b: [...m.entries()].map(([v, c]) => ({ toks: VALUE === 'rim' ? v.split(',').filter(Boolean).map((x) => { const [q, t] = x.split(':'); return `${q}:${tokenString(Number(t))}`; }) : v.split(',').filter(Boolean).map(Number).map(tokenString), count: c })) };
    });
    writeFileSync(tableOut.replace('.json', `-level${j}.json`), JSON.stringify(rows, null, 1));
  }
}
if (notLined.length) console.log(`\nparents not lined up: ${notLined.length}\n  ` + notLined.slice(0, 10).join('\n  '));
