/**
 * hexmachine's table format, run: rows "state symbol -> write move draw next",
 * with `*` for any symbol read and for the symbol kept, and the lines
 * `tape a [b] c`, `start A` and `blank _`. For tests.
 */
export interface Ran {
  /** The letters drawn. */
  readonly word: string;
  /** `halt`, or the state and symbol no row matched. */
  readonly end: string;
  readonly steps: number;
  /** The symbols left on the tape that are not blank. */
  readonly left: readonly string[];
}

export function runMachine(text: string, maxSteps = 5e7): Ran {
  const rows = new Map<string, readonly [write: string, move: number, draw: string, next: string]>();
  const states = new Set<string>();
  let tapeWords: string[] = [], start = '', blank = '_';
  for (const raw of text.split('\n')) {
    const w = raw.replace(/#.*/, '').trim().split(/\s+/).filter(Boolean);
    if (!w.length) continue;
    if (!w.includes('->')) {
      if (w[0] === 'tape') tapeWords = w.slice(1);
      else if (w[0] === 'start') start = w[1];
      else if (w[0] === 'blank') blank = w[1];
      else throw new Error(`not a row: ${raw}`);
      continue;
    }
    const [state, read, , write, move, draw, next] = w;
    if (w.length !== 7 || !'<->'.includes(move) || !/^[LlSrR.]$/.test(draw)) throw new Error(`not a row: ${raw}`);
    const key = `${state} ${read}`;
    if (rows.has(key)) throw new Error(`two rows for ${key}`);
    rows.set(key, [write, '<->'.indexOf(move) - 1, draw, next]);
    states.add(state);
    start ||= state;
  }
  for (const [key, r] of rows) if (r[3] !== 'halt' && !states.has(r[3])) throw new Error(`${key}: state ${r[3]} has no rows`);

  const tape = new Map<number, string>();
  let head = 0;
  tapeWords.forEach((word, i) => {
    const marked = /^\[.+\]$/.test(word);
    if (marked) head = i;
    tape.set(i, marked ? word.slice(1, -1) : word);
  });
  let state = start, word = '', steps = 0;
  for (; state !== 'halt' && steps < maxSteps; steps++) {
    const x = tape.get(head) ?? blank;
    const r = rows.get(`${state} ${x}`) ?? rows.get(`${state} *`);
    if (!r) return { word, end: `${state} ${x}`, steps, left: [...tape.values()].filter((s) => s !== blank) };
    if (r[0] !== '*') tape.set(head, r[0]);
    head += r[1];
    if (r[2] !== '.') word += r[2];
    state = r[3];
  }
  return { word, end: state === 'halt' ? 'halt' : 'cap', steps, left: [...tape.values()].filter((s) => s !== blank) };
}
