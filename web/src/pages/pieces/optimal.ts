/**
 * Circuits' turn words cut for the least cost: most saving first, then an
 * optimal cut.
 *
 * Cost is what `sizes.ts` counts: symbols × log2(3 + 4 × pieces), a symbol
 * being a letter, a piece or a repeat count, in the circuits' rows and the
 * definitions. Three or more equal neighbours are written once with a count
 * (two symbols). The cost of a symbol depends on the number of pieces only,
 * not on how often each is written, so for a fixed dictionary the cheapest
 * program has the fewest symbols and one pass of cutting finds it.
 *
 * Candidates are the maximal repeats of the circuits' rings: stretches with
 * two copies (in any drawing, in one ring or two) that cannot be made a
 * letter longer on either side without losing a copy or a copy that clears
 * the others.
 *
 * Given a dictionary, every ring and every piece is cut by dynamic
 * programming: the fewest symbols to reach each letter, a step being a
 * letter, a piece of the dictionary in any drawing, or a run of three or
 * more of one. A piece is written in shorter pieces. A ring is read from
 * its start or from where one of its longest pieces starts, whichever is
 * cheapest (`starts`), or from every letter (`everyStart`). A ring that has
 * slices (`slicesOf` in `repeats/structure.ts`) is read from its first, no
 * step passing the end of a slice, and each slice is a piece of its row.
 *
 * The dictionary starts empty. Each round, every candidate's saving is
 * estimated from the present cut (each copy that clears the others, taken as
 * one symbol in place of what its letters cost now, less its definition),
 * the `TRIED` best are added in turn and everything re-cut, and the one
 * that leaves the cost least stays, even when the cost goes up: a first
 * piece doubles the cost of every symbol, and may only pay with a second.
 * Pieces then written less than twice are dropped and everything re-cut.
 * The rounds end `PATIENCE` rounds after the last that reached a new least
 * cost, and the dictionary of that round is the answer.
 *
 * `exhaustive` tries every dictionary of maximal repeats instead, smallest
 * first, for as long as a dictionary of that size could still cost less
 * than the best found (a piece costs at least two symbols to define, a
 * row at least two), or until its budget of dictionaries runs out.
 */
import { Windows } from '../repeats/repeats';
import { slicesOf, type Slices } from '../repeats/structure';
import { Dictionary, draw, least, type Grammar, type Item } from './grammar';
import { bitsOf } from './sizes';
import { wound } from './together';

/** Candidates added and re-cut each round. */
const TRIED = 6;
/** Rounds gone on with after the last new least cost. */
const PATIENCE = 8;
/** Starts a ring is read from when cut. */
const STARTS = 6;

export interface Copy { readonly m: number; readonly start: number; readonly d: number }

export interface Candidate {
  readonly length: number;
  /** Every copy, overlapping or not; the first is drawn forwards. */
  readonly copies: readonly Copy[];
}

/** The maximal repeats of rings, shortest first, each of at least `min` letters. */
export function maximalRepeats(words: readonly string[], min = 2): Candidate[] {
  const rings = words.map((w) => new Windows(w, true));
  interface Group { readonly at: Copy[]; clear: number }
  const table = (len: number): { by: Map<number, Group>; keyAt: (m: number, i: number) => number } => {
    const by = new Map<number, Group>();
    rings.forEach((w, m) => {
      if (w.n < len) return;
      for (let i = 0; i < w.n; i++) {
        const k = w.key(i, len);
        const g = by.get(k);
        if (g) g.at.push({ m, start: i, d: 0 }); else by.set(k, { at: [{ m, start: i, d: 0 }], clear: 0 });
      }
    });
    for (const g of by.values()) {
      if (g.at.length < 2) continue;
      for (let a = 0; a < g.at.length; ) {
        let b = a;
        while (b < g.at.length && g.at[b].m === g.at[a].m) b++;
        g.clear += rings[g.at[a].m].spread(g.at.slice(a, b).map((c) => c.start), len).length;
        a = b;
      }
    }
    return { by, keyAt: (m, i) => rings[m].key(((i % rings[m].n) + rings[m].n) % rings[m].n, len) };
  };
  const out: Candidate[] = [];
  const longest = Math.max(...words.map((w) => w.length));
  let here = table(min);
  for (let len = min; len <= longest; len++) {
    const next = table(len + 1);
    let any = false;
    for (const g of here.by.values()) {
      if (g.clear < 2) continue;
      any = true;
      const { m, start } = g.at[0];
      const longer = (i: number): boolean => {
        if (rings[m].n < len + 1) return false;
        const e = next.by.get(next.keyAt(m, i));
        return !!e && e.at.length === g.at.length && e.clear === g.clear;
      };
      if (longer(start) || longer(start - 1)) continue;
      const first = rings[m].text(start, len);
      out.push({ length: len, copies: g.at.map((c) => ({ ...c, d: [0, 1, 2, 3].find((d) => draw(first, d) === rings[c.m].text(c.start, len))! })) });
    }
    if (!any) break;
    here = next;
  }
  return out;
}

