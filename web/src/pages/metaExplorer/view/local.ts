/**
 * One morph cluster per (type, level), in the type's own frames, and the two
 * maps that place it.
 *
 * `buildCluster` with every placement set to the identity gives `from` in
 * the cluster's frame (the children as they sit round the supertile) and
 * `to` in the hexagon's frame (centre at the origin, side 1). A placed
 * supertile is then
 *
 *     from = fromXf(placed) · local.from      (a lattice motion: turn, shift)
 *     to   = toXf(sim, placed) · local.to     (`sim` after the hexagon's lattice motion)
 *
 * The two maps differ from one supertile to the next of the same type: the
 * level-(L + 1) lattice is not a multiple of the level-L one (SPEC, "The
 * scale between levels"), so a hexagon's offset from its children varies.
 * Both are needed per instance; the mesh is shared.
 */
import type { HexType } from '../../../core';
import { buildCluster, type ClusterSource, type MorphCluster, type Samples, type Spacing } from '../cluster';
import { IDENTITY, fx, fy, mod6, type Motion } from '../lattice';
import type { Placed } from '../layout';
import { handAt, type Sim } from '../shape';

/** z ↦ (re + i·im)·z + (tx + i·ty). */
export interface Xf { readonly re: number; readonly im: number; readonly tx: number; readonly ty: number }

const S = Math.sqrt(3) / 2;
const COS = [1, 0.5, -0.5, -1, -0.5, 0.5];
const SIN = [0, S, S, 0, -S, -S];

export function motionXf(m: Motion): Xf {
  const r = mod6(m.r);
  return { re: COS[r], im: SIN[r], tx: fx(m), ty: fy(m) };
}

/** Where a placed supertile's children are: its cluster frame in the level-L frame. */
export const fromXf = (p: Placed): Xf => motionXf(p.cluster!);

/** Where a placed supertile's hexagon is, in the level-L frame: `sim` after its placement one level up. */
export function toXf(sim: Sim, p: Placed): Xf {
  const m = motionXf(p.at);
  return {
    re: sim.re * m.re - sim.im * m.im,
    im: sim.im * m.re + sim.re * m.im,
    tx: sim.re * m.tx - sim.im * m.ty + sim.cx,
    ty: sim.im * m.tx + sim.re * m.ty + sim.cy,
  };
}

export const xfX = (m: Xf, x: number, y: number): number => m.re * x - m.im * y + m.tx;
export const xfY = (m: Xf, x: number, y: number): number => m.im * x + m.re * y + m.ty;

const UNIT_SIM: Sim = { re: 1, im: 0, cx: 0, cy: 0 };

/** The morph of a level-(level + 1) supertile of this type from its level-`level` children, unplaced. */
export function localCluster(borders: ClusterSource, level: number, type: HexType, samples: Samples, straight = false, spacing?: (side: number) => Spacing): MorphCluster {
  return buildCluster(borders, {
    key: type, node: { type, up: [] }, type, level,
    at: IDENTITY, hand: handAt(level + 1), cluster: IDENTITY, sim: UNIT_SIM, samples, straight, spacing,
  });
}
