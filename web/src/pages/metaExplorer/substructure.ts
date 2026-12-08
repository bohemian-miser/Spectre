/**
 * Sets of metatile lines that repeat level after level while the rest of the
 * metatile does not.
 *
 * **Family.** Two lines of the level-n metatiles are in one family when a
 * strand can pass from one to the other: a line's two ends are joined, and
 * crossing i of the m on an edge is joined to crossing m − 1 − i of every
 * edge that can lie against it in the tiling (`adjacencies`). A family is
 * closed under both, so in every tiling a strand that is on a line of the
 * family at level n stays on lines of the family. A set of lines that is not
 * a union of families has a line that runs, somewhere, into a line outside
 * the set.
 *
 * **Tile.** A family's lines alone, on each of the nine types, with the
 * crossings counted again along each edge, are a border set like any other
 * (`State`): edges that meet have the same number of crossings, in reverse
 * order. So `step` applies to it, and gives exactly the lines of the next
 * level that are made of the family's lines. Every family of level n + 1 is
 * made of the lines of one family of level n (`below`).
 *
 * **Recurring.** A family F of level n recurs with period p when some family
 * of level n + p made of F's lines has the same tile as F. Its own lines p
 * levels up are then made the same way, so it recurs at n + 2p, n + 3p and
 * every level after: the tile made of the family's lines alone can be
 * substituted for ever. `proves` checks that from the tile alone.
 *
 * **The same pieces, or longer lines.** When every line of the copy is one
 * line of F, the family is the same pieces of strand at every level: short
 * lines that sit on a border of every level. When a line of the copy is
 * several lines of F joined, the lines get longer every period without
 * bound, as the infinite line's do (`growth`).
 *
 * **Several families together.** Take a set of families whose lines p levels
 * up hold a set with the same tile. Each family of the upper set lies over
 * one family of the lower set, and the two sets match family for family, so
 * following "lies over" round the finite set comes back to some family: that
 * one recurs alone, with a period that is a multiple of p. So a set that
 * repeats exists exactly when a single family recurs, and it has lines that
 * get longer only if a recurring family in it does.
 *
 * Nothing is searched from the bottom: the families of each level are read
 * off that level's borders, and a family is compared with the families it is
 * made of.
 *
 * docs/research/repeating-substructures/MATHS.md has the same objects under
 * other names: a family is a component (D7), a union of families a closed
 * marking (D2), a family's tile its restricted metatile (D4), and `settles`
 * is D5 for the marking that is one family.
 */
import { HEX_TYPES, childType, edgeParts, type HexType } from '../../core';
import { neighboursByEdge } from '../harmonicProof/adjacency';
import { offsets } from '../harmonicProof/simulation';
import { stepBorders } from '../period/fastStep';
import { baseState, type Border, type State } from '../period/period';

type Neighbours = Map<string, { U: HexType; jj: number }[]>;

let NEIGHBOURS: Neighbours | null = null;
const neighbours = (): Neighbours => (NEIGHBOURS ??= neighboursByEdge());

export interface Families {
  /** By type, by border position: the family of the line that ends there. */
  readonly of: Readonly<Record<HexType, Int32Array>>;
  readonly count: number;
  /** By family: its lines in all nine types. */
  readonly lines: Int32Array;
}

