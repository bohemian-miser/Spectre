/**
 * What the Pieces page draws of a grammar: each circuit's layers as rows of
 * pieces, every piece with a key that its copies share, and the keys' names.
 *
 * By piece, a key is a word: every piece written at least twice in the
 * circuits, of two letters or more. Layers are by rank (`grammar.ts`), so a
 * word is whole in the same layers in every circuit.
 * By place, a key is a place of the arrangement (`arrangement.ts`): pieces
 * that correspond between a circuit and its neighbour. Layers are by depth.
 * A piece with no key is drawn muted.
 *
 * Names run in the order pieces are met, a layer at a time across the
 * circuits.
 */
import { className } from '../repeats/program';
import { agreement, place, type Agreement } from './arrangement';
import { layersOf, nodesOf, unroll, type Grammar, type Layering, type Node } from './grammar';

export interface LayerRow {
  readonly start: Int32Array;
  readonly length: Int32Array;
  /** -1 for a piece with no key. */
  readonly key: Int32Array;
  /** The drawing of each piece, as two bits, against the first piece of its key in its circuit. */
  readonly mark: Uint8Array;
}

export interface KeyInfo {
  readonly name: string;
  /** Per circuit: the copies it has there, and their length (0 where it has none). */
  readonly copies: readonly number[];
  readonly length: readonly number[];
  /** Per circuit: every copy at any depth, as its first letter and its letters, in pairs. */
  readonly at: readonly Int32Array[];
}

export interface View {
  /** Per circuit, per layer. */
  readonly rows: readonly (readonly LayerRow[])[];
  readonly keys: readonly KeyInfo[];
}

export interface Views {
  readonly piece: View;
  readonly place: View;
  /** Per circuit after the first: how far its arrangement follows the one before. */
  readonly agreement: readonly Agreement[];
}

function view(g: Grammar, trees: ReturnType<typeof unroll>, by: Layering, keyOf: (x: Node) => number | null): View & { ids: Map<number, number> } {
  // keys in the order met, a row of every circuit at a time
  const ids = new Map<number, number>();
  const keys: { copies: number[]; length: number[]; at: number[][] }[] = [];
  let rows = trees.map((t) => t.row as readonly Node[]);
  while (rows.some((r) => r.length)) {
    rows.forEach((row, m) => {
      for (const x of row) {
        const k = keyOf(x);
        if (k === null) continue;
        let id = ids.get(k);
        if (id === undefined) { ids.set(k, (id = keys.length)); keys.push({ copies: trees.map(() => 0), length: trees.map(() => 0), at: trees.map(() => []) }); }
        keys[id].copies[m]++;
        keys[id].length[m] ||= x.length;
        keys[id].at[m].push(x.start, x.length);
      }
    });
    rows = rows.map((row) => row.flatMap((x) => x.kids ?? []));
  }
  const layers = layersOf(g, trees, by);
  return {
    ids,
    keys: keys.map((k, i) => ({ name: className(i), copies: k.copies, length: k.length, at: k.at.map((a) => Int32Array.from(a)) })),
    rows: layers.map((member) => {
      // per key, the first piece met in this circuit: marks are against it
      const first = new Map<number, Node>();
      return member.map((row): LayerRow => {
        const out = { start: new Int32Array(row.length), length: new Int32Array(row.length), key: new Int32Array(row.length), mark: new Uint8Array(row.length) };
        row.forEach((x, i) => {
          const k = keyOf(x);
          out.start[i] = x.start;
          out.length[i] = x.length;
          out.key[i] = k === null ? -1 : ids.get(k)!;
          if (k === null) return;
          const f = first.get(k) ?? (first.set(k, x), x);
          if (f.rule !== x.rule) return;
          const same = g.rules[x.rule].same;
          let d = f.d ^ x.d;
          for (let e = 0; e < d; e++) if (same & (1 << (d ^ e))) { d = e; break; }
          out.mark[i] = d;
        });
        return out;
      });
    }),
  };
}

/** The views of a grammar, and the name the page gives a rule's word, if it has one. */
export function viewsOf(g: Grammar): { views: Views; nameOf: (rule: number) => string | undefined } {
  const trees = unroll(g);
  place(g, trees);
  const written = new Int32Array(g.rules.length);
  for (const t of trees) for (const x of nodesOf(t)) written[x.rule]++;
  const { ids, ...piece } = view(g, trees, 'rank', (x) => (written[x.rule] > 1 && x.length > 1 ? x.rule : null));
  const { ids: _, ...places } = view(g, trees, 'depth', (x) => (x.matched ? x.place : null));
  return {
    views: { piece, place: places, agreement: trees.slice(1).map(agreement) },
    nameOf: (rule) => { const id = ids.get(rule); return id === undefined ? undefined : piece.keys[id].name; },
  };
}
