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