interface Occ { readonly piece: number; readonly d: number; readonly len: number }

/** A token of a cut: a letter (piece -1) or a piece, `count` times over. */
interface Token { readonly piece: number; readonly d: number; readonly at: number; readonly len: number; readonly count: number }

/** The dictionary being tried: pieces of the candidates, and where their copies start in each ring. */
class Cutter {
  readonly pieces: Candidate[] = [];
  private readonly occ: Occ[][][];
  /** Per ring, its slices when it is cut into them first. */
  private readonly slices: readonly (Slices | null)[];
  constructor(readonly words: readonly string[], sliced = false) {
    this.occ = words.map((w) => Array.from({ length: w.length }, () => []));
    this.slices = words.map((w) => (sliced ? slicesOf(w) : null));
  }
  add(c: Candidate): void {
    const piece = this.pieces.length;
    this.pieces.push(c);
    for (const o of c.copies) this.occ[o.m][o.start].push({ piece, d: o.d, len: c.length });
  }
  /** Takes back the last piece added. */
  drop(): void {
    const c = this.pieces.pop()!;
    for (const o of c.copies) this.occ[o.m][o.start].pop();
  }
  /**
   * The fewest symbols for the `len` letters of ring `m` from `a`, written
   * in pieces shorter than `below`. `fwd[i]` is the fewest to reach letter
   * i; with `back`, `bwd[i]` the fewest from there to the end. With
   * `stride`, no step passes a multiple of it.
   */
  cut(m: number, a: number, len: number, below: number, back = false, stride = 0): { symbols: number; tokens: () => Token[]; fwd: Int32Array; bwd: Int32Array | null } {
    const w = this.words[m], n = w.length, occ = this.occ[m];
    const fwd = new Int32Array(len + 1).fill(1 << 30);
    const from = new Int32Array(len + 1), tok: (Token | null)[] = new Array(len + 1).fill(null);
    const steps: { i: number; j: number }[] | null = back ? [] : null;
    fwd[0] = 0;
    const step = (i: number, j: number, cost: number, t: Token): void => {
      steps?.push({ i, j: j * 4 + cost });
      if (fwd[i] + cost < fwd[j]) { fwd[j] = fwd[i] + cost; from[j] = i; tok[j] = t; }
    };
    for (let i = 0; i < len; i++) {
      const p = (a + i) % n;
      const end = stride ? Math.min(len, (Math.floor(i / stride) + 1) * stride) : len;
      step(i, i + 1, 1, { piece: -1, d: 0, at: p, len: 1, count: 1 });
      let k = 1;
      while (i + k < end && w[(p + k) % n] === w[p]) k++;
      for (let c = 3; c <= k; c++) step(i, i + c, 2, { piece: -1, d: 0, at: p, len: 1, count: c });
      for (const o of occ[p]) {
        if (o.len >= below || i + o.len > end) continue;
        step(i, i + o.len, 1, { piece: o.piece, d: o.d, at: p, len: o.len, count: 1 });
        for (let c = 2; i + c * o.len <= end && occ[(p + (c - 1) * o.len) % n].some((x) => x.piece === o.piece && x.d === o.d); c++) {
          if (c > 2) step(i, i + c * o.len, 2, { piece: o.piece, d: o.d, at: p, len: o.len, count: c });
        }
      }
    }
    let bwd: Int32Array | null = null;
    if (steps) {
      bwd = new Int32Array(len + 1).fill(1 << 30);
      bwd[len] = 0;
      for (let q = steps.length - 1; q >= 0; q--) {
        const { i, j } = steps[q];
        const v = bwd[j >> 2] + (j & 3);
        if (v < bwd[i]) bwd[i] = v;
      }
    }
    const tokens = (): Token[] => {
      const out: Token[] = [];
      for (let j = len; j > 0; j = from[j]) out.push(tok[j]!);
      return out.reverse();
    };
    return { symbols: fwd[len], tokens, fwd, bwd };
  }
  /** Where ring `m` may be read from: its start, and the first copy of each of its longest pieces, the last piece added first. */
  starts(m: number, every: boolean): number[] {
    if (this.slices[m]) return [this.slices[m]!.start];
    // every letter of one turn of the ring: the rest read the same
    if (every) return Array.from({ length: wound(this.words[m]).length }, (_, i) => i);
    const out = new Set<number>();
    const order = this.pieces.map((_, i) => i).sort((x, y) => Number(y === this.pieces.length - 1) - Number(x === this.pieces.length - 1) || this.pieces[y].length - this.pieces[x].length);
    for (const i of order) {
      if (out.size >= STARTS - 1) break;
      const c = this.pieces[i].copies.find((o) => o.m === m);
      if (c) out.add(c.start);
    }
    out.add(0);
    return [...out];
  }
  /** Ring `m` cut from its cheapest start. */
  main(m: number, every: boolean, back = false): { start: number; cut: ReturnType<Cutter['cut']> } {
    const n = this.words[m].length;
    let best: { start: number; cut: ReturnType<Cutter['cut']> } | null = null;
    const stride = this.slices[m]?.length ?? 0;
    for (const start of this.starts(m, every)) {
      const cut = this.cut(m, start, n, n + 1, false, stride);
      if (!best || cut.symbols < best.cut.symbols) best = { start, cut };
    }
    return back ? { start: best!.start, cut: this.cut(m, best!.start, n, n + 1, true, stride) } : best!;
  }
  /** Piece `i` cut where its first copy stands. */
  piece(i: number, back = false): ReturnType<Cutter['cut']> {
    const c = this.pieces[i];
    return this.cut(c.copies[0].m, c.copies[0].start, c.length, c.length, back);
  }
  /** Symbols of the whole program, every piece defined. */
  symbols(every = false): number {
    let s = 0;
    for (let m = 0; m < this.words.length; m++) s += this.main(m, every).cut.symbols;
    for (let i = 0; i < this.pieces.length; i++) s += this.piece(i).symbols;
    return s;
  }
  bits(every = false): number {
    return bitsOf(this.symbols(every), this.pieces.length);
  }
  /** Per piece, how many times the program writes it, runs counted in full; pieces no row leads to are written 0 times. */
  uses(): Int32Array {
    const uses = new Int32Array(this.pieces.length);
    const read = (tokens: Token[]): void => {
      for (const t of tokens) {
        if (t.piece < 0) continue;
        if (uses[t.piece] === 0) { uses[t.piece] += t.count; read(this.piece(t.piece).tokens()); } else uses[t.piece] += t.count;
      }
    };
    for (let m = 0; m < this.words.length; m++) read(this.main(m, false).cut.tokens());
    return uses;
  }
  /** The program as a grammar. */
  grammar(every = false): Grammar {
    const dict = new Dictionary();
    const text = (m: number, start: number, len: number): string => (this.words[m] + this.words[m]).slice(start, start + len);
    const rule = this.pieces.map((c) => dict.intern(text(c.copies[0].m, c.copies[0].start, c.length)).rule);
    const row = (m: number, tokens: Token[]): Item[] =>
      tokens.flatMap((t) => {
        const l = t.piece < 0 ? dict.intern(this.words[m][t.at]) : null;
        const it: Item = l ? { rule: l.rule, d: l.d } : { rule: rule[t.piece], d: least(dict.rules[rule[t.piece]].same, t.d) };
        return Array.from({ length: t.count }, () => it);
      });
    const mains = this.words.map((_, m) => {
      const b = this.main(m, every), slices = this.slices[m];
      if (!slices) return { start: b.start, body: row(m, b.cut.tokens()) };
      // a slice written in more than one item is a piece of the row
      const body: Item[] = [];
      let held: Token[] = [], letters = 0, from = b.start;
      for (const t of b.cut.tokens()) {
        held.push(t);
        letters += t.len * t.count;
        if (letters < slices.length) continue;
        const items = row(m, held);
        const it = items.length === 1 ? null : dict.intern(text(m, from, slices.length));
        if (it?.fresh) dict.rules[it.rule].body = items;
        body.push(it ? { rule: it.rule, d: it.d } : items[0]);
        from = (from + slices.length) % this.words[m].length;
        held = [];
        letters = 0;
      }
      return { start: b.start, body };
    });
    this.pieces.forEach((c, i) => { dict.rules[rule[i]].body = row(c.copies[0].m, this.piece(i).tokens()); });
    return { words: this.words, rules: dict.rules, mains };
  }
}

