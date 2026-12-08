/**
 * A supertile's morph in the Depoked mode: from its depoked children at
 * t = 0 to its own depoked metatile at t = 1 (`depoked.ts`).
 *
 * The cluster is built as a raw one is (`buildCluster`), from the depoked
 * children to the composed metatile, with the composed crossings placed at
 * t = 1 where the depoked metatile has them (`Depoked.spacing`): a
 * crossing left sits among the depoked crossings, a crossing taken off in
 * the middle of its gap. Then each line of the composed metatile goes
 * where depoking takes it:
 *
 *  - a run of lines joined at the pairs taken off is one depoked line: each
 *    line of the run goes to its share of it, by length, so the two ends at
 *    a pair meet;
 *  - a line taken off (a turn: the strand comes straight back, and across
 *    the side the lines join instead) lies along the side at t = 1,
 *    between the places of its two crossings, and fades;
 *  - a run the joins close is carried by the mesh and fades, as a circuit
 *    closed inside is.
 *
 * Colours and taps go through the raw lines: each depoked child line is
 * part of a raw child line (`Depoked.rawAt`), and that of a raw strand or
 * circuit of the raw cluster.
 */
import type { HexType } from '../../core';
import { edgeOfPos, offsets } from '../harmonicProof/simulation';
import { carry, type MorphCell, type MorphCluster, type MorphLine } from './cluster';
import { lineShape, linePoint, sidesApart } from './curves';
import type { Above } from './depoked';

export interface DepokedLine {
  /** x, y per point at t = 0 and at t = 1. */
  readonly from: Float64Array;
  readonly to: Float64Array;
  /** The point each depoked child line starts at, and last the final point. */
  readonly starts: Int32Array;
  /** The depoked line of the supertile it goes to, by its lower border position; −1 for one that fades. */
  readonly line: number;
  /** The raw line whose colour it takes: a raw strand of the supertile, or strands.length + a raw circuit closed inside. */
  readonly colour: number;
  /** Where a tap on it starts a trail: a raw strand or circuit, and the span of its points the line covers. */
  readonly pick: { readonly loop: boolean; readonly index: number; readonly f0: number; readonly f1: number };
}

export interface DepokedCluster {
  readonly strands: readonly DepokedLine[];
  readonly loops: readonly DepokedLine[];
}

/** How the raw lines are reached from a depoked child line. */
export interface RawLines {
  /** The raw cluster's strands and circuits closed inside. */
  readonly lines: Pick<MorphCluster, 'strands' | 'loops'>;
  /** Per child type: by depoked border position, the full one; and the full metatile's mates. */
  readonly at: (type: HexType) => Int32Array;
  readonly mate: (type: HexType) => Int32Array;
}

const KEY = 16777216;

/** Per point of a polyline, the share of its length up to there. */
function shares(xy: ArrayLike<number>, n: number): Float64Array {
  const out = new Float64Array(n);
  for (let i = 1; i < n; i++) out[i] = out[i - 1] + Math.hypot(xy[2 * i] - xy[2 * i - 2], xy[2 * i + 1] - xy[2 * i - 1]);
  const total = out[n - 1];
  for (let i = 1; i < n; i++) out[i] = total > 0 ? out[i] / total : i / (n - 1);
  return out;
}

/** A run of a line's points, reversed if `back`. */
function oriented(l: MorphLine, back: boolean): { from: number[]; to: number[]; starts: number[]; first: { slot: number; type: HexType; p: number } } {
  const n = l.from.length / 2;
  const from: number[] = [], to: number[] = [];
  for (let i = 0; i < n; i++) { const k = back ? n - 1 - i : i; from.push(l.from[2 * k], l.from[2 * k + 1]); to.push(l.to[2 * k], l.to[2 * k + 1]); }
  const last = l.starts[l.starts.length - 1];
  const starts = back ? [...l.starts].reverse().map((s) => last - s) : [...l.starts];
  const piece = back ? l.pieces[l.pieces.length - 1] : l.pieces[0];
  return { from, to, starts, first: { slot: piece.slot, type: piece.type, p: back ? piece.q : piece.p } };
}

