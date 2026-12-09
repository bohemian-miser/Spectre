/**
 * The numbers of docs/research/corners/CORNERS.md for one combination: its
 * levels built from below depoked only, with whole circles removed, and
 * with rings removed, and each level's full metatiles reduced directly
 * while they are small enough.
 */
import { HEX_TYPES } from '../../core';
import { baseState, sameState, step, type State } from '../../pages/period/period';
import { isCornerStep } from './corners';
import { DepokedLevels, reduceAll, type ReduceOptions } from './depoke';
import { crossings } from './depokeReport';
import { NeighbourDependent, depokedCircuits } from './tileCount';

/** One level under one reduction. */
export interface CornersMode {
  readonly crossings: number;
  /** Steps from the composed level to this level's metatiles, and the corner steps among them. */
  readonly steps: number;
  readonly cornerSteps: number;
  /** Rings taken off, the circles among them (one per configuration), and the corners at which a type joined two lines. */
  readonly rings: number;
  readonly circles: number;
  readonly joins: number;
  /** Tile counts of the circles removed at this level, in order; null once a count depends on the neighbour (`NeighbourDependent`). */
  readonly tiles: readonly string[] | null;
  /** The metatiles equal those one and two levels down. */
  readonly same1: boolean;
  readonly same2: boolean;
  /** The full metatiles reduced directly give the same metatiles; null above `fullTop`. */
  readonly fromFull: boolean | null;
}

export interface CornersLevel {
  readonly level: number;
  /** Crossings of the full metatiles; null above `fullTop`. */
  readonly full: number | null;
  /** Crossings depoked only. */
  readonly depoked: number;
  readonly circles: CornersMode;
  readonly rings: CornersMode;
}

export type Repeat = { readonly start: number; readonly length: number } | null;

export interface CornersRow {
  readonly rule: string;
  readonly combo: string;
  readonly levels: readonly CornersLevel[];
  /** Where each stack of levels starts to repeat, among those built. */
  readonly repeat: { readonly depoked: Repeat; readonly circles: Repeat; readonly rings: Repeat };
}

/** Levels 0 to `top` from below; the full metatiles of levels 0 to `fullTop` reduced directly for comparison. */
export function cornersRow(rule: string, combo: string, top: number, fullTop: number): CornersRow {
  const r = [...rule].map(Number);
  const plain = new DepokedLevels(r, combo);
  const modes: { opts: ReduceOptions; stack: DepokedLevels; counted: boolean }[] = (['circles', 'cornerLoops'] as const).map((corners) => ({ opts: { corners }, stack: new DepokedLevels(r, combo, { corners }), counted: true }));
  let full: State = baseState(r, [...combo].map(Number));
  const levels: CornersLevel[] = [];
  for (let level = 0; level <= top; level++) {
    if (level && level <= fullTop) full = step(full).state;
    const [circles, rings] = modes.map((m): CornersMode => {
      const s = m.stack.state(level);
      // level 0 has no composed level: its steps are those from the tiles
      const steps = level ? m.stack.build(level) : reduceAll(baseState(r, [...combo].map(Number)), m.opts).steps;
      const cs = steps.filter(isCornerStep);
      let tiles: string[] | null = null;
      if (m.counted) {
        try {
          tiles = depokedCircuits(r, combo, level, m.opts).filter((c) => c.kind === 'corners').map((c) => String(c.tiles));
        } catch (e) {
          if (!(e instanceof NeighbourDependent)) throw e;
          m.counted = false;
        }
      }
      return {
        crossings: crossings(s),
        steps: steps.length,
        cornerSteps: cs.length,
        rings: cs.reduce((a, x) => a + x.rings, 0),
        circles: cs.reduce((a, x) => a + x.circles.length, 0),
        joins: cs.reduce((a, x) => a + HEX_TYPES.reduce((n, T) => n + x.types[T].corners.filter((c) => c.kind === 'join').length, 0), 0),
        tiles,
        same1: level >= 1 && sameState(s, m.stack.state(level - 1)),
        same2: level >= 2 && sameState(s, m.stack.state(level - 2)),
        fromFull: level <= fullTop ? sameState(s, reduceAll(full, m.opts).state) : null,
      };
    });
    levels.push({ level, full: level <= fullTop ? crossings(full) : null, depoked: crossings(plain.state(level)), circles, rings });
  }
  return { rule, combo, levels, repeat: { depoked: plain.repeat(), circles: modes[0].stack.repeat(), rings: modes[1].stack.repeat() } };
}
