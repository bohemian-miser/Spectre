/**
 * A cluster's lines carried by its mesh.
 *
 * The mesh of `cluster.ts` is a fan of triangles per child. A point of a
 * child keeps its weights in the fan triangle that holds it, so on each
 * triangle the map from t = 0 to time t is affine. A child line is cut where
 * it passes from one fan triangle to the next; between cuts its segments
 * stay straight under the map, and the carried polyline is exactly the
 * image of the polyline at t = 0.
 */
import { carry, type MorphCell, type MorphCluster, type MorphLine } from '../cluster';

export interface Carried {
  /** x, y per point at t = 0, and where the mesh has the point at its t = 1. */
  readonly from: Float64Array;
  readonly mesh: Float64Array;
  /** Per point: the point of the source line before it, and how far on from there to the next (0 to 1). */
  readonly source: Int32Array;
  readonly share: Float64Array;
}

/** Where segment pq meets the segment from o to r, as a share of pq strictly inside (0, 1); −1 if it does not. */
function cut(px: number, py: number, qx: number, qy: number, ox: number, oy: number, rx: number, ry: number): number {
  const dx = qx - px, dy = qy - py, ex = rx - ox, ey = ry - oy;
  const den = dx * ey - dy * ex;
  if (den === 0) return -1;
  const u = ((ox - px) * ey - (oy - py) * ex) / den;
  const w = ((ox - px) * dy - (oy - py) * dx) / den;
  return u > 1e-9 && u < 1 - 1e-9 && w >= 0 && w <= 1 ? u : -1;
}

export function carryLine(c: MorphCluster, line: MorphLine): Carried {
  const cellOf = new Map<number, MorphCell>(c.cells.map((x) => [x.slot, x]));
  const F = c.from, T = c.to;
  const from: number[] = [], mesh: number[] = [], source: number[] = [], share: number[] = [];
  const out = [0, 0];
  const put = (cell: MorphCell, x: number, y: number, i: number, u: number): void => {
    carry(F, T, cell, x, y, out, 0);
    from.push(x, y); mesh.push(out[0], out[1]); source.push(i); share.push(u);
  };
  line.pieces.forEach((piece, k) => {
    const cell = cellOf.get(piece.slot)!;
    const ox = F[2 * cell.centre], oy = F[2 * cell.centre + 1];
    for (let i = line.starts[k]; i < line.starts[k + 1]; i++) {
      const px = line.from[2 * i], py = line.from[2 * i + 1], qx = line.from[2 * i + 2], qy = line.from[2 * i + 3];
      put(cell, px, py, i, 0);
      const us: number[] = [];
      for (const r of cell.rim) {
        const u = cut(px, py, qx, qy, ox, oy, F[2 * r], F[2 * r + 1]);
        if (u >= 0) us.push(u);
      }
      us.sort((a, b) => a - b);
      let last = 0;
      for (const u of us) {
        if (u - last < 1e-9) continue;
        put(cell, px + (qx - px) * u, py + (qy - py) * u, i, u);
        last = u;
      }
    }
  });
  const n = line.from.length / 2;
  const lastCell = cellOf.get(line.pieces[line.pieces.length - 1].slot)!;
  put(lastCell, line.from[2 * n - 2], line.from[2 * n - 1], n - 1, 0);
  return { from: Float64Array.from(from), mesh: Float64Array.from(mesh), source: Int32Array.from(source), share: Float64Array.from(share) };
}
