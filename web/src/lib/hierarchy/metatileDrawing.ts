/**
 * A metatile drawn from its pairing alone, always the same way up and the
 * same way round: side j from corner j to corner j + 1 anticlockwise,
 * crossing i of n a share (i + 1)/(n + 1) along it, each line the curve of
 * `curves.ts` between its two crossings. Two metatiles with the same
 * pairing come out as the same picture whatever level they are from.
 */
import { lineShape, linePoint, sidesApart, type LineShape } from '../../pages/metaExplorer/curves';

export interface MetaDrawing {
  /** Corners 0 to 5 (x, y), side 1, centred on the origin. */
  readonly corners: number[];
  /** Per line, `points` points along it (x, y each). */
  readonly paths: number[];
}

const corner = (j: number): [number, number] => [Math.cos((j * Math.PI) / 3), Math.sin((j * Math.PI) / 3)];

/** The point a share u along side j, from corner j to corner j + 1. */
export function sidePoint(j: number, u: number): [number, number] {
  const a = corner(j), b = corner(j + 1);
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
}

/** The inward normal of side j: from its middle toward the centre. */
function inward(j: number): [number, number] {
  const a = corner(j), b = corner(j + 1), x = -(a[0] + b[0]) / 2, y = -(a[1] + b[1]) / 2, len = Math.hypot(x, y);
  return [x / len, y / len];
}

/** The line from a share ua along side ja to a share ub along side jb, as its curve. */
export function sideLine(ja: number, ua: number, jb: number, ub: number): LineShape {
  const p = sidePoint(ja, ua), q = sidePoint(jb, ub), na = inward(ja), nb = inward(jb);
  return lineShape(p[0], p[1], q[0], q[1], na[0], na[1], nb[0], nb[1], sidesApart(ja, jb));
}

export function drawMetatile(perEdge: readonly number[], pairs: readonly number[], points: number): MetaDrawing {
  const paths: number[] = [], pt = [0, 0];
  for (let l = 0; l < pairs.length; l += 4) {
    const shape = sideLine(pairs[l], (pairs[l + 1] + 1) / (perEdge[pairs[l]] + 1), pairs[l + 2], (pairs[l + 3] + 1) / (perEdge[pairs[l + 2]] + 1));
    for (let k = 0; k < points; k++) { linePoint(shape, k / (points - 1), pt, 0); paths.push(pt[0], pt[1]); }
  }
  return { corners: [0, 1, 2, 3, 4, 5].flatMap(corner), paths };
}
