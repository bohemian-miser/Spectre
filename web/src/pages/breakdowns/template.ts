/**
 * What a circuit's turn word has in common with others': its symmetry, and
 * the template of its breakdown into repeated pieces.
 *
 * The word is a ring, and the walk that wrote it could have started at any
 * tile, gone round either way, or been drawn mirrored. So everything here is
 * computed from one spelling of the ring, `ringForm`: of all the rotations of
 * the word's four drawings (`drawings` in `repeats/repeats.ts`), the least by
 * character code. Two words spell the same ring exactly when their ring
 * forms are equal, so a symmetry or template cannot depend on the walk.
 *
 * Symmetry is read from the word alone. `repeat` is the largest k with
 * word = unit*k. `same` lists the drawings other than forwards that give the
 * same ring. For a circuit only 'backwards and mirrored' can be among them
 * (the circuit has a mirror axis): the other two change the sign of the total
 * turn, which is a full turn for a closed path.
 *
 * A template is a breakdown with the contents of its pieces removed. The
 * breakdown comes from a `Cutter` as a hexturtle program
 * (`repeats/program.ts`); the template keeps its sentences and
 *  - names the pieces afresh in the order they are first met, reading `main`
 *    and then each piece's sentence in the order the pieces were named;
 *  - keeps the marks (`'` backwards, `~` mirrored) and the counts (`*3`);
 *  - writes every run of raw letters, of any length, as one `·`;
 *  - leaves out a sentence that is `·` alone.
 * The template at depth 0 is `main` alone; depth d adds the sentences of the
 * pieces d layers down.
 *
 * A program makes choices a template must not keep, so the template is
 * spelled one way:
 *  - which copy of a piece is the unmarked one. Here it is the first copy
 *    met; the piece's sentence is rewritten for that copy (read from the far
 *    end for a backwards one), and the marks of the others are given
 *    relative to it. So `A ~A' ·` and `A · ~A'`, one ring read from each of
 *    its two copies, come out alike.
 *  - a mark on a piece that is its own image. `C'` and `~C` are one drawing
 *    when C reads the same in reverse (LRL); the least of the equal marks is
 *    written, in the order none, `'`, `~`, `~'`.
 *  - where `main` starts and which way it reads. Every start and both
 *    directions are tried. Kept is the one that writes `main` in the fewest
 *    items (a run of copies is not split across the ends), of those the
 *    template with the fewest marked copies, and of those the one that sorts first
 *    as text. Letters sort before `·`, so it starts with a piece.
 */
import { className, programOf } from '../repeats/program';
import { DRAWINGS, analyse, drawings, type Drawing } from '../repeats/repeats';

/** Where the least rotation of `w` starts (Booth, 1980). */
export function leastRotation(w: string): number {
  const n = w.length;
  const f = new Int32Array(2 * n).fill(-1);
  let k = 0;
  for (let j = 1; j < 2 * n; j++) {
    const c = w.charCodeAt(j % n);
    let i = f[j - k - 1];
    while (i !== -1 && c !== w.charCodeAt((k + i + 1) % n)) {
      if (c < w.charCodeAt((k + i + 1) % n)) k = j - i - 1;
      i = f[i];
    }
    if (i === -1 && c !== w.charCodeAt((k + i + 1) % n)) {
      if (c < w.charCodeAt((k + i + 1) % n)) k = j;
      f[j - k] = -1;
    } else f[j - k] = i + 1;
  }
  return k;
}

const turned = (w: string, by: number): string => w.slice(by) + w.slice(0, by);
const least = (w: string): string => turned(w, leastRotation(w));

/** The ring's one spelling: the least rotation of the least of its four drawings. */
export function ringForm(word: string): string {
  return drawings(word).map(least).reduce((a, b) => (b < a ? b : a));
}

export interface Symmetry {
  /** The largest k with word = unit*k. */
  readonly repeat: number;
  /** The drawings, other than forwards, that give the same ring. */
  readonly same: readonly Drawing[];
}

/** The largest k with `word` = unit*k. */
export function repeatOf(word: string): number {
  const n = word.length;
  // the border table: n - fail[n] is the least period of the word as a line
  const fail = new Int32Array(n + 1);
  for (let i = 1, k = 0; i < n; i++) {
    while (k && word[i] !== word[k]) k = fail[k];
    if (word[i] === word[k]) k++;
    fail[i + 1] = k;
  }
  const period = n - fail[n];
  return n > 0 && n % period === 0 ? n / period : 1;
}

export function symmetryOf(word: string): Symmetry {
  const [forwards, ...others] = drawings(word).map(least);
  return { repeat: repeatOf(word), same: DRAWINGS.slice(1).filter((_, i) => others[i] === forwards) };
}

/** `A*3`, `no repeat`, and after it the drawings that give the same ring. */
export function symmetryLabel(s: Symmetry): string {
  const head = s.repeat > 1 ? `A*${s.repeat}` : 'no repeat';
  return s.same.length ? `${head}, same ${s.same.join(', ')}` : head;
}

/**
 * A way of cutting a ring into pieces: given the word, its breakdown down to
 * each depth as a hexturtle program (0: `main` in the pieces of the first
 * cut), the deepest there is when asked for more.
 */
export type Cutter = (word: string) => (depth: number) => string;

/** The cut at the longest repeated stretch, layer by layer (`repeats/repeats.ts`). */
export const longestRepeatCut: Cutter = (word) => {
  const a = analyse(word);
  return (depth) => programOf(a, Math.min(depth, a.layers.length - 1)).text;
};

