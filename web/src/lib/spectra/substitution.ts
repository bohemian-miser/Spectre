/**
 * The tiling's own substitution matrix and what it gives: its characteristic
 * polynomial, the Perron–Frobenius eigenvalue 4 + √15, and the frequency of
 * each type, exact in Q(√15).
 *
 * M[T][U] is the number of children of type U in a supertile of type T
 * (`SUPER_RULES`; Gamma's empty slot 2 holds nothing). A level-n supertile
 * of type T has e_T Mⁿ children of each type at level 0, so the share of
 * each type in a large supertile tends to the left eigenvector of M for its
 * largest eigenvalue.
 */
import { HEX_TYPES, type HexType } from '../../core/transducer';
import { SUPER_RULES } from '../../core/tiles';
import { charPoly, factor, matMul, polyDiv, type Factor } from './poly';
import { Field, type Quad } from './quadratic';

export const Q15 = new Field(15n);
/** 4 + √15, a root of x² − 8x + 1. */
export const THETA: Quad = Q15.of(4n, 1n);

export function tileMatrix(): bigint[][] {
  return HEX_TYPES.map((T) => HEX_TYPES.map((U) => BigInt(SUPER_RULES[T].filter((c) => c === U).length)));
}

export interface TilingSpectrum {
  readonly matrix: bigint[][];
  readonly charPoly: bigint[];
  readonly factors: Factor[];
  /** Share of each type among the tiles, Σ = 1 (left eigenvector). */
  readonly frequency: Readonly<Record<HexType, Quad>>;
  /** Tiles in a level-n supertile of each type, relative to Psi's (right eigenvector). */
  readonly size: Readonly<Record<HexType, Quad>>;
}

export function tilingSpectrum(): TilingSpectrum {
  const M = tileMatrix();
  const cp = charPoly(M);
  if (!polyDiv(cp, [1n, -8n, 1n])) throw new Error('x² − 8x + 1 does not divide the characteristic polynomial');
  const A = M.map((row, i) => row.map((x, j) => Q15.sub(Q15.of(x), i === j ? THETA : Q15.zero)));
  const left = Q15.leftKernel(A);
  const right = Q15.leftKernel(A[0].map((_, j) => A.map((r) => r[j])));
  if (!left || !right) throw new Error('4 + √15 is not an eigenvalue');
  const sum = left.reduce((s, x) => Q15.add(s, x), Q15.zero);
  const psi = right[HEX_TYPES.indexOf('Psi')];
  const frequency = {} as Record<HexType, Quad>, size = {} as Record<HexType, Quad>;
  HEX_TYPES.forEach((T, i) => { frequency[T] = Q15.div(left[i], sum); size[T] = Q15.div(right[i], psi); });
  return { matrix: M, charPoly: cp, factors: factor(cp).factors, frequency, size };
}

/** Level-0 tiles of each type in a level-n supertile of type `root`: e_root Mⁿ. */
export function countsAt(root: HexType, n: number): Record<HexType, bigint> {
  const M = tileMatrix();
  let row: bigint[][] = [HEX_TYPES.map((T) => (T === root ? 1n : 0n))];
  for (let i = 0; i < n; i++) row = matMul(row, M);
  return Object.fromEntries(HEX_TYPES.map((T, i) => [T, row[0][i]])) as Record<HexType, bigint>;
}
