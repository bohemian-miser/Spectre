import { describe, expect, it } from 'vitest';
import { HEX_TYPES } from '../../../../core';
import { Borders } from '../../borders';
import type { MorphCluster, MorphLine } from '../../cluster';
import { IDENTITY } from '../../lattice';
import { LINE_COMBO, LINE_RULE } from '../../line';
import { metatile, type Metatile } from '../../tiling';
import { localCluster } from '../local';

const TOP = 22;
const SAMPLES = 6;

/** Largest difference between two coordinate lists; Infinity if their lengths differ. */
function gap(a: ArrayLike<number>, b: ArrayLike<number>): number {
  if (a.length !== b.length) return Infinity;
  let w = 0;
  for (let i = 0; i < a.length; i++) w = Math.max(w, Math.abs(a[i] - b[i]));
  return w;
}

const pairing = (ls: readonly MorphLine[]): string => JSON.stringify(ls.map((l) => [l.ends, l.pieces]));

/** How far apart two unplaced clusters are: Infinity if their lines pair up or run differently. */
function clusterGap(a: MorphCluster, b: MorphCluster): number {
  if (pairing(a.strands) !== pairing(b.strands) || pairing(a.loops) !== pairing(b.loops)) return Infinity;
  if (JSON.stringify([a.sides, a.crossings, [...a.inner], [...a.tris]]) !== JSON.stringify([b.sides, b.crossings, [...b.inner], [...b.tris]])) return Infinity;
  let w = Math.max(gap(a.from, b.from), gap(a.to, b.to));
  a.strands.forEach((s, i) => { w = Math.max(w, gap(s.from, b.strands[i].from), gap(s.to, b.strands[i].to)); });
  a.loops.forEach((s, i) => { w = Math.max(w, gap(s.from, b.loops[i].from), gap(s.to, b.loops[i].to)); });
  return w;
}

function metatileGap(a: Metatile, b: Metatile): number {
  const ends = (m: Metatile): string => JSON.stringify(m.lines.map((l) => [l.p, l.q, l.from, l.to]));
  if (ends(a) !== ends(b)) return Infinity;
  let w = gap(a.corners, b.corners);
  a.lines.forEach((l, i) => {
    const flat = (m: Metatile['lines'][number]['shape']): number[] => [m.px, m.py, m.qx, m.qy, ...m.c];
    w = Math.max(w, gap(flat(l.shape), flat(b.lines[i].shape)));
  });
  return w;
}

describe('the infinite line repeats every second level', () => {
  const borders = new Borders(LINE_RULE, LINE_COMBO);
  const clusters: MorphCluster[][] = [], tiles: Metatile[][] = [];
  for (let L = 0; L <= TOP + 2; L++) {
    clusters.push(HEX_TYPES.map((T) => localCluster(borders, L, T, SAMPLES)));
    tiles.push(HEX_TYPES.map((T) => metatile(borders, L, T, T, IDENTITY)));
  }
  const apart = (L: number, step: number): number => {
    let w = 0;
    HEX_TYPES.forEach((_T, i) => { w = Math.max(w, clusterGap(clusters[L][i], clusters[L + step][i]), metatileGap(tiles[L][i], tiles[L + step][i])); });
    return w;
  };

  it('from a small level on, every type at level L is the same as at level L + 2', () => {
    let L0 = 0;
    for (let L = 0; L <= TOP; L++) if (apart(L, 2) >= 1e-9) L0 = L + 1;
    console.log(`the line: levels L and L + 2 agree from L0 = ${L0}`);
    expect(L0).toBeLessThanOrEqual(2);
    for (let L = L0; L <= TOP; L++) expect(apart(L, 2), `level ${L} against ${L + 2}`).toBeLessThan(1e-9);
  });

  it('levels L and L + 1 differ: the hand flips', () => {
    for (let L = 2; L <= TOP; L++) expect(apart(L, 1), `level ${L} against ${L + 1}`).toBeGreaterThan(1e-3);
  });
});
