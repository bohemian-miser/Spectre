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
 *  - a corner arc (a line a corner step took off, `Above.corner`) shrinks
 *    into its corner's vertex by t = 1 and fades;
 *  - a run the joins close is carried by the mesh and fades, as a circuit
 *    closed inside is.
 *
 * Nothing here reads the full metatiles. Colours and following go through
 * the depoked lines themselves (`follow`): each depoked line, turn, run the joins close and circuit
 * closed inside is one line made of depoked child lines, as a raw cluster's
 * strands and circuits are made of raw child lines, with the composition
 * that says which child crossings each enters (`comp`).
 */
import { edgeOfPos, offsets } from '../harmonicProof/simulation';
import type { Composition } from '../period/period';
import { carry, type MorphCell, type MorphCluster, type MorphLine } from './cluster';
import { lineShape, linePoint, sidesApart } from './curves';
import type { Above } from '../../lib/hierarchy/depokedLevels';

export interface DepokedLine {
  /** x, y per point at t = 0 and at t = 1. */
  readonly from: Float64Array;
  readonly to: Float64Array;
  /** The point each depoked child line starts at, and last the final point. */
  readonly starts: Int32Array;
  /** The depoked line of the supertile it goes to, by its lower border position; −1 for one that fades. */
  readonly line: number;
  /** The line of `follow` whose colour it takes: a strand, or `follow.strands.length` + a loop. */
  readonly colour: number;
  /** Where a tap on it starts a trail: a line of `follow`, and the span of its points this part covers. */
  readonly pick: { readonly loop: boolean; readonly index: number; readonly f0: number; readonly f1: number };
}

export interface DepokedCluster {
  /** What is drawn: one part per composed line. */
  readonly strands: readonly DepokedLine[];
  readonly loops: readonly DepokedLine[];
  /**
   * What is followed: the depoked lines (`strands`, one per depoked line,
   * `ends` its two depoked border positions) and the lines that end inside
   * (`loops`: circuits closed inside, runs the joins close, turns), each
   * its composed lines end to end.
   */
  readonly follow: Pick<MorphCluster, 'strands' | 'loops'>;
  /** The child crossings each line of `follow` enters, as a composition gives them for a raw cluster. */
  readonly comp: Composition;
  /** By index into `follow.loops`, for a turn: one composed crossing of the pair it was given up at. */
  readonly turns: ReadonlyMap<number, number>;
  /** By index into `follow.loops`, for a corner arc: one composed crossing of its pair. It is not given up to the supertile across: it closes with the arcs of the two supertiles round the vertex. */
  readonly arcs: ReadonlyMap<number, number>;
  /** By composed crossing taken off where a depoked line joins: that line (index into `follow.strands`) and the parameter of the join on it. */
  readonly joins: ReadonlyMap<number, { readonly index: number; readonly u: number }>;
  /** By composed crossing taken off: what it is part of at t = 1 (`Meet`). */
  readonly meets: ReadonlyMap<number, Meet>;
  /** The supertile's corners at t = 1, x, y each. */
  readonly corners: Float64Array;
}

/**
 * Where a crossing taken off is at t = 1: on a depoked line, where the two
 * lines joined there meet (`line`); in the run that became turn `index` of
 * `follow.loops` (`turn`), which is drawn where the supertile across has it
 * (`turnTargets` of `view/engine.ts`); in a corner arc, at its vertex
 * (`corner`); or on a run the joins close, carried by the mesh (`closed`). x, y: the point at t = 1 as drawn by this
 * supertile.
 */
export interface Meet { readonly kind: 'line' | 'turn' | 'corner' | 'closed'; readonly index: number; readonly x: number; readonly y: number }


/** Per point of a polyline, the share of its length up to there. */
function shares(xy: ArrayLike<number>, n: number): Float64Array {
  const out = new Float64Array(n);
  for (let i = 1; i < n; i++) out[i] = out[i - 1] + Math.hypot(xy[2 * i] - xy[2 * i - 2], xy[2 * i + 1] - xy[2 * i - 1]);
  const total = out[n - 1];
  for (let i = 1; i < n; i++) out[i] = total > 0 ? out[i] / total : i / (n - 1);
  return out;
}

type Piece = MorphLine['pieces'][number];

/** A composed line's points, pieces and piece starts, walked from `p` to its other end. */
function oriented(l: MorphLine, back: boolean): { from: number[]; to: number[]; starts: number[]; pieces: Piece[] } {
  const n = l.from.length / 2;
  const from: number[] = [], to: number[] = [];
  for (let i = 0; i < n; i++) { const k = back ? n - 1 - i : i; from.push(l.from[2 * k], l.from[2 * k + 1]); to.push(l.to[2 * k], l.to[2 * k + 1]); }
  const last = l.starts[l.starts.length - 1];
  const starts = back ? [...l.starts].reverse().map((s) => last - s) : [...l.starts];
  const pieces = back ? [...l.pieces].reverse().map((x) => ({ ...x, p: x.q, q: x.p })) : [...l.pieces];
  return { from, to, starts, pieces };
}

