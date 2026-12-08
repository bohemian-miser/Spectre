/**
 * Circuits measured on drawn patches, independent of the depoked borders:
 * the largest circuit of a hexagon Delta supertile at each level, its tile
 * count and its radius of gyration (root mean square distance of its
 * crossings from their centre). Two levels give a measured dimension,
 *
 *     D = ln(L₂ / L₁) / ln(R₂ / R₁),
 *
 * to set beside the one the spectrum gives.
 */
import { analyze, pathLength, type Path } from '../../core/circuits';
import { comboToMatchingIndices } from '../../core/matchings';
import { leafOrder } from '../../core/families';
import { buildSystem, flatten } from '../../core/tiles';

export interface Measured {
  readonly level: number;
  readonly tiles: number;
  /** Tile count of the largest circuit, 0 when none closes. */
  readonly length: number;
  readonly gyration: number;
  /** Against the last level with a larger circuit; null at the first. */
  readonly dimension: number | null;
}

export function largestCircuit(rule: readonly number[], combo: string, level: number): { tiles: number; path: Path | null } {
  const matching = comboToMatchingIndices('hex', rule, combo);
  const matchingIndexByType = Object.fromEntries(leafOrder('hex').map((t, i) => [t, matching[i] ?? 0]));
  const instances = flatten(buildSystem('hex', level).Delta);
  const r = analyze({ family: 'hex', instances, selected: new Set(rule), matchingIndexByType });
  let best: Path | null = null;
  for (const c of r.circuits) if (!best || pathLength(c) > pathLength(best)) best = c;
  return { tiles: instances.length, path: best };
}

export function gyration(path: Path): number {
  const n = path.points.length;
  let mx = 0, my = 0;
  for (const p of path.points) { mx += p.x; my += p.y; }
  mx /= n; my /= n;
  let s = 0;
  for (const p of path.points) s += (p.x - mx) ** 2 + (p.y - my) ** 2;
  return Math.sqrt(s / n);
}

export function measure(rule: readonly number[], combo: string, levels: readonly number[], each?: (m: Measured) => void): Measured[] {
  const out: Measured[] = [];
  let prev: Measured | null = null;
  for (const level of levels) {
    const { tiles, path } = largestCircuit(rule, combo, level);
    const length = path ? pathLength(path) : 0;
    const g = path ? gyration(path) : 0;
    const grew = prev && length > prev.length && g > prev.gyration;
    const m: Measured = { level, tiles, length, gyration: g, dimension: grew && prev ? Math.log(length / prev.length) / Math.log(g / prev.gyration) : null };
    out.push(m);
    each?.(m);
    if (length > 0 && (!prev || length > prev.length)) prev = m;
  }
  return out;
}