/** The families of one level's borders. */
export function families(state: State, nb: Neighbours = neighbours()): Families {
  const base = {} as Record<HexType, number>;
  let total = 0;
  for (const T of HEX_TYPES) { base[T] = total; total += state[T].mate.length; }
  const up = new Int32Array(total);
  for (let i = 0; i < total; i++) up[i] = i;
  const find = (x: number): number => {
    let r = x;
    while (up[r] !== r) r = up[r];
    while (up[x] !== r) { const next = up[x]; up[x] = r; x = next; }
    return r;
  };
  const join = (a: number, b: number): void => { const x = find(a), y = find(b); if (x !== y) up[x] = y; };
  for (const T of HEX_TYPES) {
    const b = state[T], o = offsets(b);
    for (let p = 0; p < b.mate.length; p++) join(base[T] + p, base[T] + b.mate[p]);
    for (let j = 0; j < 6; j++) {
      const m = b.perEdge[j];
      if (m === 0) continue;
      for (const { U, jj } of nb.get(`${T}.${j}`) ?? []) {
        const u = state[U];
        if (u.perEdge[jj] !== m) throw new Error(`${T}.${j} has ${m} crossings and ${U}.${jj}, which meets it, ${u.perEdge[jj]}`);
        const uo = offsets(u);
        for (let i = 0; i < m; i++) join(base[T] + o[j] + i, base[U] + uo[jj] + (m - 1 - i));
      }
    }
  }
  const name = new Map<number, number>();
  const of = {} as Record<HexType, Int32Array>;
  for (const T of HEX_TYPES) {
    const ids = new Int32Array(state[T].mate.length);
    for (let p = 0; p < ids.length; p++) {
      const r = find(base[T] + p);
      let id = name.get(r);
      if (id === undefined) name.set(r, (id = name.size));
      ids[p] = id;
    }
    of[T] = ids;
  }
  const lines = new Int32Array(name.size);
  for (const T of HEX_TYPES) for (let p = 0; p < of[T].length; p++) if (state[T].mate[p] > p) lines[of[T][p]]++;
  return { of, count: name.size, lines };
}

/** The borders with only the crossings `keep` allows, counted again along each edge. `keep` must hold for both ends of a line or neither. */
export function restrict(state: State, keep: (T: HexType, pos: number) => boolean): State {
  const out = {} as Record<HexType, Border>;
  for (const T of HEX_TYPES) {
    const b = state[T], o = offsets(b);
    const rank = new Int32Array(b.mate.length).fill(-1);
    const perEdge = [0, 0, 0, 0, 0, 0];
    let n = 0;
    for (let j = 0; j < 6; j++) for (let p = o[j]; p < o[j + 1]; p++) if (keep(T, p)) { rank[p] = n++; perEdge[j]++; }
    const mate = new Int32Array(n);
    const chords = new Float64Array(n);
    for (let p = 0; p < rank.length; p++) {
      if (rank[p] < 0) continue;
      if (rank[b.mate[p]] < 0) throw new Error(`${T}: a line has one end kept and one dropped`);
      mate[rank[p]] = rank[b.mate[p]];
      chords[rank[p]] = b.chords[p];
    }
    out[T] = { perEdge, mate, chords };
  }
  return out;
}

/** A border set as text: per type, the crossings on each edge and each crossing's mate. Equal text, equal metatiles. */
export const tileKey = (state: State): string => HEX_TYPES.map((T) => `${state[T].perEdge.join(',')}|${state[T].mate.join(',')}`).join(';');

/** Lines per type, in `HEX_TYPES` order. */
export const sizes = (state: State): number[] => HEX_TYPES.map((T) => state[T].mate.length / 2);

/** Each line's two ends as edge, crossing, edge, crossing; per type in `HEX_TYPES` order. */
export function linesOf(state: State): number[][][] {
  return HEX_TYPES.map((T) => {
    const b = state[T], o = offsets(b);
    const edge = (p: number): number => { let j = 0; while (p >= o[j + 1]) j++; return j; };
    const out: number[][] = [];
    for (let p = 0; p < b.mate.length; p++) {
      const q = b.mate[p];
      if (q > p) out.push([edge(p), p - o[edge(p)], edge(q), q - o[edge(q)]]);
    }
    return out;
  });
}

/** One level's crossings listed family by family: per type, `at[start[f]]` to `at[start[f + 1] − 1]` are family f's border positions, ascending. */
interface Members {
  readonly start: Readonly<Record<HexType, Int32Array>>;
  readonly at: Readonly<Record<HexType, Int32Array>>;
  /** By type and position: the crossing's index among its family's on that type. */
  readonly rank: Readonly<Record<HexType, Int32Array>>;
}

