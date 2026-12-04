/**
 * The address machine of a combination as a hexmachine program
 * (https://github.com/bohemian-miser/hexmachine): a Turing machine that draws
 * any closed strand of the combination. A port of hexmachine's
 * `tools/address.js`, with the substitution tables and the pairings read
 * from `core`.
 *
 * The tape holds a tile's address and the machine rewrites it into the next
 * tile's. Crossing an edge is a sum on the address (`core/transducer.ts`):
 * climb while the edge is on the outside of the hexagon above, cross inside
 * the first one where it is not, and come back down the other side.
 *
 * The tape is `=>e >e $ cell =s cell =s …`. A cell `Psi.3` says the tile, or
 * the hexagon the cell before it names, is slot 3 of a Psi. `>e` is the edge
 * the strand came into the tile by. Each cell has beside it the slot it
 * started with, `=s`, and `=>e` is the edge the strand started with; the
 * machine halts when the address and the edge are back to those.
 *
 * States: `in e` draws the tile the strand has come into by edge e and
 * leaves it; `up j` climbs with edge j of the hexagon below; `dn T e` comes
 * down into a T by its edge e; `put e` writes the edge; `chk` and `cmp s`
 * compare the address with where it started, `diff` and `same` carry the
 * answer back down. A cell passed on the way up holds `^i`, which piece of
 * the edge to take coming down.
 *
 * The tables of two combinations differ only in the `in e` rows.
 */
import { HEX_TYPES, addressFromId, childType, edgeParts, locateChildEdge, type HexType } from '../../core';
import { pairingTable, patternOf } from '../walker/walk';
import { HEXMACHINE_URL } from './machine';
import { payloadOf } from './program';

/** The turn from coming in by edge `entry` to leaving by edge `exit`. */
const turn = (entry: number, exit: number): string => 'SrR?Ll'[(((exit - entry - 3) % 6) + 6) % 6];

/** The rows for a rule and a combination of it. */
export function addressRows(subset: readonly number[], combo: string): string[] {
  const exits = pairingTable(patternOf(subset, combo));
  const out: string[] = [], cells: [HexType, number][] = [];
  for (const P of HEX_TYPES) for (let s = 0; s < 8; s++) if (childType(P, s)) cells.push([P, s]);
  const entries = [...new Set(HEX_TYPES.flatMap((T) => [...exits.get(T)!.keys()]))].sort((a, b) => a - b);

  for (const e of entries) out.push(`rd >${e} -> * > . go${e}`);
  for (const e of entries) out.push(`go${e} $ -> * > . in${e}`);
  for (const e of entries) out.push(`put${e} $ -> * < . put${e}`, `put${e} * -> >${e} > . chk`);
  out.push('', 'chk $ -> * > . chk', 'chk _ -> * < . same');
  for (const [P, s] of cells) out.push(`chk ${P}.${s} -> * > . cmp${s}`);
  for (let s = 0; s < 8; s++) out.push(`cmp${s} =${s} -> * > . chk`, `cmp${s} * -> * < . diff`);
  out.push('diff * -> * < . diff', 'diff $ -> * < . rd', 'same * -> * < . same', 'same $ -> * < . eq');
  for (const e of entries) out.push(`eq >${e} -> * < . eq${e}`);
  for (const e of entries) out.push(`eq${e} =>${e} -> * - . halt`, `eq${e} * -> * > . rd`);

  // across an edge of slot s of a P, from the state that knows the edge
  const cross = (state: string, P: HexType, s: number, edge: number, draw: string, inside: (T: HexType, e: number) => string): void => {
    const loc = locateChildEdge(P, s, edge);
    if (loc.kind === 'outside') out.push(`${state} ${P}.${s} -> ^${loc.n - 1 - loc.i} > ${draw} up${loc.j}`);
    else out.push(`${state} ${P}.${s} -> ${P}.${loc.s} < ${draw} ${inside(childType(P, loc.s)!, loc.e)}`);
  };
  out.push('');
  for (const e of entries) for (const [P, s] of cells) {
    const exit = exits.get(childType(P, s)!)!.get(e);
    if (exit !== undefined) cross(`in${e}`, P, s, exit, turn(e, exit), (_, e2) => `put${e2}`);
  }
  out.push('');
  for (let j = 0; j < 6; j++) {
    for (const [P, s] of cells) cross(`up${j}`, P, s, j, '.', (T, e2) => `dn${T}${e2}`);
    out.push(`up${j} * -> * > . up${j}`, `up${j} _ -> * - . halt   # off the top of the address`);
  }
  out.push('');
  for (const T of HEX_TYPES) for (let e = 0; e < 6; e++) {
    edgeParts(T, e).forEach((part, r) => out.push(`dn${T}${e} ^${r} -> ${T}.${part.s} < . dn${childType(T, part.s)}${part.e}`));
    out.push(`dn${T}${e} * -> * < . dn${T}${e}`);
    if (entries.includes(e)) out.push(`dn${T}${e} $ -> * < . put${e}`);
  }
  return out;
}

/** A tile on a strand: the type of the largest hexagon, the slots down from it to the tile, and the edge the strand comes in by. */
export interface Tile { readonly root: HexType; readonly id: string; readonly entry: number }

/** The tape for a tile. */
export function addressTape(t: Tile): string {
  const cells = addressFromId(t.root, t.id).path.map((l) => `${l.parent}.${l.slot} =${l.slot}`);
  return `tape =>${t.entry} [>${t.entry}] $ ${cells.join(' ')}`;
}

/** The program that draws the strand through a tile: the combination's rows under the tile's tape. */
export function addressProgram(subset: readonly number[], combo: string, t: Tile, title?: string): string {
  return [...(title ? [`# ${title}`] : []), addressTape(t), 'start rd', '', ...addressRows(subset, combo), ''].join('\n');
}

/**
 * A program as hexmachine's `link.js` packs it: `~`, then the UTF-8 bytes
 * deflated (raw) in base64url without padding. Where that is no shorter, or
 * the browser cannot deflate, the bytes themselves in base64url.
 */
export async function pack(text: string): Promise<string> {
  const long = payloadOf(text);
  if (typeof CompressionStream === 'undefined') return long;
  const deflated = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  let bin = '';
  for (const b of new Uint8Array(await new Response(deflated).arrayBuffer())) bin += String.fromCharCode(b);
  const short = `~${btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
  return short.length < long.length ? short : long;
}

/** The circuit of `tiles` tiles through a tile, as a link that opens its address machine in hexmachine. */
export async function addressHref(subset: readonly number[], combo: string, t: Tile, tiles: number): Promise<string> {
  const title = `Spectre address machine, rule ${subset.join('')}, combination ${combo}: ${tiles.toLocaleString('en-US')} tiles.`;
  return `${HEXMACHINE_URL}#${await pack(addressProgram(subset, combo, t, title))}`;
}