type Part = ReturnType<typeof oriented>;

/** Lengths of the parts of a run, by their points at t = 0. */
const lengthsOf = (run: readonly Part[]): number[] => run.map((r) => { let x = 0; for (let k = 2; k < r.from.length; k += 2) x += Math.hypot(r.from[k] - r.from[k - 2], r.from[k + 1] - r.from[k - 1]); return x; });

export function depokeCluster(c: MorphCluster, above: Above, straight: boolean, comp: Composition): DepokedCluster {
  const T = c.to, F = c.from;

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
  /** The composed lines from crossing `start`, end to end across the pairs taken off, until `stop` says so. */
  const walk = (start: number, stop: (x: number) => boolean): { run: Part[]; ins: number[]; outs: number[] } => {
    const run: Part[] = [], ins: number[] = [], outs: number[] = [];
    for (let cur = start, guard = 0; guard <= c.strands.length; guard++) {
      const i = byEnd.get(cur)!, s = c.strands[i], back = s.ends!.p !== cur;
      used.add(i);
      ins.push(cur);
      run.push(oriented(s, back));
      const x = back ? s.ends!.p : s.ends!.q;
      outs.push(x);
      if (stop(x)) break;
      cur = above.partner[x];
    }
    return { run, ins, outs };
  };

  const strands: DepokedLine[] = [], loops: DepokedLine[] = [];
  const follow = { strands: [] as MorphLine[], loops: [] as MorphLine[] };
  const turns = new Map<number, number>();
  const arcs = new Map<number, number>();
  const joins = new Map<number, { index: number; u: number }>();
  const meets = new Map<number, Meet>();
  /** Each crossing taken off along a run just added, with where its part ends at t = 1. */
  const meet = (kind: Meet['kind'], index: number, ins: readonly number[], outs: readonly number[], drawn: readonly DepokedLine[]): void => {
    const parts = drawn.slice(drawn.length - ins.length);
    parts.forEach((part, k) => {
      const n = part.to.length / 2;
      if (above.partner[ins[k]] >= 0) meets.set(ins[k], { kind, index, x: part.to[0], y: part.to[1] });
      if (above.partner[outs[k]] >= 0) meets.set(outs[k], { kind, index, x: part.to[2 * n - 2], y: part.to[2 * n - 1] });
    });
  };
  /**
   * One line of `follow` from a run of parts, and the parts drawn: `to` per
   * part (from its points and its share of the run), into `drawn`.
   */
  const add = (run: readonly Part[], loop: boolean, to: (r: Part, k: number, s0: number, s1: number) => { to: Float64Array; along: Float64Array | null }, drawn: DepokedLine[], line: number, ends: MorphLine['ends']): number => {
    const lengths = lengthsOf(run), whole = lengths.reduce((x, y) => x + y, 0);
    const index = loop ? follow.loops.length : follow.strands.length;
    const F2: number[] = [], T2: number[] = [], A: number[] = [], S: number[] = [], P: Piece[] = [];
    let before = 0, offset = 0;
    run.forEach((r, k) => {
      const n = r.from.length / 2;
      const s0 = whole > 0 ? before / whole : k / run.length, s1 = whole > 0 ? (before + lengths[k]) / whole : (k + 1) / run.length;
      before += lengths[k];
      const t = to(r, k, s0, s1);
      const colour = loop ? follow.strands.length + index : index;
      drawn.push({ from: Float64Array.from(r.from), to: t.to, starts: Int32Array.from(r.starts), line, colour, pick: { loop, index, f0: offset, f1: offset + n - 1 } });
      F2.push(...r.from); T2.push(...t.to);
      if (t.along) A.push(...t.along);
      r.starts.slice(0, -1).forEach((x) => S.push(offset + x));
      P.push(...r.pieces);
      offset += n;
    });
    S.push(offset - 1);
    // the last piece of each part runs on to the first point of the next part, across a pair taken off: that segment is not drawn
    const gaps = new Uint8Array(Math.max(0, offset - 1));
    let at = 0;
    run.forEach((r, k) => { at += r.from.length / 2; if (k + 1 < run.length) gaps[at - 1] = 1; });
    const ml: MorphLine = { from: Float64Array.from(F2), to: Float64Array.from(T2), starts: Int32Array.from(S), along: loop ? null : Float64Array.from(A), pieces: P, ends, gaps };
    (loop ? follow.loops : follow.strands).push(ml);
    return index;
  };

  const pt = [0, 0];
  const D = above.depoked;
  for (let d = 0; d < D.mate.length; d++) {
    const e = D.mate[d];
    if (!(e > d)) continue;
    const goal = above.at[e];
    const { run, ins, outs } = walk(above.at[d], (x) => x === goal);
    const a = end(above.at[d]), b = end(goal);
    const big = lineShape(a.x, a.y, b.x, b.y, a.nx, a.ny, b.nx, b.ny, sidesApart(a.j, b.j), straight);
    const shares0: number[] = [];
    const index = add(run, false, (r, k, s0, s1) => {
      const n = r.from.length / 2, along = shares(r.from, n), to = new Float64Array(2 * n), u = new Float64Array(n);
      for (let i = 0; i < n; i++) { u[i] = s0 + (s1 - s0) * along[i]; linePoint(big, u[i], pt, 0); to[2 * i] = pt[0]; to[2 * i + 1] = pt[1]; }
      // the depoked crossings, bit for bit
      if (k === 0) { const v = vertexOf(above.at[d]); to[0] = T[2 * v]; to[1] = T[2 * v + 1]; }
      if (k === run.length - 1) { const v = vertexOf(goal); to[2 * n - 2] = T[2 * v]; to[2 * n - 1] = T[2 * v + 1]; }
      shares0.push(s1);
      return { to, along: u };
    }, strands, d, { p: d, q: e });
    meet('line', index, ins, outs, strands);
    // where the line is joined: both crossings of each pair it runs across
    outs.slice(0, -1).forEach((x, k) => { joins.set(x, { index, u: shares0[k] }); joins.set(above.partner[x], { index, u: shares0[k] }); });
  }

  // turns: the lines joined round to the pair taken off last, which was then the turn, laid along its side between the places of its two crossings
  c.strands.forEach((s, i) => {
    if (used.has(i) || above.into[s.ends!.p] !== -1) return;
    let start = s.ends!.p;
    for (let x = s.ends!.p, guard = 0; guard <= c.strands.length; guard++) {
      if (above.when[x] > above.when[start]) start = x;
      const t = c.strands[byEnd.get(x)!], y = t.ends!.p === x ? t.ends!.q : t.ends!.p;
      x = above.partner[y];
      if (x === s.ends!.p) break;
    }
    const { run, ins, outs } = walk(start, (x) => above.partner[x] === start);
    const va = vertexOf(start), vb = vertexOf(above.partner[start]);
    if (above.corner[start]) {
      // a corner arc: its two crossings are on adjacent sides, either side of the corner they share
      const ja = edgeOfPos(o, start).j, jb = edgeOfPos(o, above.partner[start]).j;
      if ((ja + 1) % 6 !== jb && (jb + 1) % 6 !== ja) throw new Error(`corner arc between sides ${ja} and ${jb}`);
      const v = c.corners[(ja + 1) % 6 === jb ? jb : ja];
      const index = add(run, true, (r) => {
        const to = new Float64Array(r.from.length);
        for (let x = 0; x < to.length; x += 2) { to[x] = T[2 * v]; to[x + 1] = T[2 * v + 1]; }
        return { to, along: null };
      }, loops, -1, null);
      arcs.set(index, start);
      meet('corner', index, ins, outs, loops);
      return;
    }
    const index = add(run, true, (r, _k, s0, s1) => {
      const n = r.from.length / 2, along = shares(r.from, n), to = new Float64Array(2 * n);
      for (let x = 0; x < n; x++) {
        const u = s0 + (s1 - s0) * along[x];
        to[2 * x] = T[2 * va] + (T[2 * vb] - T[2 * va]) * u; to[2 * x + 1] = T[2 * va + 1] + (T[2 * vb + 1] - T[2 * va + 1]) * u;
      }
      return { to, along: null };
    }, loops, -1, null);
    turns.set(index, start);
    meet('turn', index, ins, outs, loops);
  });
  // runs the joins close: carried by the mesh
  const cellOf = new Map<number, MorphCell>(c.cells.map((x) => [x.slot, x]));
  const carried = (r: Part): { to: Float64Array; along: null } => {
    const to = new Float64Array(r.from.length);
    r.pieces.forEach((piece, k) => {
      const cell = cellOf.get(piece.slot)!;
      for (let x = r.starts[k]; x <= r.starts[k + 1]; x++) carry(F, T, cell, r.from[2 * x], r.from[2 * x + 1], to, 2 * x);
    });
    return { to, along: null };
  };
  c.strands.forEach((s, i) => {
    if (used.has(i)) return;
    const first = s.ends!.p;
    const { run, ins, outs } = walk(first, (x) => above.partner[x] === first);
    meet('closed', add(run, true, (r) => carried(r), loops, -1, null), ins, outs, loops);
  });
  // circuits closed inside
  for (const l of c.loops) add([oriented(l, false)], true, (r) => ({ to: Float64Array.from(r.to), along: null }), loops, -1, null);

  const routes = follow.strands.map((l) => ({ from: l.ends!.p, to: l.ends!.q, enters: l.pieces.map((x) => ({ slot: x.slot, pos: x.p })) }));
  const circuits = follow.loops.map((l) => l.pieces.map((x) => ({ slot: x.slot, pos: x.p })));
  const corners = new Float64Array(12);
  c.corners.forEach((v, j) => { corners[2 * j] = T[2 * v]; corners[2 * j + 1] = T[2 * v + 1]; });
  return { strands, loops, follow, comp: { parent: comp.parent, kids: comp.kids, border: [], welds: [], routes, circuits }, turns, arcs, joins, meets, corners };
}
