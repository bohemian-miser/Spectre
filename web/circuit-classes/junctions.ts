/**
 * Do a harmonic's defects sit at junctions whose vertex star is not the σ²
 * image of its parent's?
 *
 * The level-j supertiles of the hexagon family form an edge-to-edge tiling
 * by combinatorial hexagons, and the substitution tables (`core/transducer`)
 * cross any edge of any supertile at any level with no geometry. Corner c of
 * a supertile is the start of its edge c; the vertex star there is found by
 * crossing edges round the corner until the walk is back where it began.
 * A star's kind is the cyclic list of (type, slot, parent type, corner) of
 * the supertiles round it, read from a given one.
 *
 * For a harmonic B of A and each level j, A's kept visits at level j are
 * matched with B's at level j + 2: wholly where the readings agree (the
 * floor and above), and below the floor inside each segment (one per visit
 * of the floor's reading, as in `rewrite.ts`) by a longest common
 * subsequence of the two segments' tokens (one of them, where there are
 * several, so where a defect is placed is not canonical). Two consecutive A visits whose
 * matches are consecutive in B are a clean crossing; anything else in B
 * between two matched visits is a defect. For every clean crossing, both
 * ends of the edge crossed are compared (A's star at level j against B's at
 * j + 2, from the matched supertiles at the same corner). For every defect,
 * its junction is the corner shared by all B supertiles in it (the matched
 * one before, the ones put in, the matched one after), if there is one, and
 * it is compared with A's star at the same corner of the matched A
 * supertile before.
 *
 * Each circuit's own supertile is set in a fixed chain of ancestors above
 * it, so stars on its boundary see outside supertiles; a star whose walk
 * leaves the circuit's supertile is counted apart ("edge").
 *
 * Usage: junctions.ts <rule> <combo> <levels> <floor>
 */
import { buildShapes, cancelCyclic, closingGroups, foundations, readVisits, tokenString, type LevelVisits } from '../src/pages/foundations/foundations';
import { childType, neighbourOf, HEX_TYPES, type Address, type HexType, type Link } from '../src/core/transducer';
import { leafOrder } from '../src/core';

const args = process.argv.slice(2).filter((a) => a !== '--');
const [rule, combo, levelsArg, floorArg] = args;
const L = Number(levelsArg), FLOOR = Number(floorArg);
const subset = [...rule].map(Number);
const TYPES = leafOrder('hex') as readonly string[];

const cs = buildShapes(subset, combo, 1);
for (let n = 2; n <= L; n++) cs.extend(n);
const f = foundations(cs, { floor: FLOOR, upTo: L });
const places = closingGroups(cs, L);
const repOf = (id: number) => places[f.closings[id].places[0]].rep;

/** A fixed chain of ancestors above a type: at each step the first parent type and slot holding it. */
function chainAbove(t: HexType, levels: number): Link[] {
  const out: Link[] = [];
  let cur = t;
  for (let k = 0; k < levels; k++) {
    let found: Link | null = null;
    for (const p of HEX_TYPES) {
      for (let s = 0; s < 8 && !found; s++) if (childType(p, s) === cur) found = { slot: s, parent: p };
      if (found) break;
    }
    out.push(found!);
    cur = found!.parent;
  }
  return out;
}
const EMBED = 12;

/** The address of raw visit r at level m of a circuit read by `readVisits`, with its own supertile's chain above. */
function addressOf(v: (LevelVisits | null)[], top: HexType, m: number, r: number): Address {
  const n = v.length;
  const path: Link[] = [];
  let k = m, i = r;
  const leaf = TYPES[v[m]!.rawTypes[r]] as HexType;
  while (k < n) {
    const id = v[k]!.rawIds[i];
    const up = v[k]!.rawParents[i];
    const parent = k + 1 < n ? (TYPES[v[k + 1]!.rawTypes[up]] as HexType) : top;
    path.push({ slot: id % 8, parent });
    i = up; k++;
  }
  return { leaf, path: [...path, ...chainAbove(top, EMBED)] };
}

const keyOfAddr = (a: Address): string => a.leaf + ':' + a.path.map((l) => l.slot).join('.');

