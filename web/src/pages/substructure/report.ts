/**
 * Every number docs/research/repeating-substructures/MATHS.md quotes about
 * long lines, for one rule and combination, levels 0 to `top`.
 */
import { HEX_TYPES, type HexType } from '../../core';
import { adjacencies, neighboursByEdge } from '../harmonicProof/adjacency';
import { baseState, sameBorder, step, type State } from '../period/period';
import { components, countMarks, edgeKey, largestClosed, longest, sparseEdges } from './maths';
import { Decomposer, bundles, isThrough, linesOf, ranked, ranks, recurrence, skeleton, topMatch, type Line } from './longLines';
import { poked } from './poked';

const NB = neighboursByEdge(adjacencies());

export interface Wide {
  /** The two edges, the tiles passed and how many lines of the type pass more. */
  readonly pair: string;
  readonly tiles: number;
  readonly tilesRank: number;
  /** Its pieces two levels down: how many, how many join two edges, how many are among the 3 widest or 3 longest of their own metatile, and the share of the line's tiles those carry (percent). */
  readonly pieces: number;
  readonly throughPieces: number;
  readonly widePieces: number;
  readonly wideShare: number;
  readonly longPieces: number;
  readonly longShare: number;
  /** Over both ends and every type that can lie across: the lines it meets; how many are among the 3 widest through lines of their metatile; how many are U-turns; the most tiles any passes. */
  readonly met: number;
  readonly metWide: number;
  readonly metTurns: number;
  readonly metTiles: number;
}

export interface TypeReport {
  /** By level: lines; lines joining two edges; bundles. */
  readonly lines: number[];
  readonly through: number[];
  readonly bundles: number[];
  /** By level n: the largest k whose k longest lines match level n − 2 (and n − 1), ranked by tiles and by span; −1 where there is no such level. */
  readonly tiles2: number[];
  readonly tiles1: number[];
  readonly span2: number[];
  readonly span1: number[];
  /** By level n: through lines of level n − 2 found again widest first (k of them), the largest move of an end (×10⁴, rounded), and the tile growth (×10, rounded). */
  readonly again2: { k: number; drift: number; growth: [number, number] }[];
  readonly again1: number[];
  /** By level: lines per pair of edges, as "ab:count". */
  readonly skeleton: string[];
  /** By level: free crossings per edge; whether the poked metatile equals the one two levels (one level) down. */
  readonly free: string[];
  readonly pokedSame2: boolean[];
  readonly pokedSame1: boolean[];
  /** By level: the most tiles and the most pokes on one poked line. */
  readonly pokedTiles: number[];
  readonly pokedPokes: number[];
  /** By level (from 3): the 3 widest through lines. */
  readonly wide: Wide[][];
}

export interface Report {
  readonly crossings: number[];
  readonly onDense: number[];
  readonly longest: number[];
  /** By level: crossings in the largest closed marking on sparse edges, its components, its longest line. */
  readonly closed: { kept: number; components: number; longest: number }[];
  readonly types: Record<HexType, TypeReport>;
}

export function levelsOf(rule: readonly number[], combo: string, top: number): State[] {
  const st: State[] = [baseState(rule, [...combo].map(Number))];
  for (let n = 1; n <= top; n++) st.push(step(st[n - 1]).state);
  return st;
}

const maxOf = (xs: ArrayLike<number>): number => { let m = 0; for (let i = 0; i < xs.length; i++) if (xs[i] > m) m = xs[i]; return m; };

