/**
 * A breakdown written as a hexmachine program
 * (https://github.com/bohemian-miser/hexmachine): a Turing machine that draws
 * the circuit from its pieces, with a call stack on the tape. A port of
 * hexmachine's `tools/stack.js`.
 *
 * A cell of the stack is one piece being drawn: its symbol names the piece,
 * the item of it drawn last, and the way the piece is being drawn. `B2` is
 * item 2 of B forwards, `B2'` backwards, `~B2` mirrored, `~B2'` both. The
 * state `ret` reads the top of the stack, moves it on one item and either
 * draws that letter or steps right into the state that starts the piece the
 * item names. Past a piece's last item the cell is cleared and `ret` reads
 * the one to its left. Left of the stack are the laps still to draw.
 *
 * Rows: one for each item of each piece in each way the piece is drawn, and
 * three more.
 */
import { payloadOf } from './program';

export const HEXMACHINE_URL = 'https://bohemian-miser.github.io/hexmachine/';

/** What the pages call the links to the two machines of a circuit: this one, and the address machine (`addressMachine.ts`). */
export const MACHINE_LABEL = { pieces: 'hexmachine: pieces', address: 'hexmachine: address' } as const;

/** A letter, or a piece drawn by `mark`: 1 backwards, 2 mirrored, 3 both. */
type Item = { readonly letter: string } | { readonly name: string; readonly mark: number };

export interface Breakdown {
  readonly rules: ReadonlyMap<string, readonly Item[]>;
  /** The piece that draws the circuit: `main`, else the last one defined. */
  readonly main: string;
}

const SWAP: Record<string, string> = { L: 'R', R: 'L', l: 'r', r: 'l', S: 'S' };
const ITEM = /^(?:([LlSrR]+)|(~?)([A-Za-z_][A-Za-z0-9_]*)('?))(?:\*(\d+))?$/;

/**
 * A hexturtle program without brackets, as `programOf` and `write` give it:
 * lines "name = item item …", an item being letters, a name, `name'`,
 * `~name` or `~name'`, each perhaps with `*n`. Repeats are written out.
 */
export function read(text: string): Breakdown {
  const rules = new Map<string, Item[]>();
  let last = '';
  for (const raw of text.split('\n')) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) continue;
    const at = line.indexOf('=');
    if (at < 0) throw new Error(`not a definition: ${line}`);
    const name = line.slice(0, at).trim(), items: Item[] = [];
    for (const word of line.slice(at + 1).trim().split(/\s+/)) {
      const m = ITEM.exec(word);
      if (!m) throw new Error(`${name}: not letters or a piece: ${word}`);
      const one: Item[] = m[1] ? [...m[1]].map((letter) => ({ letter })) : [{ name: m[3], mark: (m[4] ? 1 : 0) | (m[2] ? 2 : 0) }];
      for (let k = Number(m[5] ?? 1); k > 0; k--) items.push(...one);
    }
    if (!items.length) throw new Error(`${name} is empty`);
    rules.set(name, items);
    last = name;
  }
  for (const [name, items] of rules) for (const it of items) if ('name' in it && !rules.has(it.name)) throw new Error(`${name}: no piece called ${it.name}`);
  if (!rules.size) throw new Error('no pieces');
  return { rules, main: rules.has('main') ? 'main' : last };
}

/**
 * A state or, with an item number, a cell. A name that ends in a digit is
 * set off from the number by a dot: item 20 of A is `A20`, item 0 of A2 is
 * `A2.0`.
 */
const tag = (name: string, mark: number, i: number | '' = ''): string =>
  `${mark & 2 ? '~' : ''}${name}${i !== '' && /\d$/.test(name) ? '.' : ''}${i}${mark & 1 ? "'" : ''}`;

/** How much of a table one of its circuits uses. */
export interface RowCount {
  /** Rows it uses. */
  readonly rows: number;
  /** Of those, rows a circuit before it uses. */
  readonly before: number;
  /** Of those, rows no other circuit uses. */
  readonly own: number;
}

export interface Machines {
  /** A program for each circuit: the same rows under a tape of its own. */
  readonly programs: readonly string[];
  readonly counts: readonly RowCount[];
}