interface Star { kind: string; members: string[]; addrs: Address[]; edge: boolean }
const starCache = new Map<string, Star>();
/** The star at corner c of the supertile at a, read from it; `depth` is the circuit's own levels above a, to tell a walk leaving the circuit's supertile. */
function star(a: Address, c: number, depth: number): Star {
  const ck = keyOfAddr(a) + '#' + c;
  const hit = starCache.get(ck);
  if (hit) return hit;
  const items: string[] = [], members: string[] = [], addrs: Address[] = [];
  let cur = a, corner = c, edge = false;
  for (let step = 0; step < 16; step++) {
    items.push(`${cur.leaf}<${cur.path[0].slot}${cur.path[0].parent}@${corner}`);
    members.push(keyOfAddr(cur) + '#' + corner);
    addrs.push(cur);
    const nb = neighbourOf(cur, corner);
    if (!nb.ok) throw new Error('fell off the embedding');
    if (nb.level > depth) edge = true;
    cur = nb.address;
    corner = (nb.edge + 1) % 6;
    if (keyOfAddr(cur) === keyOfAddr(a) && corner === c) {
      const s = { kind: items.join(' '), members, addrs, edge };
      starCache.set(ck, s);
      return s;
    }
  }
  throw new Error(`star at ${keyOfAddr(a)} corner ${c} does not close in 16 steps`);
}

/**
 * The point's place in the layers above: for d = 1, 2, ... levels up, the
 * cyclic list of the star members' level-(j + d) ancestors round the point,
 * as tokens, a run of one ancestor written once. One ancestor is the point
 * inside a supertile, two on an edge between two, three or more a corner.
 */
function stack(st: Star, upTo: number): string[] {
  const out: string[] = [];
  for (let d = 1; d <= upTo; d++) {
    const seq: string[] = [];
    for (const a of st.addrs) {
      const l = a.path[d];
      const t = d === 0 ? a.leaf : a.path[d - 1].parent;
      const tok = `${t}<${l.slot}${l.parent}#${a.path.slice(d).map((x) => x.slot).join('.')}`;
      if (seq[seq.length - 1] !== tok) seq.push(tok);
    }
    while (seq.length > 1 && seq[0] === seq[seq.length - 1]) seq.pop();
    out.push(seq.map((x) => x.split('#')[0]).join(' ') + ` (${seq.length})`);
  }
  return out;
}
/** The first level up (1, 2, ...) at which two stacks differ, or 0 when they agree to `upTo`. */
const firstDiff = (x: string[], y: string[]): number => {
  for (let d = 0; d < x.length; d++) if (x[d] !== y[d]) return d + 1;
  return 0;
};

/** The edge of a crossed to reach b (its index), or -1 when they are not neighbours. */
function edgeTo(a: Address, b: Address): number {
  const kb = keyOfAddr(b);
  for (let e = 0; e < 6; e++) {
    const nb = neighbourOf(a, e);
    if (nb.ok && keyOfAddr(nb.address) === kb) return e;
  }
  return -1;
}

/** Kept visits at level j cut into segments under the kept visits at level u, as raw indices. */
function segments(v: (LevelVisits | null)[], j: number, u: number): { parentTok: number; idx: number[] }[] {
  const lv = v[j]!, up = v[u]!;
  const scale = 8 ** (u - j);
  const tokOf = new Map<number, number>();
  for (let i = 0; i < up.rawIds.length; i++) tokOf.set(up.rawIds[i], up.rawToks[i]);
  const rs: { pid: number; idx: number[] }[] = [];
  for (const i of lv.kept) {
    const pid = Math.floor(lv.rawIds[i] / scale);
    const last = rs[rs.length - 1];
    if (last && last.pid === pid) last.idx.push(i);
    else rs.push({ pid, idx: [i] });
  }
  if (rs.length > 1 && rs[0].pid === rs[rs.length - 1].pid) {
    const tail = rs.pop()!;
    rs[0].idx = [...tail.idx, ...rs[0].idx];
  }
  if (u === j) return rs.map((r) => ({ parentTok: tokOf.get(r.pid)!, idx: r.idx }));
  const keep = cancelCyclic(rs.map((r) => r.pid));
  const n = rs.length, k = keep.length;
  const out: { parentTok: number; idx: number[] }[] = [];
  for (let t = 0; t < k; t++) {
    const from = keep[t], to = t + 1 < k ? keep[t + 1] : keep[0] + n;
    const idx: number[] = [];
    for (let q = from; q < to; q++) idx.push(...rs[q % n].idx);
    out.push({ parentTok: tokOf.get(rs[from].pid)!, idx });
  }
  return out;
}

