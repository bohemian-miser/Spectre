/**
 * The Circuits gallery's data: for each attractor with circuits, one
 * representative combination's gallery (`pages/circuitsGallery/gallery.ts`):
 * its circuit classes in inventory order, its one-offs before the cycle,
 * their reduced-metatile forms and drawings of every class at its first
 * level and one period up.
 *
 *   node node_modules/.bin/vite-node circuit-classes/circuits-gallery.ts
 *
 * Reads `public/data/attractors/index.json`, `inventory.json` and the
 * packed records of 01234568; writes
 * `public/data/circuits-gallery/gallery.json`. The representative is a
 * harmonic combination of HARMONICS.md when the attractor has one, else
 * the combination with the least L0 (smallest rule, then least digits).
 * Checks each gallery's classes against the inventory's, and reports how
 * many differently shaped circuits of the renormalisation share each
 * drawn count (up to turning and mirroring).
 */
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { resolve } from 'node:path';
import { drawShapes, galleryOf, nearShapes, withRefs, type ComboGallery } from '../src/pages/circuitsGallery/gallery';
import { shapeGroups } from '../src/pages/circuitsGallery/groups';
import type { AttractorIndex, Inventory } from '../src/pages/attractors/data';
import { turnLetters } from '../src/pages/families/kinds';

const here = import.meta.dirname ?? __dirname;
const dir = resolve(here, '../public/data/attractors');
const index = JSON.parse(readFileSync(resolve(dir, 'index.json'), 'utf8')) as AttractorIndex;
const inventory = JSON.parse(readFileSync(resolve(dir, 'inventory.json'), 'utf8')) as Inventory[];

/** Combinations whose harmonics HARMONICS.md follows. */
const HARMONIC = ['023468.000000000', '023468.000100000', '023468.110000001'];
const MAX_LEVEL = Number(process.env.MAX_LEVEL ?? 10);

// least L0 per attractor, over every rule
const best = new Map<number, { rule: string; combo: string; L0: number }>();
const consider = (n: number, rule: string, combo: string, L0: number): void => {
  const b = best.get(n);
  if (!b || L0 < b.L0 || (L0 === b.L0 && (rule.length < b.rule.length || (rule.length === b.rule.length && combo < b.combo)))) best.set(n, { rule, combo, L0 });
};
const harmonicAt = new Map<number, string>();
for (const [rule, combos] of Object.entries(index.combos)) {
  for (const [combo, [n, L0]] of Object.entries(combos)) {
    if (n === null || L0 === null) continue;
    consider(n, rule, combo, L0);
  }
}
for (const h of HARMONIC) {
  const [rule, combo] = h.split('.'), n = index.combos[rule]?.[combo]?.[0];
  if (n !== null && n !== undefined && !harmonicAt.has(n)) harmonicAt.set(n, h);
}
for (const r of index.rules.filter((x) => x.packed)) {
  const sub = resolve(dir, r.rule);
  for (const f of readdirSync(sub).sort()) {
    const b = gunzipSync(readFileSync(resolve(sub, f)));
    const prefix = f.slice(0, 2), digits = r.counts.slice(2);
    for (let at = 0; at < b.length / 4; at++) {
      const n = b.readUInt16LE(4 * at);
      if (n === 65535) continue;
      let x = at, rest = '';
      for (let i = digits.length - 1; i >= 0; i--) { rest = String(x % digits[i]) + rest; x = Math.floor(x / digits[i]); }
      consider(n, r.rule, prefix + rest, b[4 * at + 2]);
    }
  }
}

/** A turn word up to turning, mirroring and reading backwards: the least rotation of it, read either way, and of its mirror image. */
function canonical(word: string): string {
  const mirror: Record<string, string> = { L: 'R', l: 'r', S: 'S', r: 'l', R: 'L' };
  const least = (w: string): string => { let m = w; for (let i = 1; i < w.length; i++) { const v = w.slice(i) + w.slice(0, i); if (v < m) m = v; } return m; };
  const m = [...word].map((c) => mirror[c]);
  return [word, [...m].reverse().join(''), m.join(''), [...word].reverse().join('')].map(least).sort()[0];
}

const out: { n: number; gallery: ComboGallery | null }[] = [];
for (const a of index.attractors) {
  const inv = inventory.find((x) => x.n === a.n)!;
  if (!inv.classes.length) { out.push({ n: a.n, gallery: null }); continue; }
  const pick = harmonicAt.get(a.n) ?? `${best.get(a.n)!.rule}.${best.get(a.n)!.combo}`;
  const [rule, combo] = pick.split('.');
  const t0 = Date.now();
  const g = galleryOf(rule, combo);
  if (g.id !== a.id) throw new Error(`${pick} falls into ${g.id}, not #${a.n}`);
  const mine = JSON.stringify(g.classes.map((c) => [c.step, c.kind, c.type, c.where]));
  const theirs = JSON.stringify(inv.classes.map((c) => [c.step, c.kind, c.type, c.where]));
  if (mine !== theirs) throw new Error(`#${a.n} ${pick}: classes differ from the inventory`);
  const shapes = withRefs(g, drawShapes(g, { maxLevel: MAX_LEVEL }));
  const near = nearShapes(shapes);
  const first = [...new Set(g.classes.map((c) => c.counts[0]))];
  const groups = shapeGroups(first, near);
  const unref = Object.keys(shapes).filter((n) => !shapes[n].ref);
  const missing = [...new Set(g.classes.flatMap((c) => c.counts.slice(0, 2)).concat(g.oneOffs.map((o) => o.tiles)))].filter((n) => !shapes[n]);
  // how many shapes share each drawn count, among circuits small enough to compare by word
  const { CircuitShapes } = await import('../src/pages/shapes/circuitShapes');
  const cs = new CircuitShapes('hex', [...rule].map(Number), [...combo].map((d) => parseInt(d, 36)), Math.min(MAX_LEVEL, Math.max(...Object.values(shapes).map((s) => s.level))), 1);
  const words = new Map<string, Set<string>>();
  for (const b of cs.born) {
    if (!shapes[String(b.length)] || b.length > 20000) continue;
    const w = canonical(turnLetters(cs.wordCodes(b)));
    (words.get(String(b.length)) ?? words.set(String(b.length), new Set()).get(String(b.length))!).add(w);
  }
  const several = [...words].filter(([, s]) => s.size > 1).map(([n, s]) => `${n}: ${s.size} shapes`);
  console.log(`#${a.n} ${pick}: ${new Set(groups.values()).size} shapes at the first level (${[...new Set(groups.values())].map((k) => first.filter((n) => groups.get(k === n ? n : n) === k).join('+')).join(', ')}), near ${near.map((x) => `${x[0]}~${x[1]} ${x[2]}`).join(' ')}; no circuit.html line for ${unref.join(' ') || 'none'}; ${g.classes.length} classes, ${g.oneOffs.length} one-offs, ${g.metatiles.length} metatiles, ${Object.keys(shapes).length} drawings${missing.length ? `, not drawn: ${missing.join(' ')}` : ''}; ${several.length ? several.join(', ') : 'one shape per count'}; ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  out.push({ n: a.n, gallery: { ...g, shapes, near } });
}
const target = resolve(here, '../public/data/circuits-gallery');
mkdirSync(target, { recursive: true });
writeFileSync(resolve(target, 'gallery.json'), JSON.stringify({ generated: new Date().toISOString().slice(0, 10), attractors: out }));
console.log(`${out.reduce((s, x) => s + (x.gallery?.classes.length ?? 0), 0)} classes`);
