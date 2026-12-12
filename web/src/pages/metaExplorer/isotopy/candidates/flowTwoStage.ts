import type { MorphCluster } from '../../cluster';
import type { Motion } from '../motion';
import { buildTwoStage } from './flow';

export const about = 'Two stages: the mesh carries every line to the hexagon (outline done by t = 0.5), then the strands pull taut onto their arcs inside the fixed hexagon.';

export function build(c: MorphCluster): Motion {
  return buildTwoStage(c);
}