interface Tally { cleanStack: Map<number, number>; defectStack: Map<number, number>; clean: number; cleanMatch: number; cleanMismatch: number; cleanEdge: number; cleanEdgeIndexDiffers: number; defects: number; atJunction: number; notAtJunction: number; junctionMismatch: number; junctionMatch: number; junctionEdge: number; examples: string[] }
const tallies = new Map<number, Tally>();
const tallyOf = (j: number): Tally => tallies.get(j) ?? tallies.set(j, { cleanStack: new Map(), defectStack: new Map(), clean: 0, cleanMatch: 0, cleanMismatch: 0, cleanEdge: 0, cleanEdgeIndexDiffers: 0, defects: 0, atJunction: 0, notAtJunction: 0, junctionMismatch: 0, junctionMatch: 0, junctionEdge: 0, examples: [] }).get(j)!;

for (const c of f.closings) {
  if (c.status !== 'harmonic') continue;
  const a = f.closings[c.of!];
  const ra = repOf(a.id), rb = repOf(c.id);
  const va = readVisits(cs, ra, 0), vb = readVisits(cs, rb, 0);
  const nA = va.length;
  for (let j = a.level - 1; j >= 0; j--) {
    const u = Math.max(j, FLOOR);
    if (u >= va.length || u + 2 >= vb.length) continue; // the floor is above A's top: nothing to line up by
    const sa = segments(va, j, u), sb = segments(vb, j + 2, u + 2);
    // line the segments up by their parents' tokens (exact, any rotation and direction)
    const pa = sa.map((s) => s.parentTok), pb = sb.map((s) => s.parentTok);
    if (pa.length !== pb.length) { tallyOf(j).examples.push(`${c.length} <- ${a.length}: segments ${pa.length} vs ${pb.length}`); continue; }
    let lined: { off: number; rev: boolean } | null = null;
    for (const rev of [false, true]) {
      const bb = rev ? [...pb].reverse() : pb;
      for (let off = 0; off < bb.length && !lined; off++) {
        let ok = true;
        for (let i = 0; i < pa.length && ok; i++) ok = pa[i] === bb[(off + i) % bb.length];
        if (ok) lined = { off, rev };
      }
      if (lined) break;
    }
    if (!lined) { tallyOf(j).examples.push(`${c.length} <- ${a.length}: segments not lined up`); continue; }
    const n = sb.length;
    const order = lined.rev ? [...sb].reverse().map((s) => ({ ...s, idx: [...s.idx].reverse() })) : sb;
    // A's visits in order, each with its matched B visit (or null), and B's visits in order with positions
    const aSeq: number[] = [], aMatch: (number | null)[] = [], bSeq: number[] = [];
    const tokA = va[j]!.rawToks, tokB = vb[j + 2]!.rawToks;
    sa.forEach((s, i) => {
      const t = order[(lined!.off + i) % n];
      const x = s.idx, y = t.idx;
      // match inside the segment by a longest common subsequence of tokens
      const W = y.length + 1;
      const D = new Uint16Array((x.length + 1) * W);
      for (let r = x.length - 1; r >= 0; r--)
        for (let q = y.length - 1; q >= 0; q--)
          D[r * W + q] = tokA[x[r]] === tokB[y[q]] ? D[(r + 1) * W + q + 1] + 1 : Math.max(D[(r + 1) * W + q], D[r * W + q + 1]);
      const m: (number | null)[] = new Array(x.length).fill(null);
      for (let r = 0, q = 0; r < x.length && q < y.length; ) {
        if (tokA[x[r]] === tokB[y[q]]) { m[r] = q; r++; q++; }
        else if (D[(r + 1) * W + q] >= D[r * W + q + 1]) r++;
        else q++;
      }
      const base = bSeq.length;
      bSeq.push(...y);
      x.forEach((xi, k) => {
        aSeq.push(xi);
        aMatch.push(m[k] === null ? null : base + m[k]!);
      });
    });
    const T = tallyOf(j);
    const addrA = (i: number) => addressOf(va, ra.type as HexType, j, aSeq[i]);
    const addrB = (pos: number) => addressOf(vb, rb.type as HexType, j + 2, bSeq[pos]);
    const depthA = nA - j, depthB = vb.length - (j + 2);
    const N = aSeq.length, M = bSeq.length;
    // matched A positions in order
    const matched = [...aSeq.keys()].filter((i) => aMatch[i] !== null);
    for (let t = 0; t < matched.length; t++) {
      const i = matched[t], i2 = matched[(t + 1) % matched.length];
      const bi = aMatch[i]!, bi2 = aMatch[i2]!;
      const aGap = (i2 - i + N) % N, bGap = (bi2 - bi + M) % M;
      const xa = addrA(i), xb = addrB(bi);
      if (aGap === 1 && bGap === 1) {
        // a clean crossing: compare both ends of the edge crossed
        const ea = edgeTo(xa, addrA(i2)), eb = edgeTo(xb, addrB(bi2));
        if (ea < 0 || eb < 0) continue;
        T.clean++;
        if (ea !== eb) T.cleanEdgeIndexDiffers++;
        for (const k of [ea, (ea + 1) % 6]) {
          const kb = k === ea ? eb : (eb + 1) % 6;
          const s1 = star(xa, k, depthA), s2 = star(xb, kb, depthB);
          const up = Math.min(depthA - 1, 4);
          const fd = firstDiff(stack(s1, up), stack(s2, up));
          if (!s1.edge && !s2.edge) T.cleanStack.set(fd, (T.cleanStack.get(fd) ?? 0) + 1);
          if (s1.edge || s2.edge) T.cleanEdge++;
          else if (s1.kind === s2.kind) T.cleanMatch++;
          else T.cleanMismatch++;
        }
        continue;
      }
      // a defect: B's visits from bi to bi2
      T.defects++;
      const window: Address[] = [];
      for (let p = 0; p <= bGap; p++) window.push(addrB((bi + p) % M));
      let shared: number | null = null;
      for (let k = 0; k < 6 && shared === null; k++) {
        const s = star(xb, k, depthB);
        const ids = new Set(s.members.map((m) => m.split('#')[0]));
        if (window.every((w) => ids.has(keyOfAddr(w)))) shared = k;
      }
      if (shared === null) {
        T.notAtJunction++;
        if (T.examples.length < 6) T.examples.push(`no shared corner: ${c.length}<-${a.length} level ${j}, B window ${window.map((w) => `${w.leaf}<${w.path[0].slot}${w.path[0].parent}`).join(" ")} (${bGap + 1} visits)`);
        continue;
      }
      T.atJunction++;
      const sB = star(xb, shared, depthB), sA = star(xa, shared, depthA);
      {
        const up = Math.min(depthA - 1, 4);
        const fd = sA.kind === sB.kind ? firstDiff(stack(sA, up), stack(sB, up)) : -1;
        if (!sA.edge && !sB.edge) T.defectStack.set(fd, (T.defectStack.get(fd) ?? 0) + 1);
      }
      if (sA.edge || sB.edge) T.junctionEdge++;
      else if (sA.kind === sB.kind) {
        T.junctionMatch++;
        if (T.examples.length < 12) T.examples.push(`defect at a matching star: ${c.length}<-${a.length} level ${j}: ${sB.kind}`);
      } else T.junctionMismatch++;
    }
  }
}

console.log(`# ${rule} / ${combo}, built to ${L}, floor ${FLOOR}: defects and vertex stars\n`);
for (const [j, T] of [...tallies.entries()].sort((x, y) => y[0] - x[0])) {
  console.log(`level ${j}: clean crossings ${T.clean} (edge index differs in ${T.cleanEdgeIndexDiffers}); their ends: stars match ${T.cleanMatch}, differ ${T.cleanMismatch}, at the circuit's edge ${T.cleanEdge}`);
  console.log(`  defects ${T.defects}: at a junction ${T.atJunction} (stars differ ${T.junctionMismatch}, match ${T.junctionMatch}, at the edge ${T.junctionEdge}), no shared corner ${T.notAtJunction}`);
  const fmt = (m: Map<number, number>) => [...m.entries()].sort((x, y) => x[0] - y[0]).map(([d, c]) => `${d === 0 ? 'agree' : d < 0 ? 'star differs' : `differ ${d} up`} ${c}`).join(', ');
  console.log(`  stacks above, clean crossing ends: ${fmt(T.cleanStack)}`);
  console.log(`  stacks above, defects at a junction: ${fmt(T.defectStack)}`);
  for (const e of T.examples.slice(0, 4)) console.log('   ', e.slice(0, 220));
}
