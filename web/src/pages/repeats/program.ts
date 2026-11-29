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

/** The program for layers 0 to `layer` (0 is the first). */
export function programOf(a: Analysis, layer: number): Program {
  const n = a.word.length;
  const wordAt = (p: Piece): string => (p.start + p.length <= n ? a.word.slice(p.start, p.start + p.length) : a.word.slice(p.start) + a.word.slice(0, p.start + p.length - n));
  const item = (p: Piece): string => (p.cls === null ? wordAt(p) : MARK[p.drawing!](className(p.cls)));
  const defs = new Map<number, string>();
  for (let k = 0; k <= layer; k++) {
    const pieces = a.layers[k].pieces;
    const below = k < layer ? a.layers[k + 1].pieces : null;
    let j = 0;
    for (const p of pieces) {
      // the pieces of the next layer that this one is cut into
      const parts: Piece[] = [];
      if (below) for (let len = 0; len < p.length; j++) { parts.push(below[j]); len += below[j].length; }
      if (p.cls === null || defs.has(p.cls) || p.drawing !== 'forwards') continue;
      if (parts.length > 1) defs.set(p.cls, body(parts.map(item)));
      else if (!below) defs.set(p.cls, a.classes[p.cls].word);
    }
  }
  const lines = [...defs].sort((x, y) => x[0] - y[0]).map(([id, text]) => `${className(id)} = ${text}`);
  lines.push(`main = ${body(a.layers[0].pieces.map(item))}`);
  return { text: lines.join('\n') + '\n', start: a.layers[0].pieces[0].start };
}

/** The program as hexturtle reads it from an address: UTF-8, then base64url without padding. */
export function payloadOf(text: string): string {
  let bin = '';
  for (const b of new TextEncoder().encode(text)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export const hexturtleHref = (text: string): string => `${HEXTURTLE_URL}#${payloadOf(text)}`;