function membersOf(f: Families): Members {
  const start = {} as Record<HexType, Int32Array>, at = {} as Record<HexType, Int32Array>, rank = {} as Record<HexType, Int32Array>;
  for (const T of HEX_TYPES) {
    const ids = f.of[T];
    const st = new Int32Array(f.count + 1);
    for (let p = 0; p < ids.length; p++) st[ids[p] + 1]++;
    for (let c = 0; c < f.count; c++) st[c + 1] += st[c];
    const fill = st.slice(0, f.count), list = new Int32Array(ids.length), rk = new Int32Array(ids.length);
    for (let p = 0; p < ids.length; p++) { rk[p] = fill[ids[p]] - st[ids[p]]; list[fill[ids[p]]++] = p; }
    start[T] = st; at[T] = list; rank[T] = rk;
  }
  return { start, at, rank };
}

/** One family's lines alone: `restrict` to the family, in time proportional to its size. */
function tileOf(state: State, m: Members, family: number): State {
  const out = {} as Record<HexType, Border>;
  for (const T of HEX_TYPES) {
    const b = state[T], o = offsets(b), rank = m.rank[T];
    const lo = m.start[T][family], n = m.start[T][family + 1] - lo;
    const perEdge = [0, 0, 0, 0, 0, 0];
    const mate = new Int32Array(n), chords = new Float64Array(n);
    let j = 0;
    for (let k = 0; k < n; k++) {
      const p = m.at[T][lo + k];
      while (p >= o[j + 1]) j++;
      perEdge[j]++;
      mate[k] = rank[b.mate[p]];
      chords[k] = b.chords[p];
    }
    out[T] = { perEdge, mate, chords };
  }
  return out;
}

/** `tileKey(tileOf(state, m, family))`, written straight from the borders. */
function familyKey(state: State, m: Members, family: number): string {
  let out = '';
  for (const T of HEX_TYPES) {
    const b = state[T], o = offsets(b), rank = m.rank[T], at = m.at[T];
    const lo = m.start[T][family], hi = m.start[T][family + 1];
    if (out) out += ';';
    if (lo === hi) { out += '0,0,0,0,0,0|'; continue; }
    const perEdge = [0, 0, 0, 0, 0, 0];
    let mates = '', j = 0;
    for (let k = lo; k < hi; k++) {
      const p = at[k];
      while (p >= o[j + 1]) j++;
      perEdge[j]++;
      mates += k === lo ? rank[b.mate[p]] : `,${rank[b.mate[p]]}`;
    }
    out += `${perEdge.join(',')}|${mates}`;
  }
  return out;
}

/** The families of a border set, with each one's tile as `tileKey` text. */
function tilesByKey(state: State): { f: Families; m: Members; keyOf: (family: number) => string } {
  const f = families(state), m = membersOf(f);
  return { f, m, keyOf: (family) => familyKey(state, m, family) };
}

export interface Proof {
  /** p steps up, one of the tile's families has the same tile. */
  readonly recurs: boolean;
  /** That family is all there is p steps up: nothing else grows beside it. */
  readonly whole: boolean;
  /** Families p steps up with this tile. */
  readonly copies: number;
  /**
   * Lines of the tile per line of the copy made of them, the largest over
   * the copies. 1: every line p steps up is one line of the tile, the same
   * piece of strand at every level. More than 1: the lines get longer every
   * period, without bound.
   */
  readonly growth: number;
}

