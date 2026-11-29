/**
 * Circuits' turn words cut commonest pair first (Re-Pair).
 *
 * Each circuit starts as its ring of letters. Until no pair of neighbours
 * has two copies:
 *  1. count every pair of neighbouring items in the rings, a pair and its
 *     three other drawings as one (backwards: the two swapped and each
 *     drawn backwards), copies that share an item counted once;
 *  2. take the pair with the most copies, then the one standing for more
 *     letters, then the least by its items;
 *  3. write a new piece for it in place of every copy, each with the
 *     drawing it has there.
 * When the pair's word is already a piece (the same letters reached by
 * another split), that piece is written and keeps its own two halves.
 * At the end a piece written in one place only is put back where it stood
 * (`inlineOnce`), so the pieces left are the ones written at least twice.
 *
 * The circuits are cut together, counting pairs across all of them, or
 * each on its own with the same dictionary of words.
 */
import { Dictionary, draw, inlineOnce, least, REVERSED, type Grammar, type Item } from './grammar';

/** An item as one number: rule * 4 + drawing. */
const code = (it: Item): number => it.rule * 4 + it.d;
const SPAN = 1 << 24;

export function rePair(words: readonly string[], joint: boolean): Grammar {
  const dict = new Dictionary();
  /** `code` drawn by d, per rule: filled as rules are made. */
  const same: number[] = [];
  const size: number[] = [];
  const note = (rule: number): void => { same[rule] = dict.rules[rule].same; size[rule] = dict.rules[rule].word.length; };
  const turned = (c: number, d: number): number => { const r = c >> 2; return r * 4 + least(same[r], (c & 3) ^ d); };

  const seqs: number[][] = words.map((w) => [...w].map((ch) => { const it = dict.intern(ch); if (it.fresh) note(it.rule); return code(it); }));
  const starts = words.map(() => 0);

  /** A pair as the least of its four drawings, and the drawing that takes that one to the pair. */
  const pairOf = (x: number, y: number): [key: number, d: number] => {
    let key = x * SPAN + y, by = 0;
    for (let d = 1; d < 4; d++) {
      const a = turned(d & REVERSED ? y : x, d), b = turned(d & REVERSED ? x : y, d);
      const k = a * SPAN + b;
      if (k < key) { key = k; by = d; }
    }
    return [key, by];
  };

  const run = (group: readonly number[]): void => {
    for (;;) {
      const counts = new Map<number, number>();
      for (const m of group) {
        const s = seqs[m], n = s.length;
        if (n < 2) continue;
        let last = -1, counted = false;
        // a ring: the last item pairs with the first
        for (let i = 0; i < (n > 2 ? n : 1); i++) {
          const [k] = pairOf(s[i], s[(i + 1) % n]);
          if (k === last && counted) { counted = false; continue; }
          counts.set(k, (counts.get(k) ?? 0) + 1);
          last = k;
          counted = true;
        }
      }
      let best = -1, most = 1, letters = 0;
      for (const [k, c] of counts) {
        if (c < most) continue;
        const l = size[Math.floor(k / SPAN) >> 2] + size[(k % SPAN) >> 2];
        if (c > most || l > letters || (l === letters && k < best)) { best = k; most = c; letters = l; }
      }
      if (most < 2) return;
      const x = Math.floor(best / SPAN), y = best % SPAN;
      const text = draw(dict.rules[x >> 2].word, x & 3) + draw(dict.rules[y >> 2].word, y & 3);
      const made = dict.intern(text);
      if (made.fresh) {
        dict.rules[made.rule].body = [{ rule: x >> 2, d: x & 3 }, { rule: y >> 2, d: y & 3 }];
        note(made.rule);
      }
      const piece = code(made);
      let found = 0;
      for (const m of group) {
        const s = seqs[m], n = s.length;
        if (n < 2) continue;
        const out: number[] = [];
        let i = 0;
        // the pair across the ring's start, unless the first item is wanted by the pair after it
        let wrap = false;
        if (n > 2 && pairOf(s[n - 1], s[0])[0] === best && pairOf(s[0], s[1])[0] !== best) wrap = true;
        if (wrap) i = 1;
        const end = wrap ? n - 1 : n;
        while (i < end) {
          if (i + 1 < end) {
            const [k, d] = pairOf(s[i], s[i + 1]);
            if (k === best) { out.push(turned(piece, d)); i += 2; found++; continue; }
          }
          out.push(s[i++]);
        }
        if (wrap) {
          out.push(turned(piece, pairOf(s[n - 1], s[0])[1]));
          found++;
          // the ring now starts one item later, and its last piece runs past the old start
          starts[m] = (starts[m] + size[s[0] >> 2]) % words[m].length;
        }
        seqs[m] = out;
      }
      if (found < 2) return;
    }
  };

  if (joint) run(words.map((_, m) => m));
  else words.forEach((_, m) => run([m]));
  return inlineOnce({
    words,
    rules: dict.rules,
    mains: seqs.map((s, m) => ({ start: starts[m], body: s.map((c) => ({ rule: c >> 2, d: c & 3 })) })),
  });
}
