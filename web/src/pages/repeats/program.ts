/**
 * A circuit's layers written as a hexturtle program
 * (https://github.com/bohemian-miser/hexturtle): a named piece per class down
 * to a chosen layer, and a `main` that draws the circuit from them. `X'` is X
 * backwards, `~X` its mirror image.
 */
import type { Analysis, Drawing, Piece } from './repeats';

export const HEXTURTLE_URL = 'https://bohemian-miser.github.io/hexturtle/';

// L, R and S are turns
const NAMES = 'ABCDEFGHIJKMNOPQTUVWXYZ';

/** The name of a class: a letter, then a number once the letters run out. */
export function className(id: number): string {
  const round = Math.floor(id / NAMES.length);
  return NAMES[id % NAMES.length] + (round ? String(round + 1) : '');
}

const MARK: Record<Drawing, (name: string) => string> = {
  forwards: (x) => x,
  backwards: (x) => `${x}'`,
  mirrored: (x) => `~${x}`,
  'backwards and mirrored': (x) => `~${x}'`,
};

/** Items in a row, equal neighbours written once with a count. */
function body(items: readonly string[]): string {
  const out: string[] = [];
  for (let i = 0; i < items.length; ) {
    let j = i;
    while (j < items.length && items[j] === items[i]) j++;
    out.push(j - i > 1 ? `${items[i]}*${j - i}` : items[i]);
    i = j;
  }
  return out.join(' ');
}

export interface Program {
  readonly text: string;
  /** The letter of the word `main` starts at; the program draws the word turned round to start there. */
  readonly start: number;
}

/**
 * The program for layers 0 to `layer` (0 is the first): the breakdown the
 * page shows. `main` is written in the pieces of layer 0, and a piece in the
 * pieces it is cut into at the next layer, down to `layer`, where it is
 * written in letters. A piece with a class is drawn by the class's name; one
 * with none is written out where it stands, in its own pieces. Every class
 * keeps its name however few times it is written, since it has at least two
 * copies in the circuit. Only names `main` leads to are defined.
 */
export function programOf(a: Analysis, layer: number): Program {
  const n = a.word.length;
  const layers = a.layers.slice(0, layer + 1).map((l) => l.pieces);
  const wordAt = (p: Piece): string => (p.start + p.length <= n ? a.word.slice(p.start, p.start + p.length) : a.word.slice(p.start) + a.word.slice(0, p.start + p.length - n));
  // per layer and piece: the pieces of the next layer it is cut into, as a range of indices
  const parts = layers.slice(0, -1).map((pieces, k) => {
    let j = 0;
    return pieces.map((p): [number, number] => {
      const from = j;
      for (let len = 0; len < p.length; j++) len += layers[k + 1][j].length;
      return [from, j];
    });
  });
  // per class: its first piece drawn forwards, which is the one its word is read from
  const home = new Map<number, [number, number]>();
  layers.forEach((pieces, k) => pieces.forEach((p, i) => { if (p.cls !== null && p.drawing === 'forwards' && !home.has(p.cls)) home.set(p.cls, [k, i]); }));

  const defs = new Map<number, string>();
  /** A piece written in the pieces below it. */
  const inside = (k: number, i: number): string[] => {
    if (k === layer) return [wordAt(layers[k][i])];
    const [from, to] = parts[k][i];
    if (to - from === 1) return inside(k + 1, from);
    return Array.from({ length: to - from }, (_, d) => item(k + 1, from + d)).flat();
  };
  /** A piece as it is written in its parent. */
  const item = (k: number, i: number): string[] => {
    const p = layers[k][i];
    if (p.cls === null) return inside(k, i);
    if (!defs.has(p.cls)) {
      defs.set(p.cls, '');
      defs.set(p.cls, body(inside(...home.get(p.cls)!)));
    }
    return [MARK[p.drawing!](className(p.cls))];
  };
  const main = body(layers[0].flatMap((_, i) => item(0, i)));
  const lines = [...defs].sort((x, y) => x[0] - y[0]).map(([id, text]) => `${className(id)} = ${text}`);
  lines.push(`main = ${main}`);
  return { text: lines.join('\n') + '\n', start: layers[0][0].start };
}

