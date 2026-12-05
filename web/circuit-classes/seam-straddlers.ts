/**
 * Circuits across infinite seams, and the strands that stay open along them,
 * for each combination of a rule.
 *
 * For each kind of infinite vertex star and each wall pair on a cycle of
 * infinite walls (`src/pages/seams/seamPatches.ts`), the level-`patch`
 * patch is walked (`straddle.ts`). Each closed walk through two pieces or
 * more straddles a wall; its tile word is looked up among the words of every
 * circuit born inside single supertiles up to level `words`, and through the
 * Foundations sweep's classification (`data/foundations/hex-<rule>/<combo>.json`)
 * named by its family: the foundational circuit at the root of its chain, or
 * the nugget.
 *
 * Along each star, the first `near` crossings of each wall from the star's
 * point are the same crossings at every level (the star is a fixed point).
 * For each level from 2 to `words`, the strands through them that are still
 * open in that level's star patch are counted, with the longest one's tiles.
 *
 *   node_modules/.bin/vite-node circuit-classes/seam-straddlers.ts -- <rule> <patch level> <word level> [combo,...|all] [out.json]
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { bornKey, closingGroups, closingKey, wordKey } from '../src/pages/foundations/foundations';
import { patchOfPair, patchOfStar, starKinds, wallPairs } from '../src/pages/seams/seamPatches';
import { piecesOf, walkKey, walkLength, walkPatch, type Patch } from '../src/pages/seams/straddle';
import { CircuitShapes } from '../src/pages/shapes/circuitShapes';

const [rule = '023468', patchArg = '5', wordsArg = '7', which = 'all', outArg] = process.argv.slice(2).filter((a) => a !== '--');
const subset = [...rule].map(Number);
const patchLevel = Number(patchArg);
const wordLevel = Number(wordsArg);
const NEAR = 12;
/** Walks up to this many tiles are keyed by their word as well as their place. */
const WORD_CAP = 200000;
const dataDir = `circuit-classes/data/foundations/hex-${rule}`;
const combos = which === 'all' ? readdirSync(dataDir).filter((f) => /^[0-9a-z]+\.json$/.test(f) && f !== 'index.json' && f.length === 14).map((f) => f.slice(0, -5)).sort() : which.split(',');
const out = outArg ?? `circuit-classes/data/seams/straddlers-${rule}.json`;

interface SweepClosing { id: number; place: number; level: number; length: number; status: string; nugget: boolean; root: number; families: string[] }

const stars = starKinds();
const walls = wallPairs();
const patches: { name: string; at: (n: number) => Patch; star: boolean; corner?: { ends: boolean[] } }[] = [
  ...stars.map((s) => ({
    name: `star ${s.name}`,
    at: (n: number) => patchOfStar(n, s.star),
    star: true,
    // whether each weld's row reaches the star's point at its end (edge ending at the corner) rather than its start
    corner: { ends: s.star.walls.map((w, i) => w.j === (s.star.corners[i].c + 5) % 6) },
  })),
  ...walls.map((p) => ({ name: `wall ${p.near}.${p.j}|${p.far}.${p.jj}`, at: (n: number) => patchOfPair(n, p), star: false })),
];

const results: Record<string, unknown>[] = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')).combos : [];
const done = new Set(results.map((r) => r.combo as string));

/** The status of the strand through each of the first NEAR crossings of each weld from the star's point. */
function nearStrands(cs: CircuitShapes, p: Patch, ends: boolean[]): { open: number; longest: number; strands: number } {
  const { closed, open } = walkPatch(cs, p);
  const status = new Map<string, { open: boolean; walk: number; len: number }>();
  const mark = (ws: readonly (readonly { piece: number; place: number }[])[], isOpen: boolean, base: number) =>
    ws.forEach((w, i) => {
      const len = walkLength(cs, p, w);
      for (const c of w) status.set(`${c.piece}/${c.place}`, { open: isOpen, walk: base + i, len });
    });
  mark(closed, false, 0);
  mark(open, true, closed.length);
  const openWalks = new Set<number>();
  let longest = 0;
  const all = new Set<number>();
  p.welds.forEach((w, i) => {
    const row = cs.border(p.level, p.pieces[w.a])[w.ea];
    const take = Math.min(NEAR, row.length);
    for (let q = 0; q < take; q++) {
      const place = ends[i] ? row[row.length - 1 - q] : row[q];
      // a crossing entered from the far side is the near crossing's partner; the near side's place names the strand
      const s = status.get(`${w.a}/${place}`) ?? findThrough(cs, p, w.a, place, status);
      if (!s) continue;
      all.add(s.walk);
      if (s.open) {
        openWalks.add(s.walk);
        longest = Math.max(longest, s.len);
      }
    }
  });
  return { open: openWalks.size, longest, strands: all.size };
}

/** A crossing is either entered or left by its strand; when left, its partner in the same piece was entered. */
function findThrough(cs: CircuitShapes, p: Patch, piece: number, place: number, status: Map<string, { open: boolean; walk: number; len: number }>) {
  const m = cs.levels[p.level][p.pieces[piece]].mate(place);
  return status.get(`${piece}/${m}`);
}