const RAW = /^([LSRlr]+)(?:\*(\d+))?$/;
const NAMED = /^(~?)([A-Z]\d*)('?)(?:\*(\d+))?$/;
export const RAW_MARK = '·';

/** A piece drawn some way (`mark`: 1 backwards, 2 mirrored, 3 both), or raw letters (`name` null). */
interface Token { readonly name: string | null; readonly letters: string; readonly mark: number }

const drawn = (w: string, mark: number): string => drawings(w)[mark === 3 ? 3 : mark];

function tokensOf(sentence: string): Token[] {
  const out: Token[] = [];
  for (const t of sentence.split(' ').filter(Boolean)) {
    const raw = RAW.exec(t), named = raw ? null : NAMED.exec(t);
    if (!raw && !named) throw new Error(`not a piece or letters: ${t}`);
    const token: Token = raw ? { name: null, letters: raw[1], mark: 0 } : { name: named![2], letters: '', mark: (named![3] ? 1 : 0) | (named![1] ? 2 : 0) };
    for (let k = Number((raw ? raw[2] : named![4]) ?? 1); k > 0; k--) out.push(token);
  }
  return out;
}

/** A sentence as its piece drawn by `mark` reads: every piece in it drawn that way too, from the far end if backwards. */
const redrawn = (tokens: readonly Token[], mark: number): Token[] => {
  const out = tokens.map((t) => (t.name === null ? t : { ...t, mark: t.mark ^ mark }));
  return mark & 1 ? out.reverse() : out;
};

/** The template of a hexturtle program. */
export function templateOfProgram(text: string): string {
  const sentences = new Map<string, Token[]>();
  for (const line of text.split('\n')) {
    const at = line.indexOf(' = ');
    if (at > 0) sentences.set(line.slice(0, at), tokensOf(line.slice(at + 3)));
  }
  const sentence = (name: string): Token[] => {
    const s = sentences.get(name);
    if (!s) throw new Error(`no sentence for ${name}`);
    return s;
  };
  const words = new Map<string, string>();
  const wordOf = (name: string): string => {
    let w = words.get(name);
    if (w === undefined) words.set(name, (w = sentence(name).map((t) => (t.name === null ? t.letters : drawn(wordOf(t.name), t.mark))).join('')));
    return w;
  };
  // per piece and mark: the least mark that draws the same
  const leastMarks = new Map<string, number[]>();
  const leastMark = (name: string, mark: number): number => {
    let m = leastMarks.get(name);
    if (!m) {
      const w = wordOf(name);
      const images = [0, 1, 2, 3].map((g) => drawn(w, g));
      leastMarks.set(name, (m = images.map((image) => images.indexOf(image))));
    }
    return m[mark];
  };

  const write = (main: readonly Token[]): string => {
    const named = new Map<string, { name: string; home: number }>();
    const order: string[] = [];
    const line = (tokens: readonly Token[]): string => {
      const items: string[] = [];
      for (const t of tokens) {
        if (t.name === null) {
          if (items[items.length - 1] !== RAW_MARK) items.push(RAW_MARK);
          continue;
        }
        let e = named.get(t.name);
        if (!e) {
          named.set(t.name, (e = { name: className(named.size), home: leastMark(t.name, t.mark) }));
          order.push(t.name);
        }
        const mark = leastMark(t.name, t.mark ^ e.home);
        items.push(`${mark & 2 ? '~' : ''}${e.name}${mark & 1 ? "'" : ''}`);
      }
      const out: string[] = [];
      for (let i = 0; i < items.length; ) {
        let j = i;
        while (j < items.length && items[j] === items[i]) j++;
        out.push(j - i > 1 ? `${items[i]}*${j - i}` : items[i]);
        i = j;
      }
      return out.join(' ');
    };
    const lines = [`main = ${line(main)}`];
    for (let i = 0; i < order.length; i++) {
      const e = named.get(order[i])!;
      const s = line(redrawn(sentence(order[i]), e.home));
      if (s !== RAW_MARK) lines.push(`${e.name} = ${s}`);
    }
    return lines.join('\n');
  };

  // `main` is a ring: letters at its two ends are one run
  let main = sentence('main');
  if (main.length > 1 && main[0].name === null && main[main.length - 1].name === null) main = main.slice(0, -1);
  let best: string | null = null, bestCost = Infinity;
  for (const way of [main, redrawn(main, 1)]) {
    for (let r = 0; r < way.length; r++) {
      const t = write([...way.slice(r), ...way.slice(0, r)]);
      const end = t.indexOf('\n');
      const items = (end < 0 ? t : t.slice(0, end)).split(' ').length;
      // marked copies, a run counted in full
      let marked = 0;
      for (const m of t.matchAll(/(~?)[A-Z]\d*('?)(?:\*(\d+))?(?= |\n|$)/g)) if (m[1] || m[2]) marked += Number(m[3] ?? 1);
      const cost = items * 1e6 + marked;
      if (cost < bestCost || (cost === bestCost && t < best!)) { best = t; bestCost = cost; }
    }
  }
  return best ?? `main = ${RAW_MARK}`;
}

/** The templates of a ring at depths 0 to `depth`. */
export function templatesOf(word: string, depth: number, cutter: Cutter = longestRepeatCut): string[] {
  const at = cutter(ringForm(word));
  return Array.from({ length: depth + 1 }, (_, d) => templateOfProgram(at(d)));
}
