/**
 * Builds a candidate motion for the supertiles of one rule and combination
 * and appends one JSON row per level and type to a file.
 *
 *   vite-node src/pages/metaExplorer/isotopy/runner.ts -- <out.jsonl> <candidate> <rule> <combination> <firstLevel> <lastLevel> [type]
 *
 * <candidate> is `page`, `weights` or the name of a file in ./candidates/
 * that exports `build(c)`.
 */
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HEX_TYPES, type HexType } from '../../../core';
import type { MorphCluster } from '../cluster';
import { Borders } from '../borders';
import { SAMPLES } from './measure';
import { certify, meshThenWeights, pageMotion, type Motion } from './motion';
import { ownCluster } from './own';
import { quality } from './quality';

const TOL = 1e-9;

const sideXY = (c: MorphCluster, xy: Float64Array): Float64Array[] =>
  c.sides.map((side) => Float64Array.from(side.flatMap((v) => [xy[2 * v], xy[2 * v + 1]])));

/** Whether every point of `want` appears in `have`, in order. */
function passesThrough(have: Float64Array, want: Float64Array): boolean {
  let j = 0;
  for (let i = 0; i < want.length && j < have.length; i += 2) {
    while (j < have.length && Math.hypot(have[j] - want[i], have[j + 1] - want[i + 1]) > TOL) j += 2;
    if (j >= have.length) return false;
    j += 2;
  }
  return true;
}

/** Violations of the candidate contract (the brief's), as sentences; and the g found per knot. */
export function checkContract(c: MorphCluster, m: Motion): { violations: string[]; g: number[] } {
  const bad: string[] = [];
  const K = m.times.length;
  if (m.times[0] !== 0 || m.times[K - 1] !== 1) bad.push(`times run ${m.times[0]} to ${m.times[K - 1]}, not 0 to 1`);
  for (let k = 1; k < K; k++) if (!(m.times[k] > m.times[k - 1])) { bad.push(`times do not increase at knot ${k}`); break; }
  if (m.strands.length !== c.strands.length) bad.push(`${m.strands.length} strands, cluster has ${c.strands.length}`);
  if (m.loops.length !== c.loops.length) bad.push(`${m.loops.length} loops, cluster has ${c.loops.length}`);
  if (m.outline.length !== 6) bad.push(`${m.outline.length} outline sides`);
  const lists = [...m.strands.map((f, i) => ['strand', i, f] as const), ...m.loops.map((f, i) => ['loop', i, f] as const), ...m.outline.map((f, i) => ['side', i, f] as const)];
  for (const [what, i, f] of lists) {
    if (f.length !== K) { bad.push(`${what} ${i} has ${f.length} knots, times has ${K}`); continue; }
    for (let k = 1; k < K; k++) if (f[k].length !== f[0].length) { bad.push(`${what} ${i} has ${f[k].length / 2} points at knot ${k}, ${f[0].length / 2} at knot 0`); break; }
  }
  m.strands.forEach((f, i) => {
    if (f.length !== K) return;
    for (let k = 0; k < K; k++) {
      const s = f[k];
      const onOutline = (x: number, y: number): boolean => m.outline.some((side) => {
        const o = side[k];
        if (!o) return false;
        for (let j = 0; j < o.length; j += 2) if (Math.hypot(o[j] - x, o[j + 1] - y) <= TOL) return true;
        return false;
      });
      if (!onOutline(s[0], s[1]) || !onOutline(s[s.length - 2], s[s.length - 1])) { bad.push(`strand ${i} has an end off the outline at knot ${k}`); break; }
    }
    const src = c.strands[i];
    if (!src) return;
    if (!passesThrough(f[0], src.from)) bad.push(`strand ${i} at knot 0 misses points of its from`);
    if (!passesThrough(f[K - 1], src.to)) bad.push(`strand ${i} at the last knot misses points of its to`);
  });
  m.loops.forEach((f, i) => {
    for (let k = 0; k < f.length; k++) {
      const l = f[k], n = l.length;
      if (Math.hypot(l[0] - l[n - 2], l[1] - l[n - 1]) > TOL) { bad.push(`loop ${i} is not closed at knot ${k}`); break; }
    }
  });
  if (m.fade[K - 1] !== 0) bad.push(`fade is ${m.fade[K - 1]} at the last knot`);
  if (m.fade.length !== K) bad.push(`fade has ${m.fade.length} entries, times has ${K}`);
  // the outline is (1 - g)·from + g·to with one g per knot
  const from = sideXY(c, c.from), to = sideXY(c, c.to);
  const g: number[] = [];
  let worst = 0;
  for (let k = 0; k < K; k++) {
    let num = 0, den = 0;
    for (let J = 0; J < 6; J++) {
      const o = m.outline[J]?.[k];
      if (!o || o.length !== from[J].length) { num = NaN; break; }
      for (let i = 0; i < o.length; i++) { const d = to[J][i] - from[J][i]; num += (o[i] - from[J][i]) * d; den += d * d; }
    }
    const gk = den > 0 ? num / den : NaN;
    g.push(gk);
    let res = 0;
    for (let J = 0; J < 6; J++) {
      const o = m.outline[J]?.[k];
      if (!o || o.length !== from[J].length) { res = Infinity; break; }
      for (let i = 0; i < o.length; i++) res = Math.max(res, Math.abs(o[i] - (from[J][i] + gk * (to[J][i] - from[J][i]))));
    }
    if (!(res <= TOL)) worst = Math.max(worst, res);
  }
  if (worst > 0) bad.push(`outline is not (1 - g)·from + g·to for one g per knot: residual ${worst}`);
  return { violations: bad, g: g.map((x) => Math.round(x * 1e9) / 1e9) };
}