for (const combo of combos) {
  if (done.has(combo)) continue;
  const t0 = Date.now();
  const sweep = JSON.parse(readFileSync(`${dataDir}/${combo}.json`, 'utf8')) as { closings: SweepClosing[]; floor: number; levels: number };
  const byPlace = new Map(sweep.closings.map((c) => [c.place, c]));
  const byId = new Map(sweep.closings.map((c) => [c.id, c]));
  // The sweep's build (`buildShapes`) keeps one walk per type and place, so
  // of two words closing in one place only one is seen. Here the key also
  // holds the word, for walks up to WORD_CAP tiles.
  let shapes: CircuitShapes | null = null;
  const keyOf = (c: Parameters<typeof bornKey>[0]): string => (c.length <= WORD_CAP ? `${bornKey(c)}|${wordKey(shapes!, c)}` : bornKey(c));
  shapes = new CircuitShapes('hex', subset, [...combo].map((ch) => parseInt(ch, 36)), 0, 1, false, keyOf);
  shapes.extend(wordLevel);
  const cs: CircuitShapes = shapes;
  const groups = closingGroups(cs, wordLevel);
  // A place (`closingKey`: level, length, family, cycle of slots) can hold
  // different words in supertiles of different types, and the sweep names a
  // place by one copy's word. So every born walk is keyed, each word gets
  // the first place it closes in, and `own` says whether some place it
  // closes in is named by it.
  const groupOf = new Map(groups.map((g, i) => [g.key, i]));
  const repKey = groups.map((g) => wordKey(cs, g.rep));
  const firstPlace = new Map<string, number>();
  const own = new Set<string>(repKey);
  for (const c of cs.born) {
    if (c.level > wordLevel) continue;
    const i = groupOf.get(closingKey(c))!;
    const k = wordKey(cs, c);
    if (!firstPlace.has(k) || i < firstPlace.get(k)!) firstPlace.set(k, i);
  }
  /** The first place each place-naming word names: the sweep's circuits are listed by it (`place`). */
  const firstOfRep = new Map<string, number>();
  repKey.forEach((k, i) => {
    if (!firstOfRep.has(k)) firstOfRep.set(k, i);
  });
  let shared = 0;
  const merged: { word: string; length: number; level: number; place: number; readAs: number | null }[] = [];
  for (const [k, i] of firstPlace) {
    if (own.has(k)) continue;
    shared++;
    const c = byPlace.get(firstOfRep.get(repKey[i])!);
    merged.push({ word: k, length: groups[i].length, level: groups[i].level, place: i, readAs: c ? c.id : null });
  }
  const perPatch: Record<string, unknown>[] = [];
  for (const pt of patches) {
    const p = pt.at(patchLevel);
    const { closed, open } = walkPatch(cs, p);
    const words = new Map<string, { count: number; length: number; pieces: number[] }>();
    for (const w of closed) {
      const pcs = piecesOf(w);
      if (pcs.length < 2) continue;
      const k = walkKey(cs, p, w);
      const e = words.get(k);
      if (e) e.count++;
      else words.set(k, { count: 1, length: walkLength(cs, p, w), pieces: pcs });
    }
    const circuits = [...words].map(([k, v]) => {
      const place = firstPlace.get(k);
      // the sweep's circuit: the one named by this word, or, for a merged
      // word, the one named by the word its first place is read as
      const c = place === undefined ? undefined : byPlace.get(firstOfRep.get(own.has(k) ? k : repKey[place])!);
      const root = c ? byId.get(c.root) : undefined;
      return {
        length: v.length, count: v.count, pieces: v.pieces.map((i) => p.pieces[i]),
        born: place === undefined ? null : { place, level: groups[place].level, own: own.has(k) },
        closing: c ? { id: c.id, level: c.level, status: c.nugget ? 'nugget' : c.status } : null,
        family: root ? { root: root.id, level: root.level, length: root.length, kind: root.nugget ? 'nugget' : 'chain' } : null,
      };
    }).sort((a, b) => a.length - b.length);
    const entry: Record<string, unknown> = {
      patch: pt.name, level: patchLevel, straddling: circuits.length, copies: circuits.reduce((a, c) => a + c.count, 0),
      unborn: circuits.filter((c) => !c.born).length, openCrossing: open.length, circuits,
    };
    if (pt.star && pt.corner) {
      const near: Record<number, { open: number; longest: number; strands: number }> = {};
      for (let n = 2; n <= wordLevel; n++) near[n] = nearStrands(cs, pt.at(n), pt.corner.ends);
      entry.near = near;
    }
    perPatch.push(entry);
  }
  const unborn = perPatch.reduce((a, x) => a + (x.unborn as number), 0);
  const notOwn = perPatch.reduce((a, x) => a + (x.circuits as { born: { own: boolean } | null }[]).filter((c) => c.born && !c.born.own).length, 0);
  results.push({ combo, patchLevel, wordLevel, unborn, notOwn, wordsBorn: firstPlace.size, wordsNotNamed: shared, merged, patches: perPatch, seconds: (Date.now() - t0) / 1000 });
  console.log(`${combo}: ${perPatch.map((x) => `${x.patch} ${x.straddling}`).join('; ')}; unborn ${unborn}; straddlers whose word names no place ${notOwn}; born words naming no place ${shared} of ${firstPlace.size} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  writeFileSync(out, JSON.stringify({ rule, patchLevel, wordLevel, near: NEAR, combos: results }));
}
