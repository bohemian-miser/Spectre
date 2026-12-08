/**
 * Variant of `geodesic.ts`: the curve shortening runs only until the strands
 * are simple enough that one straight move takes every point to its place on
 * the geodesic mapped back from the disk (at M's shares of length); then that
 * move is made and the strands are eased onto the cubics.
 */
import type { MorphCluster } from '../../cluster';
import type { Motion } from '../motion';
import { drawStates, curveShorteningStates, splitFor, SHORTEN } from './geodesic';
import { prepare } from './flow';

export const about = 'The strands shorten in the hyperbolic picture until one straight move can snap them onto their taut arcs, then ease onto the cubics.';

export function build(c: MorphCluster): Motion {
  const p = prepare(c, splitFor(c));
  const st = curveShorteningStates(p, { ...SHORTEN, jump: true });
  return drawStates(c, p, st.pics, 'geodesic, snap to the arcs');
}
