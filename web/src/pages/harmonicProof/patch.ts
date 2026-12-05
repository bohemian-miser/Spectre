/**
 * The patch of pieces around a piece, to a graph radius, as a canonical
 * string: breadth first from the piece, edges in order 0 to 5, each piece
 * written as its type and, per edge, the index of the piece across (or '.'
 * beyond the radius, '!' outside the top supertile). Two pieces with the same
 * key have the same neighbourhood to that radius, edge for edge.
 */
import type { PieceGraph } from './simulation';

export function patchKey(g: PieceGraph, id: string, R: number): string {
  const index = new Map<string, number>([[id, 0]]);
  const order: string[] = [id];
  const dist: number[] = [0];
  const rows: string[] = [];
  for (let k = 0; k < order.length; k++) {
    const cur = order[k];
    const nbs = g.neighbours(cur);
    const cells: string[] = [];
    for (let j = 0; j < 6; j++) {
      const n = nbs[j];
      if (!n) { cells.push('!'); continue; }
      let ix = index.get(n.id);
      if (ix === undefined && dist[k] < R) {
        ix = order.length;
        index.set(n.id, ix);
        order.push(n.id);
        dist.push(dist[k] + 1);
      }
      cells.push(ix === undefined ? '.' : `${ix}:${n.jj}`);
    }
    rows.push(`${g.typeOf(cur)}(${cells.join(',')})`);
  }
  return rows.join(' ');
}
