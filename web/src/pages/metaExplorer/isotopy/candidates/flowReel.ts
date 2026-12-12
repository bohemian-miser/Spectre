import type { MorphCluster } from '../../cluster';
import type { Motion } from '../motion';
import { DEFAULTS, build as buildFlow } from './flow';

export const about = 'Like flow, but the pull toward the arc starts at the two ends of each strand and travels inward, so the string looks reeled in from its ends.';

export function build(c: MorphCluster): Motion {
  return buildFlow(c, { ...DEFAULTS, reel: 0.6 });
}
