/**
 * What the Spectra page shows, computed: run in `workers/spectra.worker.ts`.
 */
import { comboDigitsFromIndex, comboOptionCounts } from '../../core/strandGraph';
import { HEX_TYPES, type HexType } from '../../core/transducer';
import { buildSystem, flatten } from '../../core/tiles';
import { comboSpectrum, type ComboSpectrum } from '../../lib/spectra/circuitSpectrum';
import { intensityAt, intensityGrid, logSlope, radialProfile, type Points } from '../../lib/spectra/diffraction';
import { largestCircuit, measure, type Measured } from '../../lib/spectra/geometry';

/** The rules whose depoked metatiles repeat for every combination. */
export const SPECTRUM_RULES = ['15', '128', '258'] as const;

export function combosOf(rule: string): string[] {
  const counts = comboOptionCounts('hex', [...rule].map(Number));
  const total = counts.reduce((a, b) => a * b, 1);
  return Array.from({ length: total }, (_, i) => comboDigitsFromIndex(counts, i).join(''));
}

export interface SweepRow { readonly combo: string; readonly spectrum: ComboSpectrum | null }

export function sweep(rule: string): SweepRow[] {
  const digits = [...rule].map(Number);
  return combosOf(rule).map((combo) => ({ combo, spectrum: comboSpectrum(digits, combo) }));
}

/** Level-0 hexagons of each type in the drawn level-n Delta supertile. */
export function countedTypes(level: number): Record<HexType, number> {
  const out = Object.fromEntries(HEX_TYPES.map((T) => [T, 0])) as Record<HexType, number>;
  for (const t of flatten(buildSystem('hex', level).Delta)) out[t.type as HexType]++;
  return out;
}

/** One point per Spectre of the level-n Delta supertile: the image of the tile's own origin. */
export function tilingPoints(level: number): Points {
  const inst = flatten(buildSystem('spectre', level).Delta);
  const pts = new Float64Array(inst.length * 2);
  inst.forEach((t, i) => { pts[2 * i] = t.xform[2]; pts[2 * i + 1] = t.xform[5]; });
  return pts;
}

export interface PeakRow {
  readonly kx: number;
  readonly ky: number;
  /** I/N², at level − 2 and at the level; equal for a Bragg peak in the limit. */
  readonly before: number;
  readonly at: number;
}

export interface Diffraction {
  readonly level: number;
  readonly points: number;
  readonly kMax: number;
  readonly n: number;
  readonly values: Float64Array;
  readonly peaks: readonly PeakRow[];
  /** Median I/N over the grid: of order 1 between the peaks. */
  readonly median: number;
}

const climb = (pts: Points, kx: number, ky: number, step: number): { kx: number; ky: number; v: number } => {
  let b = { kx, ky, v: intensityAt(pts, kx, ky) };
  for (let r = 0; r < 6; r++) {
    let next = b;
    for (let a = -3; a <= 3; a++) for (let c = -3; c <= 3; c++) {
      const x = b.kx + a * step, y = b.ky + c * step, v = intensityAt(pts, x, y);
      if (v > next.v) next = { kx: x, ky: y, v };
    }
    b = next;
    step /= 3;
  }
  return b;
};

/**
 * The intensity of the tiling's points on a grid, and its brightest local
 * maxima, each climbed to its top at this level and, from the same place,
 * at the level two below (the substitution reflects at every level, so the
 * pictures of levels two apart are the same way round).
 */
export function diffraction(level: number, kMax: number, n: number, peaks: number, onRow?: (r: number) => void): Diffraction {
  const pts = tilingPoints(level), N = pts.length / 2;
  const grid = intensityGrid(pts, kMax, n, onRow);
  const dk = (2 * kMax) / (n - 1), v = grid.values;
  const cand: { kx: number; ky: number; v: number }[] = [];
  for (let r = 1; r < n - 1; r++) for (let c = 1; c < n - 1; c++) {
    const x = v[r * n + c], kx = -kMax + c * dk, ky = -kMax + r * dk;
    if (Math.hypot(kx, ky) < 4 * dk || ky < 0 || (ky === 0 && kx < 0)) continue;
    let top = true;
    for (let a = -1; a <= 1 && top; a++) for (let b = -1; b <= 1; b++) if (v[(r + a) * n + c + b] > x) { top = false; break; }
    if (top) cand.push({ kx, ky, v: x });
  }
  cand.sort((a, b) => b.v - a.v);
  const below = level >= 2 ? tilingPoints(level - 2) : null;
  const rows: PeakRow[] = cand.slice(0, peaks).map((c) => {
    const at = climb(pts, c.kx, c.ky, dk / 2);
    const bef = below ? climb(below, at.kx, at.ky, dk / 2) : null;
    return { kx: at.kx, ky: at.ky, at: at.v / N, before: bef ? bef.v / (below!.length / 2) : NaN };
  });
  const sorted = Float64Array.from(v).sort();
  return { level, points: N, kMax, n, values: grid.values, peaks: rows, median: sorted[Math.floor(sorted.length / 2)] };
}

export interface CircuitScattering {
  readonly level: number;
  readonly points: number;
  readonly profile: readonly { k: number; intensity: number }[];
  /** Least-squares slope of ln I against ln k between kLo and kHi. */
  readonly slope: number;
  readonly kLo: number;
  readonly kHi: number;
}

/**
 * The circular average of the diffraction of the largest circuit's crossings
 * at `level`, k in cycles per unit length. The fit runs from |k| = 1/R, R
 * its radius of gyration, below which the circuit looks like one point, to
 * |k| = 1/10, where the regular spacing of its crossings takes over (the
 * average falls below 1 there).
 */
export function circuitScattering(rule: readonly number[], combo: string, level: number, gyration: number): CircuitScattering | null {
  const { path } = largestCircuit(rule, combo, level);
  if (!path) return null;
  const pts = new Float64Array(path.points.length * 2);
  path.points.forEach((p, i) => { pts[2 * i] = p.x; pts[2 * i + 1] = p.y; });
  const profile = radialProfile(pts, 0.1 / gyration, 3, 60, 96);
  const kLo = 1 / gyration, kHi = 0.1;
  const fit = profile.filter((p) => p.k >= kLo && p.k <= kHi);
  return { level, points: path.points.length, profile, slope: kHi >= 10 * kLo && fit.length > 2 ? logSlope(fit.map((p) => p.k), fit.map((p) => p.intensity)) : NaN, kLo, kHi };
}

export { measure, type Measured };