/**
 * One table for several circuits of a breakdown, `entries` naming the piece
 * that draws each. Circuit k is started by a k on the tape, one for each lap:
 * a circuit that is one piece n times forwards is n laps of that piece.
 */
export function machinesOf(text: string, entries: readonly string[]): Machines {
  const g = read(text);
  const starts = entries.map((entry) => {
    const m = g.rules.get(entry);
    if (!m) throw new Error(`no piece called ${entry}`);
    const first = m[0];
    const lap = 'name' in first && first.mark === 0 && m.every((it) => 'name' in it && it.name === first.name && it.mark === 0);
    return lap ? { top: first.name, laps: m.length } : { top: entry, laps: 1 };
  });

  // per state: the rows of its piece drawn its way, and the states they go to
  const states = new Map<string, { rows: string[]; calls: string[] }>(), todo: [string, number][] = [];
  const stateOf = (name: string, mark: number): string => {
    const state = tag(name, mark);
    if (!states.has(state)) { states.set(state, { rows: [], calls: [] }); todo.push([name, mark]); }
    return state;
  };
  for (const s of starts) stateOf(s.top, 0);
  for (let t = 0; t < todo.length; t++) {
    const [name, mark] = todo[t], items = g.rules.get(name)!, at = states.get(tag(name, mark))!;
    /** The row that leaves item `from` of the piece (-1: starts it). */
    const step = (state: string, cell: string, from: number): void => {
      const i = mark & 1 ? (from < 0 ? items.length : from) - 1 : from + 1;
      if (i < 0 || i >= items.length) return; // the * row of `ret` clears the cell
      const it = items[i], write = tag(name, mark, i);
      if ('letter' in it) at.rows.push(`${state} ${cell} -> ${write} - ${mark === 1 || mark === 2 ? SWAP[it.letter] : it.letter} ret`);
      else {
        const child = stateOf(it.name, mark ^ it.mark);
        at.rows.push(`${state} ${cell} -> ${write} > . ${child}`);
        at.calls.push(child);
      }
    };
    step(tag(name, mark), '*', -1);
    for (let i = 0; i < items.length; i++) step('ret', tag(name, mark, i), i);
  }
  const rows = [
    ...starts.map((s, k) => `ret ${k + 1} -> ${k + 1} - . ${s.top}`),
    'ret _ -> _ - . halt',
    'ret * -> _ < . ret',
    ...[...states.values()].flatMap((s) => s.rows),
  ];

  // the states each circuit reaches; a circuit also uses its own starting row and the two rows after them
  const reached = starts.map((s) => {
    const seen = new Set([tag(s.top, 0)]);
    for (const state of seen) for (const c of states.get(state)!.calls) seen.add(c);
    return seen;
  });
  const size = (of: Iterable<string>): number => { let n = 0; for (const state of of) n += states.get(state)!.rows.length; return n; };
  const counts = reached.map((mine, k): RowCount => {
    const before = new Set(reached.slice(0, k).flatMap((r) => [...r])), others = new Set(reached.flatMap((r, j) => (j === k ? [] : [...r])));
    return {
      rows: 3 + size(mine),
      before: k ? 2 + size([...mine].filter((state) => before.has(state))) : 0,
      own: 1 + (starts.length > 1 ? 0 : 2) + size([...mine].filter((state) => !others.has(state))),
    };
  });
  return {
    programs: starts.map((s, k) => [`tape ${`${k + 1} `.repeat(s.laps - 1)}[${k + 1}]`, 'start ret', '', ...rows, ''].join('\n')),
    counts,
  };
}

/** The machine for a breakdown: the table of its `main`. */
export function machineOf(text: string): string {
  const g = read(text);
  return machinesOf(text, [g.main]).programs[0];
}

/** Firefox takes no address over 1,048,576 characters, and Chrome none over 2,097,152. */
export const HREF_CAP = 1000000;

/** A machine's address in hexmachine, the program encoded as hexturtle encodes its own; null when it is over `HREF_CAP`. */
export function machineHref(program: string): string | null {
  const href = `${HEXMACHINE_URL}#${payloadOf(program)}`;
  return href.length > HREF_CAP ? null : href;
}

/** The address of a breakdown's machine. */
export const hexmachineHref = (text: string): string | null => machineHref(machineOf(text));
