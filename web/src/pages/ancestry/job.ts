/**
 * What the Ancestry page asks of its worker, and the work. One worker serves
 * one circuit at one height and is ended when either changes: it finds the
 * circuit, the stacks it sits in (`findStacks`), lists the hierarchies of
 * that height (`atHeight`) and counts each tile's short addresses over them
 * (`tileAncestries`). When the hierarchies times the tiles times the height
 * passes `BUDGET`, it counts over an evenly spread sample of the list.
 */
import type { HexType } from '../../core';
import { walkerOf } from '../breakdowns/lift';
import { startTiles } from '../breakdowns/starts';
import { circuitOf } from '../hierarchies/job';
import { findStacks } from '../hierarchies/outcomes';
import { MOST_ABOVE, atHeight, ordered, spread, stackText } from '../hierarchies/stacks';
import { placeAll, tallOf, tileAncestries, type Depth } from './ancestry';

/** Cells read while counting, at most. */
export const BUDGET = 24_000_000;

export interface Request {
  readonly subset: readonly number[];
  readonly combo: string;
  readonly level: number;
  readonly tiles: number;
  /** null for the lowest the circuit fits in. */
  readonly height: number | null;
}

export type Stage = 'walking' | 'placing' | 'counting';

export type Reply =
  | { readonly type: 'progress'; readonly stage: Stage; readonly step: number; readonly of: number }
  /** `alike`: the tiles the circuit is found from in one place (`startTiles`); the hierarchies are that many times the placements. */
  | { readonly type: 'stacks'; readonly lowest: number; readonly height: number; readonly total: number; readonly sampled: number; readonly alike: number }
  | {
      readonly type: 'result';
      readonly leaf: HexType;
      readonly entry: number;
      /** One hierarchy the circuit is drawn in, as `stackText`. */
      readonly drawn: string;
      /** Per step of the circuit, its tile. */
      readonly tileOf: readonly number[];
      /** Per tile, per depth 1 to the height. */
      readonly depths: readonly (readonly Depth[])[];
    }
  | { readonly type: 'error'; readonly error: string };

/** How many hierarchies to count over: all of them, or as many as `BUDGET` allows (a thousand at least). */
export const sampleSize = (total: number, tiles: number, height: number): number => Math.min(total, Math.max(1000, Math.floor(BUDGET / (tiles * height))));

export function work(req: Request, post: (r: Reply) => void): void {
  const walker = walkerOf(req.subset, req.combo);
  const circuit = circuitOf(walker, req.level, req.tiles);
  const walk = findStacks(walker, circuit, req.height, MOST_ABOVE);
  let found, last = 0;
  for (;;) {
    const step = walk.next();
    if (step.done) { found = step.value; break; }
    if (Date.now() - last > 150) { post({ type: 'progress', stage: 'walking', step: step.value.step, of: step.value.of }); last = Date.now(); }
  }
  const { height } = found;
  const texts = atHeight(ordered(found.stacks), height);
  const n = sampleSize(texts.length, placeAll(walker, circuit, found.stacks.slice(0, 1)).tiles, height);
  const which = n < texts.length ? spread(texts.length).slice(0, n).sort((a, b) => a - b) : null;
  const chosen = which ? which.map((i) => texts[i]) : texts;
  post({ type: 'stacks', lowest: found.lowest, height, total: texts.length, sampled: chosen.length, alike: startTiles(walker, circuit) });

  // place the circuit only in the stacks the chosen hierarchies extend
  const short = new Set(found.stacks.map((s) => s.length));
  const prefixes = new Set<string>();
  for (const t of chosen) for (const len of short) prefixes.add(t.slice(0, 2 * len));
  const placements = placeAll(walker, circuit, found.stacks.filter((s) => prefixes.has(stackText(s))), (step, of) => {
    if (Date.now() - last > 150) { post({ type: 'progress', stage: 'placing', step, of }); last = Date.now(); }
  });
  const tall = tallOf(placements, chosen, height);
  const depths: Depth[][] = [];
  for (let tile = 0; tile < placements.tiles; tile++) {
    depths.push(tileAncestries(placements, tall, tile, null));
    if (Date.now() - last > 150) { post({ type: 'progress', stage: 'counting', step: tile + 1, of: placements.tiles }); last = Date.now(); }
  }
  post({ type: 'result', leaf: circuit[0].address.leaf, entry: circuit[0].entry, drawn: placements.stacks[tall.of[0]].text, tileOf: placements.tileOf, depths });
}
