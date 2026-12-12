/**
 * The precomputed sweep of recurring line families
 * (circuit-classes/substructure-sweep.ts, `Substructures` in
 * substructure.ts): public/data/repeating-substructures/substructures.json.
 */
import { HEX_TYPES } from '../../core';
import { Substructures, linesOf, sizes } from './substructure';

export interface RecurringData {
  /** The shortest period. */
  readonly period: number;
  /** The lowest level with a family that has one of the cycle's tiles. */
  readonly firstLevel: number;
  /** Per level of one period from `firstLevel`, per type: lines of the family. */
  readonly sizes: readonly (readonly number[])[];
  /**
   * Per level of one period from `firstLevel`, per type: the family's lines
   * alone, crossings counted again along each edge; each line's ends as edge,
   * crossing, edge, crossing. In the file only for families whose lines get
   * longer; `Substructures` rebuilds the others.
   */
  readonly tiles?: readonly (readonly { readonly perEdge: readonly number[]; readonly lines: readonly (readonly number[])[] }[])[];
  /** Per type: the border positions, in the level-`firstLevel` metatile, of one family with this tile. In the file only where `tiles` is. */
  readonly where?: readonly (readonly number[])[];
  /** By level from `firstLevel` to `top`: families of that level with the cycle's tile for it. */
  readonly count: readonly number[];
  /** A period up, the family's lines make its copy and nothing else. */
  readonly whole: boolean;
  /** Families a period up, made of this one's lines, with the same tile. */
  readonly copies: number;
  /** All the lines made of the family's lines come back to an earlier set, `after` levels on and then every `period`; null when they keep growing in number. */
  readonly settles: { readonly after: number; readonly period: number } | null;
  /** Lines of the family per line of its copy a period up. 1: the same pieces of strand at every level; more: the lines get longer every period. */
  readonly growth: number;
  /** At `firstLevel`, a crossing of another family lies between two of this one's on some edge. */
  readonly interleaved: boolean;
  /** At `firstLevel`, the metatiles have lines outside this family. */
  readonly partial: boolean;
}

export interface SubstructureRow {
  readonly combo: string;
  /** By level 0 to `top`: line families, lines in all nine metatiles, and lines in the largest family. */
  readonly families: readonly number[];
  readonly lines: readonly number[];
  readonly largest: readonly number[];
  /**
   * With no tiles compared (`Substructures.longerOver`): pairs of a family
   * and a family it lies over with the same number of lines on every type,
   * and those of them where the upper family's longest line is longer. No
   * `longer` pair: no family that keeps its line counts has lines that grow.
   */
  readonly over: { readonly same: number; readonly longer: number };
  /** The families that recur, by first level, then period, then size. Empty: none in the levels built. */
  readonly recurring: readonly RecurringData[];
}

export interface SubstructureRule {
  readonly rule: string;
  readonly total: number;
  readonly rows: readonly SubstructureRow[];
}

export interface SubstructureData {
  /** Families are built for levels 0 to `top`, and every period up to `top` is looked for. */
  readonly top: number;
  /** The order of every per-type list. */
  readonly types: readonly string[];
  readonly rules: readonly SubstructureRule[];
}

export const substructuresUrl = (base: string): string => `${base.endsWith('/') ? base : `${base}/`}data/repeating-substructures/substructures.json`;

/** One combination's row: families of levels 0 to `top` and the ones that recur. */
export function substructureRow(subset: readonly number[], combo: string, top: number): SubstructureRow {
  const s = new Substructures(subset, combo);
  const families: number[] = [], lines: number[] = [], largest: number[] = [];
  for (let L = 0; L <= top; L++) {
    const f = s.families(L);
    families.push(f.count);
    lines.push(f.lines.reduce((a, b) => a + b, 0));
    largest.push(f.lines.reduce((a, b) => Math.max(a, b), 0));
  }
  const recurring = s.recurring(top).map((r) => ({
    period: r.period,
    firstLevel: r.firstLevel,
    sizes: r.tiles.map(sizes),
    tiles: r.tiles.map((t) => HEX_TYPES.map((T, i) => ({ perEdge: [...t[T].perEdge], lines: linesOf(t)[i] }))),
    where: s.positions(r.firstLevel, r.family),
    count: r.at.map((a) => a.length),
    whole: r.whole,
    copies: r.copies,
    settles: r.settles,
    growth: r.growth,
    interleaved: r.interleaved,
    partial: r.partial,
  }));
  return { combo, families, lines, largest, over: s.longerOver(top), recurring };
}

/** The row as the file keeps it: tiles and positions only for the families whose lines get longer. */
export function slimRow(row: SubstructureRow): SubstructureRow {
  return {
    ...row,
    recurring: row.recurring.map((x) => {
      if (x.growth > 1) return x;
      const { tiles: _tiles, where: _where, ...rest } = x;
      return rest;
    }),
  };
}
