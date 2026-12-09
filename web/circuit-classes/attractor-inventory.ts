/**
 * The circuits and line fates of every attractor (`attractor-index.ts`
 * lists them), for the Attractors page.
 *
 *   node node_modules/.bin/vite-node circuit-classes/attractor-inventory.ts
 *
 * Reads `public/data/attractors/index.json` and writes
 * `public/data/attractors/inventory.json`: per attractor, from the first
 * combination of each rule that falls into it,
 *
 *  - the circuit classes of one period (`catalogue.ts`): the step of the
 *    cycle they close on (closing between state k and state k + 1), kind,
 *    type, the edge or corner configuration, and per representative its
 *    counts at j = 0 to 5 and the count ratio over one period at j = 12;
 *  - every line of each cycle state with its fate (`fates.ts`) and whether
 *    the fates graph has a growing cycle, one without hops, and so whether
 *    the attractor has infinite strands (as `stability-index.ts`).
 *
 * The classes and fates depend on the cycle's states only; each
 * representative is checked to give the same ones.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { HEX_TYPES } from '../src/core';
import { attractorOf } from '../src/lib/hierarchy/attractor';
import { Borders } from '../src/lib/hierarchy/borders';
import { catalogue, classCount, verify } from '../src/lib/hierarchy/catalogue';
import { configName } from '../src/lib/hierarchy/corners';
import { DepokedLevels, forgetStacks } from '../src/lib/hierarchy/depoke';
import { Fates } from '../src/lib/hierarchy/fates';
import { NeighbourDependent, forgetCounts } from '../src/lib/hierarchy/tileCount';

const here = import.meta.dirname ?? __dirname;
const dir = resolve(here, '../public/data/attractors');
interface IndexAttractor { n: number; id: string; p: number; rules: Record<string, { first: string }> }
const index = JSON.parse(readFileSync(resolve(dir, 'index.json'), 'utf8')) as { attractors: IndexAttractor[] };

const CIRCLES = { corners: 'circles' } as const;

interface Rep {
  rule: string; combo: string; L0: number; phase: number;
  counts: (string[] | null)[]; ratio: (number | null)[]; recurrence: string[] | null; verify: string;
}

const out = index.attractors.map((a) => {
  let structure: string | null = null, fatesSig: string | null = null;
  let classes: { step: number; kind: string; type: string; where: string }[] = [];
  let lines: { state: number; type: string; from: [number, number]; to: [number, number]; fate: string; within?: number; growing?: boolean }[] = [];
  let cycles = { growing: false, hopFree: false };
  const reps: Rep[] = [];
  for (const [rule, { first: combo }] of Object.entries(a.rules)) {
    const r = [...rule].map(Number);
    const stack = new DepokedLevels(r, combo, CIRCLES);
    for (let l = 0; !stack.repeat(); l++) stack.state(l);
    const at = attractorOf(stack)!;
    if (at.id !== a.id) throw new Error(`${rule} ${combo} falls into ${at.id}, not ${a.id}`);
    const borders = new Borders(r, combo, { depoked: true, ...CIRCLES, stack });
    // which state of the fixed rotation a level has
    const stateOf = (L: number): number => (L + at.phase) % at.p;
    // fates
    const fates = Fates.of(borders)!;
    const ls: typeof lines = [];
    for (let k = 0; k < at.p; k++) {
      const L = at.L0 + ((k - stateOf(at.L0) + at.p) % at.p);
      const s = stack.state(L);
      for (const T of HEX_TYPES) {
        const b = s[T], o = [0];
        for (const m of b.perEdge) o.push(o[o.length - 1] + m);
        const end = (q: number): [number, number] => { const j = o.findIndex((x, i) => i < 6 && q >= x && q < o[i + 1]); return [j, q - o[j]]; };
        for (let q = 0; q < b.mate.length; q++) if (b.mate[q] > q) {
          const f = fates.fate(L, T, q);
          ls.push({ state: k, type: T, from: end(q), to: end(b.mate[q]), fate: f.kind, ...(f.kind === 'always' && { within: f.within }), ...(f.kind === 'depends' && { growing: f.growing }) });
        }
      }
    }
    const fs = JSON.stringify([ls, fates.cycles()]);
    if (fatesSig === null) { fatesSig = fs; lines = ls; cycles = fates.cycles(); }
    else if (fs !== fatesSig) throw new Error(`#${a.n}: ${rule} ${combo} gives other fates`);
    // circuits
    let rep: Rep = { rule, combo, L0: at.L0, phase: at.phase, counts: [], ratio: [], recurrence: null, verify: 'pass' };
    let cs: typeof classes = [];
    try {
      const cat = catalogue(borders)!;
      cs = cat.classes.map((c) => ({
        step: stateOf(c.first - 1), kind: c.kind, type: c.type,
        where: c.across ? `${c.type}.${c.across.edge}|${c.across.type}.${c.across.toEdge}` : c.round ? configName(c.round) : '',
      }));
      const J = 12;
      rep = {
        ...rep,
        counts: cat.classes.map((c) => Array.from({ length: 6 }, (_, j) => String(classCount(cat, c, j)))),
        ratio: cat.classes.map((c) => { const x = classCount(cat, c, J), y = classCount(cat, c, J + 1); return x === 0n ? null : Number((y * 1000000n) / x) / 1000000; }),
        recurrence: cat.recurrence.map(String),
        verify: verify(borders, cat, cat.start + Math.max(4, cat.recurrence.length) * cat.period) === null ? 'pass' : 'fail',
      };
      // the classes in the order of the cycle's states
      const order = cs.map((_, i) => i).sort((x, y) => cs[x].step - cs[y].step || x - y);
      cs = order.map((i) => cs[i]);
      rep = { ...rep, counts: order.map((i) => rep.counts[i]), ratio: order.map((i) => rep.ratio[i]) };
      const sig = JSON.stringify(cs);
      if (structure === null) { structure = sig; classes = cs; } else if (sig !== structure) throw new Error(`#${a.n}: ${rule} ${combo} gives other circuit classes`);
    } catch (e) {
      if (!(e instanceof NeighbourDependent)) throw e;
      rep = { ...rep, verify: 'neighbour' };
    }
    reps.push(rep);
    forgetStacks();
    forgetCounts();
  }
  const never = lines.some((l) => l.fate === 'never');
  const infinite = never || cycles.hopFree ? 'yes' : !cycles.growing ? 'no' : 'open';
  console.log(`#${a.n} p=${a.p}: ${classes.length} circuit classes, ${lines.length} lines (${['always', 'never', 'depends'].map((k) => `${k} ${lines.filter((l) => l.fate === k).length}`).join(', ')}), infinite ${infinite}; reps ${reps.map((r) => `${r.rule}·${r.combo} ${r.verify} ratio ${r.ratio.slice(0, 4).map((x) => x?.toFixed(3)).join('/')}`).join('; ')}`);
  return { n: a.n, id: a.id, classes, lines, cycles, infinite, reps };
});
writeFileSync(resolve(dir, 'inventory.json'), JSON.stringify(out));
console.log(`${out.reduce((s, a) => s + a.classes.length, 0)} circuit classes in ${out.length} attractors`);
