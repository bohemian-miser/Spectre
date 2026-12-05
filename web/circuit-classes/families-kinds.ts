/**
 * The kind of every family of a rule's combinations: the ring form
 * (`ringForm`) of its foundational circuit's turn word, and the templates of
 * its breakdown (`templatesOf`). Families of different combinations with one
 * ring form are one kind of circuit. Writes
 * `public/data/families/hex-<rule>-kinds.json` (`KindsData` in
 * `src/pages/families/kinds.ts`), read by the Families page.
 *
 * Each combination is built (`buildShapes`) to the highest level a family
 * of it first closes at; each family's circuit is the place the Foundations
 * data names (`found`), and its word is read off the build (`wordCodes`):
 * per tile, the turn from the edge it enters by to the edge it leaves by.
 * A ring past `WORD_CAP` tiles keeps a hash of its ring form, not the
 * word; one past `CAP` is not cut into templates either.
 *
 * As a check, every family whose combination has no other circuit of its
 * tiles up to the levels classified is looked up in the Breakdowns index
 * (`public/data/breakdowns/hex-<rule>.json`, found by another walk): where
 * the index has a word for it, the ring forms must agree.
 *
 *   node node_modules/.bin/vite-node circuit-classes/families-kinds.ts -- 023468
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DEPTH, packWord, unpackWord, type BreakdownData } from '../src/pages/breakdowns/data';
import { ringForm, symmetryOf, templatesOf } from '../src/pages/breakdowns/template';
import { comboCount, combosOf } from '../src/pages/foundations/liveAnalysis';
import { buildShapes, closingGroups, wordCodes } from '../src/pages/foundations/foundations';
import type { PageCombo } from '../src/pages/foundations/pageData';
import { turnLetters, type Kind, type KindsData } from '../src/pages/families/kinds';
import { DRAWINGS, drawings, leastRotation, repeatOf } from '../src/pages/repeats/word';

/** Rings longer than this are not cut; the Breakdowns index stops at the same length. */
const CAP = 25000;
/** Rings longer than this keep a hash of their ring form, not the word, and are drawn from a build. */
const WORD_CAP = 5000;

/** Two 32-bit hashes of a string, as hex. */
function hashOf(s: string): string {
  let a = 0x811c9dc5, b = 5381;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = (Math.imul(b, 33) + c) >>> 0;
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}

const [rule] = process.argv.slice(2).filter((a) => a !== '--');
if (!rule) throw new Error('give the rule');
const subset = [...rule].map(Number);
const dir = resolve(__dirname, `../public/data/foundations/hex-${rule}`);
const index: BreakdownData = JSON.parse(readFileSync(resolve(__dirname, `../public/data/breakdowns/hex-${rule}.json`), 'utf8'));

const kinds: Kind[] = [];
const byKey = new Map<string, number>();
const templates: string[] = [];
const templateIds = new Map<string, number>();
const templateId = (t: string): number => {
  let i = templateIds.get(t);
  if (i === undefined) templateIds.set(t, (i = templates.length)), templates.push(t);
  return i;
};
const combos: Record<string, [number, number][]> = {};
let checked = 0, agreed = 0;
const disagree: string[] = [];
const t0 = Date.now();

const all = combosOf(rule);
if (all.length !== comboCount(rule)) throw new Error('combinations miscounted');
for (const combo of all) {
  const t = Date.now();
  const d: PageCombo = JSON.parse(readFileSync(resolve(dir, `${combo}.json`), 'utf8'));
  const top = Math.max(...d.found.map((f) => f[1]));
  const cs = buildShapes(subset, combo, top);
  const groups = closingGroups(cs);
  const tilesSeen = new Map<number, number>();
  for (const n of [...d.found.map((f) => f[2]), ...d.harm.map((h) => h[2])]) tilesSeen.set(n, (tilesSeen.get(n) ?? 0) + 1);
  const indexed = index.circuits.filter((c) => c.c === combo);
  combos[combo] = d.found.map(([id, level, length, families, , , , place]) => {
    const g = groups[place];
    if (!g || g.level !== level || g.length !== length || g.family !== families.split(' ')[0]) throw new Error(`${combo}: place ${place} is not circuit ${id}`);
    const ring = ringForm(turnLetters(wordCodes(cs, g.rep)));
    const short = ring.length <= CAP;
    const key = short ? ring : `${ring.length}:${hashOf(ring)}`;
    let at = byKey.get(key);
    if (at === undefined) {
      const k = repeatOf(ring);
      let kind: Kind;
      if (short) {
        const s = symmetryOf(ring);
        kind = {
          n: ring.length, k, s: s.same.reduce((m, x) => m | (1 << DRAWINGS.indexOf(x)), 0),
          ...(s.near && { d: [s.near.slices, s.near.differs] as [number, number] }),
          ...(ring.length <= WORD_CAP ? { w: packWord(ring.slice(0, ring.length / k)) } : { h: hashOf(ring) }),
          t: templatesOf(ring, DEPTH).map(templateId),
        };
      } else {
        const least = (w: string): string => { const i = leastRotation(w); return w.slice(i) + w.slice(0, i); };
        const [fwd, ...others] = drawings(ring).map(least);
        kind = { n: ring.length, k, s: others.reduce((m, x, i) => (x === fwd ? m | (1 << (i + 1)) : m), 0), h: hashOf(ring) };
      }
      byKey.set(key, (at = kinds.length));
      kinds.push(kind);
    }
    // the check against the Breakdowns index
    const twin = indexed.filter((c) => c.n === length);
    if (tilesSeen.get(length) === 1 && twin.length === 1 && twin[0].w !== undefined) {
      checked++;
      if (unpackWord(twin[0].w, length / twin[0].k).repeat(twin[0].k) === ring) agreed++;
      else disagree.push(`${combo}/${id} (${length} tiles)`);
    }
    return [id, at];
  });
  console.log(`${combo} ${d.found.length} families to level ${top}, ${((Date.now() - t) / 1000).toFixed(1)} s`);
}

console.log(`checked against the Breakdowns index: ${agreed} of ${checked} agree${disagree.length ? `; differ: ${disagree.join(', ')}` : ''}`);
if (disagree.length) process.exit(1);
const data: KindsData = { rule, cap: CAP, wordCap: WORD_CAP, templates, kinds, combos };
const out = resolve(__dirname, `../public/data/families/hex-${rule}-kinds.json`);
mkdirSync(resolve(out, '..'), { recursive: true });
writeFileSync(out, JSON.stringify(data));
console.log(`${kinds.length} kinds over ${Object.values(combos).reduce((a, l) => a + l.length, 0)} families, ${templates.length} templates, ${(JSON.stringify(data).length / 1024).toFixed(0)} kB, ${((Date.now() - t0) / 60000).toFixed(1)} min`);
