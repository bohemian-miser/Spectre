import type { MorphCluster } from '../../cluster';
import type { Motion } from '../motion';
import { DEFAULTS, build as buildSpring } from './spring';

export const about = 'Like spring, but the rest length is shortened first at the two ends of each strand and the shortening travels inward, so the string looks reeled in from its ends.';

export function build(c: MorphCluster): Motion {
  return buildSpring(c, { ...DEFAULTS, reel: 0.8, from: 'ends', restEnd: 0.85, pullStart: 0.6 });
}
