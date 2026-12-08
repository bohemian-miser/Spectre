/**
 * The numbers of docs/research/isotopy/ISOTOPY.md, as functions of a rule,
 * combination, level and type, so that the report writes them and the tests
 * recompute them.
 */
import type { HexType } from '../../../core';
import type { Borders } from '../borders';
import { depokeCluster } from '../depokeCluster';
import { Depoked } from '../depoked';
import { firstContact, turning } from './certificate';
import { hitsAmong, mixed, type Polyline } from './crossings';
import { buildIsotopy, loopsAt, strandsAt } from './isotopy';
import { ownCluster } from './own';

/** Segments per child line in every measurement. */
export const SAMPLES = 8;
/** The morph is sampled at t = k/STEPS. */
export const STEPS = 200;

const round = (x: number): number => Math.round(x * 1e4) / 1e4;

export interface CurrentRow {
  readonly what: 'current';
  readonly rule: string; readonly combo: string; readonly level: number; readonly type: HexType; readonly depoked: boolean;
  /** Lines through the supertile, and lines that fade. */
  readonly strands: number; readonly fading: number;
  /** How many of the sampled t have a crossing, and the first and last of them (−1 if none). */
  readonly times: number; readonly first: number; readonly last: number;
  /** The most crossings at one t: between two strands, between a strand and a fading line, between two fading lines, of a line with itself. */
  readonly strandStrand: number; readonly strandFading: number; readonly fadingFading: number; readonly self: number;
  /** Raw only: the exact time a point of a strand first lies on a strand, and whether it is its own; null if never. */
  readonly contact?: number | null; readonly own?: boolean;
}

interface Line { from: Float64Array; to: Float64Array; id: number }

/** The morph as the Meta Explorer draws it: every point from `from` to `to` in a straight line. */
export function currentRow(borders: Borders, level: number, type: HexType, depoked: boolean): CurrentRow {
  const rule = borders.rule.join(''), combo = borders.combo;
  const raw = ownCluster(borders, level, type, SAMPLES);
  let strands: Line[], fading: Line[];
  if (!depoked) {
    strands = raw.strands.map((s, i) => ({ from: s.from, to: s.to, id: i }));
    fading = raw.loops.map((s, i) => ({ from: s.from, to: s.to, id: strands.length + i }));
  } else {
    const d = new Depoked(borders.rule, combo);
    const source = d.source(level);
    const c = ownCluster(source, level, type, SAMPLES, d.spacing(level, type));
    const out = depokeCluster(c, d.above(level, type), { lines: raw, at: (t) => d.rawAt(level, t), mate: (t) => borders.state(level)[t].mate }, false, source.composition(level, type));
    // the pieces of one depoked line are one curve
    strands = out.strands.map((s) => ({ from: s.from, to: s.to, id: s.line }));
    fading = out.loops.map((s, i) => ({ from: s.from, to: s.to, id: 1e6 + i }));
  }
  let times = 0, first = -1, last = -1, strandStrand = 0, strandFading = 0, fadingFading = 0, self = 0;
  for (let k = 0; k <= STEPS; k++) {
    const t = k / STEPS;
    // a fading line is gone at t = 1
    const lines: Polyline[] = [...strands, ...(k < STEPS ? fading : [])].map((l) => ({ xy: mixed(l.from, l.to, t), id: l.id }));
    const hits = hitsAmong(lines), own = hitsAmong(lines, true).length;
    const ns = strands.length;
    const a = hits.filter((h) => h.a < ns && h.b < ns).length, b = hits.filter((h) => h.a >= ns && h.b >= ns).length;
    strandStrand = Math.max(strandStrand, a); fadingFading = Math.max(fadingFading, b); strandFading = Math.max(strandFading, hits.length - a - b); self = Math.max(self, own);
    if (hits.length + own) { times++; if (first < 0) first = t; last = t; }
  }
  const row = { what: 'current' as const, rule, combo, level, type, depoked, strands: strands.length, fading: fading.length, times, first, last, strandStrand, strandFading, fadingFading, self };
  if (depoked) return row;
  const c = firstContact(strands);
  return { ...row, contact: c ? round(c.t) : null, own: c ? c.line === c.onLine : false };
}

export interface IsotopyRow {
  readonly what: 'isotopy';
  readonly rule: string; readonly combo: string; readonly level: number; readonly type: HexType;
  readonly strands: number; readonly loops: number; readonly points: number;
  /** Straight pieces in all. */
  readonly pieces: number;
  /** When lines first touch if the mesh's picture goes straight to the metatile; null if never. */
  readonly straight: number | null;
  readonly vertices: number; readonly triangles: number;
  /** Crossings and self-crossings summed over the sampled t. */
  readonly crossings: number;
  /** The most any strand turns between two of its segments, in turns, in the children's picture and in the metatile. */
  readonly turnsFrom: number; readonly turnsTo: number;
}

export function isotopyRow(borders: Borders, level: number, type: HexType): IsotopyRow {
  const iso = buildIsotopy(ownCluster(borders, level, type, SAMPLES));
  let crossings = 0;
  for (let k = 0; k <= STEPS; k++) {
    const t = k / STEPS;
    const lines: Polyline[] = strandsAt(iso, t).map((xy, id) => ({ xy, id }));
    const l = loopsAt(iso, t);
    if (l.opacity > 0) l.lines.forEach((xy, i) => lines.push({ xy, id: iso.strands.length + i }));
    crossings += hitsAmong(lines).length + hitsAmong(lines, true).length;
  }
  let turnsFrom = 0, turnsTo = 0;
  for (const f of iso.strands) {
    const a = turning(f[0]), b = turning(f[f.length - 1]);
    if (a - b > turnsFrom - turnsTo) { turnsFrom = a; turnsTo = b; }
  }
  const s = iso.stats;
  return {
    what: 'isotopy', rule: borders.rule.join(''), combo: borders.combo, level, type,
    strands: s.strands, loops: s.loops, points: s.points, pieces: s.pieces, straight: s.straight === null ? null : round(s.straight),
    vertices: s.vertices, triangles: s.triangles, crossings, turnsFrom: round(turnsFrom), turnsTo: round(turnsTo),
  };
}