/** The program as hexturtle reads it from an address: UTF-8, then base64url without padding. */
export function payloadOf(text: string): string {
  let bin = '';
  for (const b of new TextEncoder().encode(text)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export const hexturtleHref = (text: string): string => `${HEXTURTLE_URL}#${payloadOf(text)}`;

/** A program written by `write`. */
export interface Written {
  readonly text: string;
  /** Letters, pieces and repeat counts written, in the circuits' rows and the definitions. */
  readonly symbols: number;
  /** Pieces defined. */
  readonly pieces: number;
}

interface WriteItem { readonly rule: number; readonly d: number }
interface WriteRule { readonly word: string; readonly body: readonly WriteItem[] | null; readonly same: number }
interface WriteGrammar {
  readonly rules: readonly WriteRule[];
  readonly mains: readonly { readonly body: readonly WriteItem[] }[];
}

/** A name drawn by the two bits: `X'` is backwards (reversed and swapped), `~X` swapped, `~X'` reversed only. */
export const marked = (name: string, d: number): string => `${d === 1 || d === 2 ? '~' : ''}${name}${d === 1 || d === 3 ? "'" : ''}`;
const SWAP: Record<string, string> = { L: 'R', R: 'L', l: 'r', r: 'l', S: 'S' };

/**
 * Circuits of one dictionary as a hexturtle program. A piece written at
 * least twice in the program gets a definition; any other is written out
 * where it stands. Three or more equal neighbours are written once with a
 * count. One circuit is `main`; several are a piece each (`labels`), and
 * `main` draws them in turn, `gaps[i]` hexagons straight on after the i-th.
 * A drawing is two bits, as in `pieces/grammar.ts`: 1 reversed, 2 swapped.
 */
export function write(g: WriteGrammar, members: readonly number[], nameOf: (rule: number) => string | undefined = () => undefined, labels: readonly string[] = [], gaps: readonly number[] = []): Written {
  const uses = new Int32Array(g.rules.length);
  const count = (row: readonly WriteItem[]): void => {
    for (const it of row) if (uses[it.rule]++ === 0 && g.rules[it.rule].body) count(g.rules[it.rule].body!);
  };
  for (const m of members) count(g.mains[m].body);
  const named = (rule: number): boolean => uses[rule] > 1 && g.rules[rule].word.length > 1;
  const names = new Map<number, string>();
  const taken = new Set<string>(labels);
  const name = (rule: number): string => {
    let n = names.get(rule);
    if (n === undefined) {
      n = nameOf(rule);
      for (let i = names.size; n === undefined || taken.has(n); i++) n = className(i);
      names.set(rule, n);
      taken.add(n);
    }
    return n;
  };
  /** The drawing of an item of a rule drawn by `d`, least of the ones that draw the same. */
  const turn = (it: WriteItem, d: number): number => {
    const same = g.rules[it.rule].same, to = it.d ^ d;
    for (let e = 0; e < to; e++) if (same & (1 << (to ^ e))) return e;
    return to;
  };
  let symbols = 0;
  const queued: number[] = [];
  const letters = (word: string, d: number): string[] => {
    const w = d & 1 ? [...word].reverse() : [...word];
    return d & 2 ? w.map((c) => SWAP[c]) : w;
  };
  /** A row drawn by `d` as tokens: letters one by one, and named pieces. */
  const tokens = (row: readonly WriteItem[], d: number): string[] => {
    const out: string[] = [];
    for (const it of d & 1 ? [...row].reverse() : row) {
      const to = turn(it, d), r = g.rules[it.rule];
      if (named(it.rule)) {
        if (!names.has(it.rule)) queued.push(it.rule);
        out.push(marked(name(it.rule), to));
      } else if (r.body) out.push(...tokens(r.body, to));
      else out.push(...letters(r.word, to));
    }
    return out;
  };
  const line = (t: readonly string[]): string => {
    const out: string[] = [];
    let word = '';
    for (let i = 0; i < t.length; ) {
      let j = i;
      while (j < t.length && t[j] === t[i]) j++;
      const letter = /^[LlSrR]$/.test(t[i]), run = j - i > 2 || (j - i === 2 && !letter);
      symbols += run ? 2 : j - i;
      if (letter && !run) word += t[i].repeat(j - i);
      else {
        if (word) out.push(word);
        word = '';
        out.push(run ? `${t[i]}*${j - i}` : t[i]);
      }
      i = j;
    }
    if (word) out.push(word);
    return out.join(' ');
  };
  const rows = members.map((m) => line(tokens(g.mains[m].body, 0)));
  const defs: string[] = [];
  for (let q = 0; q < queued.length; q++) {
    const r = g.rules[queued[q]];
    defs.push(`${name(queued[q])} = ${line(r.body ? tokens(r.body, 0) : letters(r.word, 0))}`);
  }
  const lines = [...defs];
  if (members.length === 1) lines.push(`main = ${rows[0]}`);
  else {
    rows.forEach((r, i) => lines.push(`${labels[i]} = ${r}`));
    lines.push(`main = ${labels.map((l, i) => (i < labels.length - 1 && gaps[i] ? `${l} S*${gaps[i]}` : l)).join(' ')}`);
  }
  return { text: lines.join('\n') + '\n', symbols, pieces: defs.length };
}
