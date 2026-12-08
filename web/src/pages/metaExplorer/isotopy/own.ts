/**
 * One supertile of a type and level on its own, with its hexagon laid over
 * its cluster as `clusterShape` says: `from` and `to` in one frame, the
 * cluster's.
 *
 * A placed supertile's hexagon sits over its children under the same turn
 * and scale and a shift that differs from one supertile to the next
 * (SPEC, "The scale between levels"). A shift of `to` moves the whole
 * picture at time t by t times the shift, so whether lines meet, and when,
 * is the same for every supertile of the type and level.
 */
import type { HexType } from '../../../core';
import { buildCluster, type ClusterSource, type MorphCluster, type Samples, type Spacing } from '../cluster';
import { IDENTITY } from '../lattice';
import { INFLATION, clusterShape, handAt, type Sim } from '../shape';

/** The map from the hexagon's frame (centre at the origin, side 1) to the frame of `ownCluster`'s `to`. */
export function ownSim(level: number, type: HexType): Sim {
  const hand = handAt(level + 1);
  const shape = clusterShape(type, -hand);
  const ang = (shape.turn * Math.PI) / 3;
  const im = -hand * INFLATION.im;
  return { re: INFLATION.re * Math.cos(ang) - im * Math.sin(ang), im: INFLATION.re * Math.sin(ang) + im * Math.cos(ang), cx: shape.mx, cy: shape.my };
}

export function ownCluster(source: ClusterSource, level: number, type: HexType, samples: Samples, spacing?: (side: number) => Spacing): MorphCluster {
  return buildCluster(source, { key: type, node: { type, up: [] }, type, level, at: IDENTITY, hand: handAt(level + 1), cluster: IDENTITY, sim: ownSim(level, type), samples, spacing });
}
