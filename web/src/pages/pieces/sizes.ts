/**
 * How much it takes to write each circuit of a dictionary.
 *
 * A program (`write` in `repeats/program.ts`) is counted in symbols: every
 * letter, every piece and every repeat count written, in the circuits' rows
 * and in the definitions. A symbol is one of three letters or one of the
 * pieces defined in one of its four drawings, so it costs
 * log2(3 + 4 × pieces) bits.
 *
 * Alone, a circuit pays for its own program. Given the circuits before it,
 * it pays for the symbols its row and its new definitions add to the
 * program of those circuits, at the cost of a symbol in the larger
 * dictionary.
 */
import { write } from '../repeats/program';
import type { Grammar } from './grammar';

export const bitsOf = (symbols: number, pieces: number): number => symbols * Math.log2(3 + 4 * pieces);

export interface Size {
  readonly tiles: number;
  /** Its own program. */
  readonly symbols: number;
  readonly pieces: number;
  readonly bits: number;
  /** Symbols added to the program of the circuits before it, their cost, and the pieces among them. */
  readonly added: number;
  readonly given: number;
  readonly fresh: number;
}

export function sizes(g: Grammar): Size[] {
  let before = { symbols: 0, pieces: 0 };
  return g.words.map((w, m) => {
    const own = write(g, [m]);
    const upTo = write(g, g.words.slice(0, m + 1).map((_, i) => i), undefined, g.words.map((_, i) => `c${i}`));
    const size: Size = {
      tiles: w.length,
      symbols: own.symbols,
      pieces: own.pieces,
      bits: bitsOf(own.symbols, own.pieces),
      added: upTo.symbols - before.symbols,
      given: bitsOf(upTo.symbols - before.symbols, upTo.pieces),
      fresh: upTo.pieces - before.pieces,
    };
    before = upTo;
    return size;
  });
}

/** The whole dictionary's program: symbols, pieces and bits for all the circuits together. */
export function total(g: Grammar): { symbols: number; pieces: number; bits: number } {
  const all = write(g, g.words.map((_, i) => i), undefined, g.words.map((_, i) => `c${i}`));
  return { symbols: all.symbols, pieces: all.pieces, bits: bitsOf(all.symbols, all.pieces) };
}
