/**
 * Several circuits' turn words written in one dictionary of pieces.
 *
 * A piece is a word; its copies are its four drawings (`repeats.ts`), and
 * the dictionary holds one rule per piece however it is drawn. A rule is
 * either left in letters or written as a row of smaller pieces, each with
 * the drawing it has there. A circuit is a row of pieces too, read round
 * its ring from `start`.
 *
 * A drawing is two bits: 1 for letters in reverse order, 2 for left and
 * right swapped. Drawing a drawn piece is the xor of the two.
 *
 * Opening the rules from a circuit down gives a tree; its layers are the
 * rows the page shows. Layer 0 is the circuit's own row. By depth, layer k
 * opens every piece k steps down. By rank, a piece is opened in the layer
 * after its rank, the greatest depth it has anywhere in the circuits, so
 * one piece is whole in the same layers wherever it stands.
 */
import { cut, cutRing, drawings, type Drawing } from '../repeats/repeats';

export const REVERSED = 1, SWAPPED = 2;

/** The drawing bits in the order of `DRAWINGS`, and back. */
const BITS: Record<Drawing, number> = { forwards: 0, backwards: 3, mirrored: 2, 'backwards and mirrored': 1 };
export const DRAWING_OF: readonly Drawing[] = ['forwards', 'backwards and mirrored', 'mirrored', 'backwards'];

/** `w` drawn by `d`. */
export function draw(w: string, d: number): string {
  return drawings(w)[[0, 3, 2, 1][d]];
}

export interface Item { readonly rule: number; readonly d: number }

export interface Rule {
  /** The piece as first met. */
  readonly word: string;
  /** The pieces it is written in, in order; null when it is left in letters. */
  body: readonly Item[] | null;
  /** The drawings that leave the word as it is, as a mask of 1 << d. */
  readonly same: number;
}

export interface Grammar {
  readonly words: readonly string[];
  readonly rules: readonly Rule[];
  /** Per circuit: its row of pieces, and the letter of its word the row starts at. */
  readonly mains: readonly { readonly start: number; readonly body: readonly Item[] }[];
}

/** The least drawing that draws a piece the same as `d` does. */
export function least(same: number, d: number): number {
  for (let e = 0; e < d; e++) if (same & (1 << (d ^ e))) return e;
  return d;
}

/** Rules by word, whichever way the word is drawn. */
export class Dictionary {
  readonly rules: Rule[] = [];
  private readonly ids = new Map<string, number>();

  /** The rule for a word and the drawing the word is of it; `fresh` when the rule is new. */
  intern(word: string): Item & { readonly fresh: boolean } {
    const four = [0, 1, 2, 3].map((d) => draw(word, d));
    const key = four.reduce((a, b) => (b < a ? b : a));
    let rule = this.ids.get(key);
    const fresh = rule === undefined;
    if (rule === undefined) {
      rule = this.rules.length;
      this.ids.set(key, rule);
      this.rules.push({ word, body: null, same: four.reduce((m, w, d) => (w === word ? m | (1 << d) : m), 0) });
    }
    return { rule, d: four.indexOf(this.rules[rule].word), fresh };
  }
}

/** An item drawn by `d`. */
export const drawn = (rules: readonly Rule[], it: Item, d: number): Item => ({ rule: it.rule, d: least(rules[it.rule].same, it.d ^ d) });

/** A row drawn by `d`: reversed when `d` reverses, every item drawn by it. */
export function drawnRow(rules: readonly Rule[], row: readonly Item[], d: number): Item[] {
  const out = row.map((it) => drawn(rules, it, d));
  return d & REVERSED ? out.reverse() : out;
}

/** The letters a row of items stands for. */
export function spell(rules: readonly Rule[], row: readonly Item[]): string {
  return row.map((it) => draw(rules[it.rule].word, it.d)).join('');
}

const at = (w: string, start: number, len: number): string => (start + len <= w.length ? w.slice(start, start + len) : w.slice(start) + w.slice(0, start + len - w.length));

/**
 * Each word cut by its own repeats, as the Repeats page cuts it
 * (`repeats.ts`): the circuit as a ring, then every piece as a line, a
 * slice that differs from the others where they are cut. A word two
 * circuits hold is one rule.
 */
export function cutApart(words: readonly string[]): Grammar {
  const dict = new Dictionary();
  const todo: number[] = [];
  const piece = (text: string): Item => {
    const it = dict.intern(text);
    if (it.fresh) todo.push(it.rule);
    return { rule: it.rule, d: it.d };
  };
  /** Per rule of a slice that differs: the word of a slice it is cut like. */
  const like = new Map<number, string>();
  const mains = words.map((w) => {
    const top = cutRing(w);
    const segs = top?.segs ?? [{ start: 0, length: w.length }];
    const body = segs.map((s) => piece(at(w, s.start, s.length)));
    if (top && top.odd !== null) like.set(body[top.odd].rule, at(w, segs[0].start, segs[0].length));
    return { start: segs[0].start, body };
  });
  for (let q = 0; q < todo.length; q++) {
    const r = dict.rules[todo[q]];
    const segs = cut(like.get(todo[q]) ?? r.word, false);
    if (segs) r.body = segs.map((s) => piece(r.word.slice(s.start, s.start + s.length)));
  }
  return { words, rules: dict.rules, mains };
}