export function depokeCluster(c: MorphCluster, above: Above, raw: RawLines, straight: boolean): DepokedCluster {
  const T = c.to, F = c.from;
  // the raw child lines: the raw strand or circuit each is a piece of, and its span of points there
  const rawOf = new Map<number, DepokedLine['pick']>();
  const note = (loop: boolean, list: readonly MorphLine[]): void => list.forEach((l, index) => l.pieces.forEach((piece, k) => {
    rawOf.set(piece.slot * KEY + Math.min(piece.p, piece.q), { loop, index, f0: l.starts[k], f1: l.starts[k + 1] });
  }));
  note(false, raw.lines.strands);
  note(true, raw.lines.loops);
  const rawStrands = raw.lines.strands.length;
  const pickOf = (first: { slot: number; type: HexType; p: number }): DepokedLine['pick'] => {
    const r = raw.at(first.type)[first.p], m = raw.mate(first.type);
    return rawOf.get(first.slot * KEY + Math.min(r, m[r])) ?? { loop: false, index: 0, f0: 0, f1: 0 };
  };
  const colourOf = (p: DepokedLine['pick']): number => (p.loop ? rawStrands + p.index : p.index);

  const o = offsets(above.composed);
  const vertexOf = (pos: number): number => { const e = edgeOfPos(o, pos); return c.crossings[e.j][e.i]; };
  let cx = 0, cy = 0;
  for (const v of c.corners) { cx += T[2 * v] / 6; cy += T[2 * v + 1] / 6; }
  const end = (pos: number): { x: number; y: number; j: number; nx: number; ny: number } => {
    const { j } = edgeOfPos(o, pos), v = vertexOf(pos);
    const a = c.corners[j], b = c.corners[(j + 1) % 6];
    const mx = (T[2 * a] + T[2 * b]) / 2, my = (T[2 * a + 1] + T[2 * b + 1]) / 2, len = Math.hypot(cx - mx, cy - my);
    return { x: T[2 * v], y: T[2 * v + 1], j, nx: (cx - mx) / len, ny: (cy - my) / len };
  };
  const byEnd = new Map<number, number>();
  c.strands.forEach((s, i) => { byEnd.set(s.ends!.p, i); byEnd.set(s.ends!.q, i); });

  const used = new Set<number>();
  const strands: DepokedLine[] = [];
  const pt = [0, 0];
  const D = above.depoked;
  for (let d = 0; d < D.mate.length; d++) {
    const e = D.mate[d];
    if (!(e > d)) continue;
    const goal = above.at[e];
    const run: ReturnType<typeof oriented>[] = [];
    for (let cur = above.at[d], guard = 0; guard <= c.strands.length; guard++) {
      const i = byEnd.get(cur)!, s = c.strands[i];
      const back = s.ends!.p !== cur;
      used.add(i);
      run.push(oriented(s, back));
      const x = back ? s.ends!.p : s.ends!.q;
      if (x === goal) break;
      cur = above.partner[x];
    }
    const a = end(above.at[d]), b = end(goal);
    const big = lineShape(a.x, a.y, b.x, b.y, a.nx, a.ny, b.nx, b.ny, sidesApart(a.j, b.j), straight);
    // each line of the run to its share of the depoked line, by length
    const lengths = run.map((r) => { let s = 0; for (let i = 2; i < r.from.length; i += 2) s += Math.hypot(r.from[i] - r.from[i - 2], r.from[i + 1] - r.from[i - 1]); return s; });
    const whole = lengths.reduce((x, y) => x + y, 0);
    let before = 0;
    const pick = pickOf(run[0].first), colour = colourOf(pick);
    run.forEach((r, k) => {
      const n = r.from.length / 2, s0 = whole > 0 ? before / whole : k / run.length, s1 = whole > 0 ? (before + lengths[k]) / whole : (k + 1) / run.length;
      before += lengths[k];
      const xy = Float64Array.from(r.from);
      const along = shares(xy, n);
      const to = new Float64Array(2 * n);
      for (let i = 0; i < n; i++) { linePoint(big, s0 + (s1 - s0) * along[i], pt, 0); to[2 * i] = pt[0]; to[2 * i + 1] = pt[1]; }
      // the depoked crossings, bit for bit
      if (k === 0) { const v = vertexOf(above.at[d]); to[0] = T[2 * v]; to[1] = T[2 * v + 1]; }
      if (k === run.length - 1) { const v = vertexOf(goal); to[2 * n - 2] = T[2 * v]; to[2 * n - 1] = T[2 * v + 1]; }
      strands.push({ from: xy, to, starts: Int32Array.from(r.starts), line: d, colour, pick: k === 0 ? pick : pickOf(r.first) });
    });
  }

  // lines taken off, and runs the joins close; then the circuits closed inside
  const cellOf = new Map<number, MorphCell>(c.cells.map((x) => [x.slot, x]));
  const loops: DepokedLine[] = [];
  c.strands.forEach((s, i) => {
    if (used.has(i) || above.into[s.ends!.p] !== -1) return;
    // a turn: the lines joined round to the pair taken off last, which was then the turn, laid along its side between the places of its two crossings
    let start = s.ends!.p;
    for (let x = s.ends!.p, guard = 0; guard <= c.strands.length; guard++) {
      if (above.when[x] > above.when[start]) start = x;
      const t = c.strands[byEnd.get(x)!], y = t.ends!.p === x ? t.ends!.q : t.ends!.p;
      x = above.partner[y];
      if (x === s.ends!.p) break;
    }
    const run: ReturnType<typeof oriented>[] = [];
    for (let x = start, guard = 0; guard <= c.strands.length; guard++) {
      const k = byEnd.get(x)!, t = c.strands[k], back = t.ends!.p !== x;
      used.add(k);
      run.push(oriented(t, back));
      x = above.partner[back ? t.ends!.p : t.ends!.q];
      if (x === start) break;
    }
    const va = vertexOf(start), vb = vertexOf(above.partner[start]);
    const lengths = run.map((r) => { let x = 0; for (let k = 2; k < r.from.length; k += 2) x += Math.hypot(r.from[k] - r.from[k - 2], r.from[k + 1] - r.from[k - 1]); return x; });
    const whole = lengths.reduce((x, y) => x + y, 0);
    let before = 0;
    run.forEach((r, k) => {
      const n = r.from.length / 2, from = Float64Array.from(r.from), to = new Float64Array(2 * n), along = shares(from, n);
      const s0 = whole > 0 ? before / whole : k / run.length, s1 = whole > 0 ? (before + lengths[k]) / whole : (k + 1) / run.length;
      before += lengths[k];
      for (let x = 0; x < n; x++) {
        const u = s0 + (s1 - s0) * along[x];
        to[2 * x] = T[2 * va] + (T[2 * vb] - T[2 * va]) * u; to[2 * x + 1] = T[2 * va + 1] + (T[2 * vb + 1] - T[2 * va + 1]) * u;
      }
      const pick = pickOf(r.first);
      loops.push({ from, to, starts: Int32Array.from(r.starts), line: -1, colour: colourOf(pick), pick });
    });
  });
  c.strands.forEach((s, i) => {
    if (used.has(i)) return;
    const r = oriented(s, false), n = r.from.length / 2;
    const to = new Float64Array(2 * n), from = Float64Array.from(r.from);
    {
      s.pieces.forEach((piece, k) => {
        const cell = cellOf.get(piece.slot)!;
        for (let x = s.starts[k]; x <= s.starts[k + 1]; x++) carry(F, T, cell, from[2 * x], from[2 * x + 1], to, 2 * x);
      });
    }
    const pick = pickOf(r.first);
    loops.push({ from, to, starts: Int32Array.from(r.starts), line: -1, colour: colourOf(pick), pick });
  });
  for (const l of c.loops) {
    const r = oriented(l, false), pick = pickOf(r.first);
    loops.push({ from: Float64Array.from(r.from), to: Float64Array.from(r.to), starts: Int32Array.from(r.starts), line: -1, colour: colourOf(pick), pick });
  }
  return { strands, loops };
}