export interface Optimal {
  readonly grammar: Grammar;
  readonly symbols: number;
  readonly pieces: number;
  readonly bits: number;
  readonly rounds: number;
}

/** The circuits cut for the least cost, most saving first (the rules at the top of this file). */
export function optimal(words: readonly string[], candidates: readonly Candidate[] = maximalRepeats(words)): Optimal {
  const cutter = new Cutter(words, true);
  let bits = cutter.bits();
  let rounds = 0;
  const inDict = new Set<Candidate>();
  let kept: { bits: number; pieces: Candidate[]; round: number } = { bits, pieces: [], round: 0 };
  for (;;) {
    rounds++;
    // the present cut of every row and piece, to and from each letter
    const texts: { m: number; a: number; len: number; cut: ReturnType<Cutter['cut']> }[] = [];
    words.forEach((w, m) => { const b = cutter.main(m, false, true); texts.push({ m, a: b.start, len: w.length, cut: b.cut }); });
    cutter.pieces.forEach((c, i) => texts.push({ m: c.copies[0].m, a: c.copies[0].start, len: c.length, cut: cutter.piece(i, true) }));
    const symbols = texts.reduce((s, t) => s + t.cut.symbols, 0);
    const scored: { c: Candidate; gain: number }[] = [];
    for (const c of candidates) {
      if (inDict.has(c)) continue;
      let saved = 0;
      for (const t of texts) {
        if (t.len <= c.length) continue;
        const n = words[t.m].length;
        let clear = 0;
        const inside = c.copies.filter((o) => o.m === t.m).map((o) => (o.start - t.a + n) % n).filter((i) => i + c.length <= t.len).sort((x, y) => x - y);
        for (const i of inside) {
          if (i < clear) continue;
          const s = t.cut.symbols - (t.cut.fwd[i] + 1 + t.cut.bwd![i + c.length]);
          if (s > 0) { saved += s; clear = i + c.length; }
        }
      }
      if (saved <= 0) continue;
      const define = cutter.cut(c.copies[0].m, c.copies[0].start, c.length, c.length).symbols;
      scored.push({ c, gain: bits - bitsOf(symbols - saved + define, cutter.pieces.length + 1) });
    }
    scored.sort((x, y) => y.gain - x.gain);
    let best: Candidate | null = null, least_ = Infinity;
    for (const { c } of scored.slice(0, TRIED)) {
      cutter.add(c);
      const b = cutter.bits();
      cutter.drop();
      if (b < least_ - 1e-9) { least_ = b; best = c; }
    }
    if (!best) break;
    cutter.add(best);
    inDict.add(best);
    // pieces written less than twice go, a few times over since dropping one changes the rest
    for (let pass = 0; pass < 8; pass++) {
      const uses = cutter.uses();
      const keep = cutter.pieces.filter((_, i) => uses[i] > 1);
      if (keep.length === cutter.pieces.length) break;
      while (cutter.pieces.length) cutter.drop();
      for (const c of keep) cutter.add(c);
    }
    bits = cutter.bits();
    if (bits < kept.bits - 1e-9) kept = { bits, pieces: [...cutter.pieces], round: rounds };
    else if (rounds - kept.round >= PATIENCE) break;
  }
  while (cutter.pieces.length) cutter.drop();
  for (const c of kept.pieces) cutter.add(c);
  bits = kept.bits;
  const grammar = cutter.grammar();
  return { grammar, symbols: cutter.symbols(), pieces: cutter.pieces.length, bits, rounds };
}