async function load(name: string): Promise<(c: MorphCluster) => Motion> {
  if (name === 'page') return pageMotion;
  if (name === 'weights') return meshThenWeights;
  const mod = (await import(/* @vite-ignore */ fileURLToPath(new URL(`./candidates/${name}.ts`, import.meta.url)))) as { build: (c: MorphCluster) => Motion };
  return mod.build;
}

async function main(): Promise<void> {
  const [out, candidate, rule, combo, first, last, only] = process.argv.slice(2).filter((a) => a !== '--');
  if (!out || !candidate || !rule || !combo || first === undefined || last === undefined) {
    console.error('usage: runner.ts -- <out.jsonl> <candidate> <rule> <combination> <firstLevel> <lastLevel> [type]');
    process.exit(2);
  }
  mkdirSync(dirname(out), { recursive: true });
  const build = await load(candidate);
  const borders = new Borders([...rule].map(Number), combo);
  const types: readonly HexType[] = only ? [only as HexType] : HEX_TYPES;
  for (let level = Number(first); level <= Number(last); level++) for (const type of types) {
    const c = ownCluster(borders, level, type, SAMPLES);
    const row: Record<string, unknown> = { candidate, rule, combo, level, type };
    const before = process.cpuUsage();
    let m: Motion | null = null;
    try { m = build(c); } catch (e) { row.error = e instanceof Error ? e.message : String(e); }
    const used = process.cpuUsage(before);
    row.cpuMs = Math.round((used.user + used.system) / 1000);
    if (m) {
      row.strands = m.strands.length; row.loops = m.loops.length;
      row.points = m.strands.reduce((s, f) => s + f[0].length / 2, 0);
      row.knots = m.times.length;
      const { violations, g } = checkContract(c, m);
      row.contract = violations; row.g = g;
      row.certify = certify(m).contact;
      Object.assign(row, quality(m));
    }
    appendFileSync(out, JSON.stringify(row) + '\n');
    console.log(candidate, rule, combo, level, type, row.error ?? (row.certify === null ? 'certified' : `contact ${JSON.stringify(row.certify)}`), `cpu ${row.cpuMs}ms`);
  }
}

await main();