export function report(st: readonly State[]): Report {
  const { sparse } = sparseEdges();
  const dec = new Decomposer(st);
  const pk = st.map(poked);
  const offs = st.map((s) => Object.fromEntries(HEX_TYPES.map((T) => { const o = [0]; for (const m of s[T].perEdge) o.push(o[o.length - 1] + m); return [T, o]; })) as Record<HexType, number[]>);
  const memo = <V>(f: (n: number, T: HexType) => V): ((n: number, T: HexType) => V) => {
    const m = new Map<string, V>();
    return (n, T) => { const k = `${n}.${T}`; if (!m.has(k)) m.set(k, f(n, T)); return m.get(k)!; };
  };
  const lineAt = memo((n, T) => new Map(linesOf(st[n][T]).map((l) => [l.p, l])));
  const rankSpan = memo((n, T) => ranks(st[n][T], 'span'));
  const rankTiles = memo((n, T) => ranks(st[n][T], 'tiles'));
  const wideThrough = memo((n, T) => ranked(st[n][T], 'span', isThrough).lines);
  const wide3 = memo((n, T) => new Set(wideThrough(n, T).slice(0, 3).map((l) => l.p)));

  const types = {} as Record<HexType, TypeReport>;
  for (const T of HEX_TYPES) {
    const at = <V>(from: number, none: V, f: (n: number) => V): V[] => st.map((_, n) => (n >= from ? f(n) : none));
    const wide: Wide[][] = at(3, [] as Wide[], (n) => wideThrough(n, T).slice(0, 3).map((l: Line): Wide => {
      const ps = dec.pieces(n, T, l.p, 2).map((x) => ({ line: lineAt(n - 2, x.type).get(x.p)!, rs: rankSpan(n - 2, x.type).get(x.p)!, rt: rankTiles(n - 2, x.type).get(x.p)! }));
      const share = (xs: typeof ps): number => Math.round((100 * xs.reduce((a, x) => a + x.line.tiles, 0)) / l.tiles);
      const widePieces = ps.filter((x) => x.rs < 3), longPieces = ps.filter((x) => x.rt < 3);
      let met = 0, metWide = 0, metTurns = 0, metTiles = 0;
      const b = st[n][T], o = offs[n][T];
      for (const [p, e] of [[l.p, l.a], [l.q, l.b]] as const) {
        for (const { U, jj } of NB.get(edgeKey(T, e)) ?? []) {
          const q = offs[n][U][jj] + b.perEdge[e] - 1 - (p - o[e]);
          const lo = Math.min(q, st[n][U].mate[q]), other = lineAt(n, U).get(lo)!;
          met++;
          if (wide3(n, U).has(lo)) metWide++;
          if (other.a === other.b) metTurns++;
          metTiles = Math.max(metTiles, other.tiles);
        }
      }
      return { pair: `${l.a}${l.b}`, tiles: l.tiles, tilesRank: rankTiles(n, T).get(l.p)!, pieces: ps.length, throughPieces: ps.filter((x) => x.line.a !== x.line.b).length,
        widePieces: widePieces.length, wideShare: share(widePieces), longPieces: longPieces.length, longShare: share(longPieces), met, metWide, metTurns, metTiles };
    }));
    types[T] = {
      lines: at(0, 0, (n) => st[n][T].mate.length / 2),
      through: at(0, 0, (n) => wideThrough(n, T).length),
      bundles: at(0, 0, (n) => bundles(st[n][T]).length),
      tiles2: at(2, -1, (n) => topMatch(st[n - 2][T], st[n][T], 'tiles')),
      tiles1: at(1, -1, (n) => topMatch(st[n - 1][T], st[n][T], 'tiles')),
      span2: at(2, -1, (n) => topMatch(st[n - 2][T], st[n][T], 'span')),
      span1: at(1, -1, (n) => topMatch(st[n - 1][T], st[n][T], 'span')),
      again2: at(2, { k: -1, drift: 0, growth: [0, 0] as [number, number] }, (n) => {
        const r = recurrence(st[n - 2][T], st[n][T]);
        return { k: r.k, drift: Math.round(r.drift * 1e4), growth: [Math.round(r.growth[0] * 10), Math.round(r.growth[1] * 10)] as [number, number] };
      }),
      again1: at(1, -1, (n) => recurrence(st[n - 1][T], st[n][T]).k),
      skeleton: at(0, '', (n) => {
        const sk = skeleton(st[n][T]), out: string[] = [];
        for (let a = 0; a < 6; a++) for (let c = a + 1; c < 6; c++) if (sk[a][c]) out.push(`${a}${c}:${sk[a][c]}`);
        return out.join(' ');
      }),
      free: at(0, '', (n) => pk[n][T].border.perEdge.join(',')),
      pokedSame2: at(2, false, (n) => sameBorder(pk[n - 2][T].border, pk[n][T].border)),
      pokedSame1: at(1, false, (n) => sameBorder(pk[n - 1][T].border, pk[n][T].border)),
      pokedTiles: at(0, 0, (n) => maxOf(pk[n][T].border.chords)),
      pokedPokes: at(0, 0, (n) => maxOf(pk[n][T].pokes)),
      wide,
    };
  }
  return {
    crossings: st.map((s) => HEX_TYPES.reduce((a, T) => a + s[T].mate.length, 0)),
    onDense: st.map((s) => HEX_TYPES.reduce((a, T) => a + s[T].perEdge.reduce((x, m, j) => x + (sparse.has(edgeKey(T, j)) ? 0 : m), 0), 0)),
    longest: st.map((s) => Math.max(...HEX_TYPES.map((T) => maxOf(s[T].chords)))),
    closed: st.map((s) => {
      const c = components(s, sparse);
      return { kept: countMarks(largestClosed(s, sparse)), components: c.count, longest: maxOf(longest(s, c.labels, c.count)) };
    }),
    types,
  };
}

/** The through lines of level n that `recurrence` pairs with level n − 2, as lower-end positions. */
export function matchedAgain(st: readonly State[], n: number, T: HexType): Set<number> {
  if (n < 2) return new Set();
  const k = recurrence(st[n - 2][T], st[n][T]).k;
  return new Set(ranked(st[n][T], 'span', isThrough).lines.slice(0, k).map((l) => l.p));
}