/** Whether the tile recurs with period p by its own substitution. */
export function proves(tile: State, p: number): Proof {
  const key = tileKey(tile);
  const want = sizes(tile).reduce((x, y) => x + y, 0);
  // each line counted as one piece, so `chords` p steps up counts the tile's lines on each line
  let s = Object.fromEntries(HEX_TYPES.map((T) => [T, { ...tile[T], chords: new Float64Array(tile[T].mate.length).fill(1) }])) as unknown as State;
  for (let k = 0; k < p; k++) s = stepBorders(s);
  const { f, m, keyOf } = tilesByKey(s);
  let copies = 0, growth = 0;
  for (let c = 0; c < f.count; c++) {
    if (f.lines[c] !== want || keyOf(c) !== key) continue;
    copies++;
    const t = tileOf(s, m, c);
    let pieces = 0;
    for (const T of HEX_TYPES) for (const x of t[T].chords) pieces += x;
    growth = Math.max(growth, pieces / (2 * want));
  }
  return { recurs: copies > 0, whole: copies === 1 && f.count === 1, copies, growth };
}

/**
 * Whether everything made of the tile's lines repeats, not only one family
 * of it: the tile stepped level after level comes back to an earlier
 * border set. `after` is the number of steps before the first set that
 * comes back and `period` the steps between. Null when it has not by
 * `maxSteps` steps or has passed `maxLines` lines: the tile's lines make
 * more and more lines beside its copy.
 */
export function settles(tile: State, maxSteps = 16, maxLines = 4000): { after: number; period: number } | null {
  const seen = [tileKey(tile)];
  let s = tile;
  for (let k = 1; k <= maxSteps; k++) {
    s = stepBorders(s);
    if (sizes(s).reduce((a, b) => a + b, 0) > maxLines) return null;
    const key = tileKey(s);
    const was = seen.indexOf(key);
    if (was >= 0) return { after: was, period: k - was };
    seen.push(key);
  }
  return null;
}

export interface Recurring {
  /** The shortest period. */
  readonly period: number;
  /** The lowest level with a family that has one of the cycle's tiles. */
  readonly firstLevel: number;
  /** One such family of `firstLevel`. */
  readonly family: number;
  /** The tiles of one period, from `firstLevel` up; `tiles[k]` is the family's tile at `firstLevel + k`, and again every `period` levels. */
  readonly tiles: readonly State[];
  /** By level from `firstLevel` to the last level built: the families of that level with the cycle's tile for that level. */
  readonly at: readonly (readonly number[])[];
  /** A period up, the tile's lines make this family alone. */
  readonly whole: boolean;
  /** Families a period up with the same tile. */
  readonly copies: number;
  /** All the lines made of the family's lines repeat (`settles`); null when they keep growing in number. */
  readonly settles: { readonly after: number; readonly period: number } | null;
  /** Lines of the family per line of its copy a period up (`Proof.growth`). 1: the same pieces of strand at every level. */
  readonly growth: number;
  /** At `firstLevel`, some crossing of another family lies between two of this one's on an edge. */
  readonly interleaved: boolean;
  /** At `firstLevel`, the metatiles have lines outside this family. */
  readonly partial: boolean;
}

/** A combination's line families level by level. */
export class Substructures {
  private readonly states: State[];
  private readonly fams: Families[] = [];
  private readonly downs: Int32Array[] = [];
  private readonly lists: Members[] = [];
  private readonly keys = new Map<number, string>();

  constructor(readonly rule: readonly number[], readonly combo: string) {
    this.states = [baseState([...rule], [...combo].map(Number))];
  }

  /** Every type's border at a level. */
  state(level: number): State {
    while (this.states.length <= level) this.states.push(stepBorders(this.states[this.states.length - 1]));
    return this.states[level];
  }

  families(level: number): Families {
    while (this.fams.length <= level) this.fams.push(families(this.state(this.fams.length)));
    return this.fams[level];
  }

