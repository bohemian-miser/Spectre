/**
 * Several circuits' turn words cut together, longest repeat first.
 *
 * The words not yet cut are the circuits' rings and the pieces cut from
 * them, each different word once. A ring that is one word several times
 * over is first wound down to that word, still a ring. Then, until nothing
 * of `MIN_LENGTH` letters repeats:
 *  1. take the longest stretch with two copies that do not overlap anywhere
 *     among the words not yet cut, in one word or in two; a whole word
 *     counts as a copy of itself, and a ring holds every turn of itself;
 *  2. among stretches of that length, the one with the most copies, then
 *     the one whose word, as the least of its four drawings, is least;
 *  3. cut every word that holds it at its copies there, taken from the
 *     earliest on; the stretch and what lies between its copies are words
 *     not yet cut.
 * So a stretch two circuits share is a piece in both. A ring is cut where
 * its first copy starts, which fixes the letter its circuit is read from.
 */
import { canonical, MIN_LENGTH, Windows } from '../repeats/repeats';
import { Dictionary, type Grammar, type Item } from './grammar';

interface Leaf {
  readonly w: Windows;
  /** The rule of a line; -1 for a ring. */
  readonly rule: number;
  /** For a ring: its circuit, and how many times the circuit goes round it. */
  readonly m: number;
  readonly turns: number;
}

/** The shortest word a ring is whole copies of. */
export function wound(word: string): string {
  const n = word.length;
  for (let p = 1; p <= n / 2; p++) if (n % p === 0 && word === word.slice(0, p).repeat(n / p)) return word.slice(0, p);
  return word;
}

export function cutTogether(words: readonly string[]): Grammar {
  const dict = new Dictionary();
  const mains: { start: number; body: Item[] }[] = words.map(() => ({ start: 0, body: [] }));
  let leaves: Leaf[] = words.map((word, m) => {
    const turn = wound(word);
    return { w: new Windows(turn, true), rule: -1, m, turns: word.length / turn.length };
  });
  const lineOf = (text: string): Item => {
    const it = dict.intern(text);
    if (it.fresh && text.length >= MIN_LENGTH) leaves.push({ w: new Windows(text, false), rule: it.rule, m: -1, turns: 1 });
    return { rule: it.rule, d: it.d };
  };

  /** The stretches of one length with two copies that do not overlap: per stretch, per word holding it, its copies there. */
  const repeated = (len: number): Map<Leaf, number[]>[] => {
    const by = new Map<number, Map<Leaf, number[]>>();
    for (const leaf of leaves) {
      const w = leaf.w;
      if (w.n < len) continue;
      for (let i = 0, c = w.count(len); i < c; i++) {
        const k = w.key(i, len);
        let g = by.get(k);
        if (!g) by.set(k, (g = new Map()));
        const at = g.get(leaf);
        if (at) at.push(i); else g.set(leaf, [i]);
      }
    }
    const out: Map<Leaf, number[]>[] = [];
    for (const g of by.values()) {
      let copies = 0;
      for (const [leaf, at] of g) { const s = leaf.w.spread(at, len); g.set(leaf, s); copies += s.length; }
      if (copies > 1) out.push(g);
    }
    return out;
  };

  let len = Math.max(...leaves.map((l) => l.w.n));
  for (;;) {
    let groups = repeated(len);
    if (!groups.length) {
      // the longest length below that still repeats: stepping down twice as far each time, then halving
      let hi = len - 1, step = 1;
      let lo = hi;
      while (lo >= MIN_LENGTH && !(groups = repeated(lo)).length) { hi = lo - 1; lo -= step; step *= 2; }
      if (lo < MIN_LENGTH) {
        lo = MIN_LENGTH;
        if (hi < lo || !(groups = repeated(lo)).length) break;
      }
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        const g = repeated(mid);
        if (g.length) { lo = mid; groups = g; } else hi = mid - 1;
      }
      len = lo;
    }
    const size = (g: Map<Leaf, number[]>): number => { let c = 0; for (const at of g.values()) c += at.length; return c; };
    const wordOf = (g: Map<Leaf, number[]>): string => { const [leaf, at] = g.entries().next().value!; return leaf.w.text(at[0], len); };
    const most = Math.max(...groups.map(size));
    groups = groups.filter((g) => size(g) === most);
    let best = groups[0], least = canonical(wordOf(best));
    for (const g of groups.slice(1)) { const c = canonical(wordOf(g)); if (c < least) { least = c; best = g; } }

    const cutNow = new Set(best.keys());
    const held = leaves.filter((l) => cutNow.has(l));
    leaves = leaves.filter((l) => !cutNow.has(l) || (l.rule >= 0 && l.w.n === len));
    for (const leaf of held) {
      const w = leaf.w, n = w.n, at = best.get(leaf)!;
      if (leaf.rule >= 0 && n === len) continue;
      const segs: Item[] = [];
      if (leaf.rule >= 0 && at[0] > 0) segs.push(lineOf(w.text(0, at[0])));
      at.forEach((s, i) => {
        segs.push(lineOf(w.text(s, len)));
        const next = i + 1 < at.length ? at[i + 1] : leaf.rule < 0 ? at[0] + n : n;
        if (next > s + len) segs.push(lineOf(w.text((s + len) % n, next - s - len)));
      });
      if (leaf.rule >= 0) { dict.rules[leaf.rule].body = segs; continue; }
      let row = segs;
      if (leaf.turns > 1 && segs.length > 1) {
        const turn = dict.intern(w.text(at[0], n));
        if (turn.fresh) dict.rules[turn.rule].body = segs;
        row = [{ rule: turn.rule, d: turn.d }];
      }
      mains[leaf.m] = { start: at[0], body: Array.from({ length: leaf.turns }, () => row).flat() };
    }
  }
  for (const leaf of leaves) {
    if (leaf.rule >= 0) continue;
    const it = dict.intern(leaf.w.word);
    mains[leaf.m] = { start: 0, body: Array.from({ length: leaf.turns }, () => ({ rule: it.rule, d: it.d })) };
  }
  return { words, rules: dict.rules, mains };
}