/**
 * The grammar with every rule written once in the whole of it put where it
 * is written, so no rule stands for a single place but those in `keep`.
 */
export function inlineOnce(g: Grammar, keep: ReadonlySet<number> = new Set()): Grammar {
  const uses = new Int32Array(g.rules.length);
  const seen = new Uint8Array(g.rules.length);
  const count = (row: readonly Item[]): void => {
    for (const it of row) {
      uses[it.rule]++;
      if (seen[it.rule]) continue;
      seen[it.rule] = 1;
      const b = g.rules[it.rule].body;
      if (b) count(b);
    }
  };
  for (const m of g.mains) count(m.body);
  const done = new Map<number, readonly Item[] | null>();
  const bodyOf = (rule: number): readonly Item[] | null => {
    if (!done.has(rule)) {
      const b = g.rules[rule].body;
      done.set(rule, b && flat(b));
    }
    return done.get(rule)!;
  };
  const flat = (row: readonly Item[]): Item[] =>
    row.flatMap((it) => {
      const b = bodyOf(it.rule);
      return b && uses[it.rule] === 1 && !keep.has(it.rule) ? drawnRow(g.rules, b, it.d) : [it];
    });
  const mains = g.mains.map((m) => ({ start: m.start, body: flat(m.body) }));
  return { words: g.words, rules: g.rules.map((r, i) => ({ ...r, body: seen[i] ? bodyOf(i) : r.body })), mains };
}

/**
 * One circuit's grammar each as one grammar of them all. A word two of them
 * hold is one rule, written as the first of them writes it.
 */
export function gather(parts: readonly Grammar[]): Grammar {
  const dict = new Dictionary();
  const mains = parts.map((g) => {
    const to = new Map<number, Item>();
    const move = (it: Item): Item => {
      let at = to.get(it.rule);
      if (!at) {
        const r = g.rules[it.rule];
        const got = dict.intern(r.word);
        to.set(it.rule, (at = { rule: got.rule, d: got.d }));
        if (got.fresh && r.body) dict.rules[got.rule].body = drawnRow(dict.rules, r.body.map(move), got.d);
      }
      return drawn(dict.rules, at, it.d);
    };
    return { start: g.mains[0].start, body: g.mains[0].body.map(move) };
  });
  return { words: parts.map((g) => g.words[0]), rules: dict.rules, mains };
}

/** A piece where it stands in a circuit. */
export interface Node {
  readonly rule: number;
  /** How it is drawn there, against its rule's word. */
  readonly d: number;
  /** Its first letter in the circuit's word, and its letters. */
  readonly start: number;
  readonly length: number;
  /** Steps down from the circuit's row, which is 0. */
  readonly depth: number;
  /** The pieces it is written in, in the order they are met; null when it is left in letters. */
  readonly kids: readonly Node[] | null;
  /** Set by `arrangement.ts`. */
  place: number;
  matched: boolean;
  partner: Node | null;
}

export interface Tree {
  /** The circuit's own row. */
  readonly row: readonly Node[];
  readonly length: number;
}

/** Each circuit's rules opened all the way down. */
export function unroll(g: Grammar): Tree[] {
  return g.mains.map((main, m) => {
    const n = g.words[m].length;
    const open = (row: readonly Item[], d: number, start: number, depth: number): Node[] => {
      let from = start;
      return drawnRow(g.rules, row, d).map((it): Node => {
        const r = g.rules[it.rule];
        const node: Node = {
          rule: it.rule, d: it.d, start: from % n, length: r.word.length, depth,
          kids: r.body && open(r.body, it.d, from, depth + 1),
          place: -1, matched: false, partner: null,
        };
        from += r.word.length;
        return node;
      });
    };
    return { row: open(main.body, 0, main.start, 0), length: n };
  });
}

/** Every node of a tree, a row at a time from the top. */
export function* nodesOf(tree: Tree): Generator<Node> {
  let row: readonly Node[] = tree.row;
  while (row.length) {
    yield* row;
    row = row.flatMap((x) => x.kids ?? []);
  }
}

/** Per rule, the greatest depth it has in any of the trees; -1 for a rule in none. */
export function ranks(g: Grammar, trees: readonly Tree[]): Int32Array {
  const rank = new Int32Array(g.rules.length).fill(-1);
  for (const t of trees) for (const x of nodesOf(t)) if (x.depth > rank[x.rule]) rank[x.rule] = x.depth;
  return rank;
}

export type Layering = 'depth' | 'rank';

/** The layers of each tree, each a row of nodes covering the circuit once; every tree has the same number. */
export function layersOf(g: Grammar, trees: readonly Tree[], by: Layering): Node[][][] {
  const rank = ranks(g, trees);
  const level = (x: Node): number => (by === 'depth' ? x.depth : rank[x.rule]);
  let count = 1;
  for (const t of trees) for (const x of nodesOf(t)) if (x.kids) count = Math.max(count, level(x) + 2);
  return trees.map((t) =>
    Array.from({ length: count }, (_, k) => {
      const out: Node[] = [];
      const walk = (row: readonly Node[]): void => {
        for (const x of row) if (x.kids && level(x) < k) walk(x.kids); else out.push(x);
      };
      walk(t.row);
      return out;
    }),
  );
}

export { BITS as BITS_OF };