  /** By family of `level` (≥ 1): the family of `level − 1` whose lines it is made of. */
  below(level: number): Int32Array {
    while (this.downs.length <= level) {
      const L = this.downs.length;
      if (L === 0) { this.downs.push(new Int32Array(0)); continue; }
      const hi = this.families(L), lo = this.families(L - 1);
      const down = new Int32Array(hi.count).fill(-1);
      const prev = this.state(L - 1);
      for (const T of HEX_TYPES) {
        // the parent's border in order: each edge's parts, each child edge against its own direction (`compose`)
        let p = 0;
        for (let j = 0; j < 6; j++) for (const part of edgeParts(T, j)) {
          const kid = childType(T, part.s)!, o = offsets(prev[kid]);
          for (let q = o[part.e + 1] - 1; q >= o[part.e]; q--, p++) {
            const under = lo.of[kid][q], f = hi.of[T][p];
            if (down[f] < 0) down[f] = under;
            else if (down[f] !== under) throw new Error(`level ${L}: a family is made of lines of two families`);
          }
        }
        if (p !== hi.of[T].length) throw new Error(`level ${L}: ${T}'s border is not its children's edges`);
      }
      this.downs.push(down);
    }
    return this.downs[level];
  }

  private members(level: number): Members {
    while (this.lists.length <= level) this.lists.push(membersOf(this.families(this.lists.length)));
    return this.lists[level];
  }

  /** The family's border positions on each type (`HEX_TYPES` order), ascending. */
  positions(level: number, family: number): number[][] {
    const m = this.members(level);
    return HEX_TYPES.map((T) => [...m.at[T].subarray(m.start[T][family], m.start[T][family + 1])]);
  }

  /** The family's lines alone. */
  tile(level: number, family: number): State {
    return tileOf(this.state(level), this.members(level), family);
  }

  key(level: number, family: number): string {
    const k = level * 16777216 + family;
    let t = this.keys.get(k);
    if (t === undefined) this.keys.set(k, (t = familyKey(this.state(level), this.members(level), family)));
    return t;
  }

  private sameTile(a: number, fa: number, b: number, fb: number): boolean {
    if (this.families(a).lines[fa] !== this.families(b).lines[fb]) return false;
    return this.key(a, fa) === this.key(b, fb);
  }

  /** Whether a crossing outside the family lies between two of its crossings on some edge. */
  interleaved(level: number, family: number): boolean {
    const state = this.state(level);
    return this.positions(level, family).some((ps, t) => {
      const o = offsets(state[HEX_TYPES[t]]);
      let j = 0;
      for (let k = 1; k < ps.length; k++) {
        while (ps[k - 1] >= o[j + 1]) j++;
        if (ps[k] < o[j + 1] && ps[k] !== ps[k - 1] + 1) return true;
      }
      return false;
    });
  }

  /**
   * A looser look than `recurring`, with no tiles compared. `same` counts
   * the pairs of a family of a level up to `top` and a family it lies over,
   * any number of levels down, with the same number of lines on every type;
   * `longer` counts those where the upper family's longest line passes more
   * tiles than the lower one's. A line that is one line of the family below
   * is no longer than that family's longest, so a family whose lines stay
   * the same pieces is never counted in `longer`; one that recurs with lines
   * that get longer is, whatever the period and whether or not its tile
   * comes back exactly. A pair can also be counted in the first levels,
   * before a combination's lines stop growing (128 · 011010000 has one).
   */
  longerOver(top: number): { same: number; longer: number } {
    const counts: string[][] = [], longest: Float64Array[] = [];
    for (let L = 0; L <= top; L++) {
      const f = this.families(L), state = this.state(L);
      const perType = new Int32Array(f.count * HEX_TYPES.length), most = new Float64Array(f.count);
      HEX_TYPES.forEach((T, t) => {
        const ids = f.of[T], passes = state[T].chords;
        for (let p = 0; p < ids.length; p++) {
          perType[ids[p] * HEX_TYPES.length + t]++;
          if (passes[p] > most[ids[p]]) most[ids[p]] = passes[p];
        }
      });
      counts.push(Array.from({ length: f.count }, (_, c) => perType.subarray(c * HEX_TYPES.length, (c + 1) * HEX_TYPES.length).join()));
      longest.push(most);
    }
    let same = 0, longer = 0;
    for (let hi = 1; hi <= top; hi++) {
      for (let c = 0; c < counts[hi].length; c++) {
        let under = c;
        for (let p = 1; p <= hi; p++) {
          under = this.below(hi - p + 1)[under];
          if (counts[hi][c] !== counts[hi - p][under]) continue;
          same++;
          if (longest[hi][c] > longest[hi - p][under]) longer++;
        }
      }
    }
    return { same, longer };
  }