export interface Exhaustive {
  readonly grammar: Grammar;
  readonly symbols: number;
  readonly pieces: number;
  readonly bits: number;
  /** Dictionaries tried, and whether every one that could cost less was. */
  readonly tried: number;
  readonly complete: boolean;
  /** The largest dictionary size tried in full. */
  readonly size: number;
}

/** The least cost over dictionaries of maximal repeats, smallest dictionaries first, rings read from every letter; at most `budget` dictionaries. */
export function exhaustive(words: readonly string[], budget: number, candidates: readonly Candidate[] = maximalRepeats(words)): Exhaustive {
  const cutter = new Cutter(words);
  let best = cutter.bits(true), chosen: Candidate[] = [];
  let tried = 1, size = 0, complete = true;
  const pick: Candidate[] = [];
  const walk = (from: number, left: number): boolean => {
    if (left === 0) {
      if (tried >= budget) return false;
      tried++;
      const b = cutter.bits(true);
      if (b < best - 1e-9) { best = b; chosen = [...pick]; }
      return true;
    }
    for (let i = from; i <= candidates.length - left; i++) {
      cutter.add(candidates[i]);
      pick.push(candidates[i]);
      const ok = walk(i + 1, left - 1);
      pick.pop();
      cutter.drop();
      if (!ok) return false;
    }
    return true;
  };
  // k pieces cost at least 2 symbols each to define and 2 for a row
  for (let k = 1; k <= candidates.length && bitsOf(2 * k + 2, k) < best; k++) {
    if (!walk(0, k)) { complete = false; break; }
    size = k;
  }
  for (const c of chosen) cutter.add(c);
  return { grammar: cutter.grammar(true), symbols: cutter.symbols(true), pieces: chosen.length, bits: best, tried, complete, size };
}

/** The fewest symbols that write the words with exactly these pieces defined, rings read from every letter. */
export function cheapest(words: readonly string[], pieces: readonly Candidate[]): number {
  const cutter = new Cutter(words);
  for (const c of pieces) cutter.add(c);
  return cutter.symbols(true);
}