  /**
   * Every recurring family in levels 0 to `top`, with periods up to
   * `maxPeriod` (every period that fits, unless given): a family of level n + p made of the lines of a family of
   * level n with the same tile. Families that are one cycle at different
   * levels are reported once.
   */
  recurring(top: number, maxPeriod = top): Recurring[] {
    const found = new Map<string, { period: number; level: number; family: number; cycle: string[] }>();
    for (let hi = 1; hi <= top; hi++) {
      const count = this.families(hi).count;
      for (let c = 0; c < count; c++) {
        let under = c;
        const chain: [number, number][] = [[hi, c]];
        for (let p = 1; p <= maxPeriod && hi - p >= 0; p++) {
          under = this.below(hi - p + 1)[under];
          if (this.sameTile(hi, c, hi - p, under)) {
            // the tiles at levels hi − p, hi − p + 1, …, hi − 1: the tile at hi is the tile at hi − p
            const cycle = chain.map(([L, f]) => this.key(L, f)).reverse();
            cycle.unshift(cycle.pop()!);
            const id = [...cycle].sort()[0];
            const was = found.get(id);
            if (!was || hi - p < was.level) found.set(id, { period: p, level: hi - p, family: under, cycle });
            break;
          }
          chain.push([hi - p, under]);
        }
      }
    }
    const out: Recurring[] = [];
    for (const hit of found.values()) {
      const at: number[][] = [];
      const tiles: State[] = [];
      for (let k = 0; k < hit.period; k++) tiles.push(k === 0 ? this.tile(hit.level, hit.family) : null as unknown as State);
      const lines0 = this.families(hit.level).lines[hit.family];
      const want: number[] = [lines0];
      // lines in the cycle's tile at each phase, from the chain that found it
      {
        let s = tiles[0];
        for (let k = 1; k < hit.period; k++) {
          s = stepBorders(s);
          const { f, m, keyOf } = tilesByKey(s);
          for (let c = 0; c < f.count; c++) if (keyOf(c) === hit.cycle[k]) { tiles[k] = tileOf(s, m, c); break; }
          if (!tiles[k]) throw new Error('a tile of the cycle is not made by the one before it');
          want.push(sizes(tiles[k]).reduce((x, y) => x + y, 0));
          s = tiles[k];
        }
      }
      for (let L = hit.level; L <= top; L++) {
        const phase = (L - hit.level) % hit.period;
        const f = this.families(L);
        const here: number[] = [];
        for (let c = 0; c < f.count; c++) if (f.lines[c] === want[phase] && this.key(L, c) === hit.cycle[phase]) here.push(c);
        at.push(here);
      }
      const proof = proves(tiles[0], hit.period);
      if (!proof.recurs) throw new Error('a family recurs in the metatiles and not by its own substitution');
      out.push({
        period: hit.period,
        firstLevel: hit.level,
        family: hit.family,
        tiles,
        at,
        whole: proof.whole,
        copies: proof.copies,
        settles: settles(tiles[0]),
        growth: proof.growth,
        interleaved: this.interleaved(hit.level, hit.family),
        partial: this.families(hit.level).count > 1,
      });
    }
    const total = (r: Recurring): number => sizes(r.tiles[0]).reduce((x, y) => x + y, 0);
    return out.sort((a, b) => a.firstLevel - b.firstLevel || a.period - b.period || total(a) - total(b));
  }
}
