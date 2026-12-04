import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { circuitAt, findCircuits, type Circuit } from '../circuit';
import { crossingLevels, cutLevels } from '../cutLevels';
import { hexmachineHref, HEXMACHINE_URL, machineOf } from '../machine';
import { className, payloadOf, programOf } from '../program';
import { runMachine } from './hexmachine';
import { analyse, backwards, canonical, cut, drawings, legend, longestRepeat, mirrored, type Analysis } from '../repeats';

const RULE = [0, 2, 3, 4, 6, 8];
/** A third of the 57-tile circuit of 140000001, as the hexturtle README gives it. */
const THIRD_57 = 'LSLRLRRLRLRLSRLRLLR';

const rotations = (w: string): string[] => [...w].map((_, i) => w.slice(i) + w.slice(0, i));
const isRotation = (a: string, b: string): boolean => a.length === b.length && (b + b).includes(a);

const WANTED = [
  ['140000001', 4, 303],
  ['140000001', 5, 57],
  ['140000001', 6, 447],
  ['140000001', 7, 3090],
  ['120000001', 5, 516],
] as const;

const circuits = new Map<number, Circuit>();
const analyses = new Map<number, Analysis>();

beforeAll(() => {
  for (const [combo, level, length] of WANTED) {
    const [hit] = findCircuits({ subset: RULE, combo, level, length });
    const c = circuitAt(RULE, combo, hit);
    circuits.set(length, c);
    analyses.set(length, analyse(c.word));
  }
}, 120000);

describe('turn words', () => {
  it('reads the 57 as its known third three times', () => {
    const w = circuits.get(57)!.word;
    expect(w).toHaveLength(57);
    expect(isRotation(w, THIRD_57.repeat(3))).toBe(true);
  });

  it('uses only L, S and R under 023468', () => {
    for (const c of circuits.values()) expect(c.word).toMatch(/^[LSR]+$/);
  });
});

describe('drawings of a word', () => {
  it('reverses and swaps for backwards, swaps for mirrored', () => {
    expect(backwards('LlSrR')).toBe('LlSrR');
    expect(backwards('LLSr')).toBe('lSRR');
    expect(mirrored('LLSr')).toBe('RRSl');
    expect(new Set(drawings('LLSr').map(canonical)).size).toBe(1);
  });
});

describe('cutting a word', () => {
  const X = 'LLSRlRSSLrLR';

  it('finds copies drawn all four ways', () => {
    const [f, b, m, bm] = drawings(X);
    // the letters between are chosen so that no copy runs on into them
    const word = `${f}S${b}S${m}l${bm}rl`;
    const a = analyse(word);
    const g = legend(a, 0);
    expect(g.classes).toHaveLength(1);
    expect(g.classes[0]).toMatchObject({ length: X.length, copies: 4, drawn: [1, 1, 1, 1] });
    expect(a.classes[g.classes[0].cls].word).toBe(X);
    expect(g.unmatched).toBe(word.length - 4 * X.length);
  });

  it('does not count copies that overlap', () => {
    // LSLSLSL holds LSL three times, but only two clear each other
    expect(longestRepeat('LSLSLSL')).toBe(3);
    expect(cut('LSLSLSLRR', false)).toEqual([{ start: 0, length: 3 }, { start: 3, length: 1 }, { start: 4, length: 3 }, { start: 7, length: 2 }]);
    // one stretch against its own overlap is no repeat
    expect(longestRepeat('LLLL')).toBe(0);
  });

  it('leaves a word with no repeat whole', () => {
    const a = analyse('LSRRlSLr');
    expect(a.layers).toHaveLength(1);
    expect(a.layers[0].pieces).toEqual([{ start: 0, length: 8, cls: null, drawing: null }]);
  });

  it('cuts the same pieces whichever tile the word starts at', () => {
    const w = circuits.get(447)!.word;
    const want = analyses.get(447)!;
    const got = analyse(w.slice(100) + w.slice(0, 100));
    expect(got.layers.length).toBe(want.layers.length);
    got.layers.forEach((_, i) => {
      const starts = (a: Analysis, shift: number) => a.layers[i].pieces.map((p) => (p.start + shift) % w.length).sort((x, y) => x - y);
      expect(got.layers[i].pieces.length).toBe(want.layers[i].pieces.length);
      expect(starts(got, 100)).toEqual(starts(want, 0));
    });
  });

  it('covers the word once in every layer', () => {
    for (const a of analyses.values()) {
      const n = a.word.length;
      for (const l of a.layers) {
        let at = l.pieces[0].start;
        for (const p of l.pieces) {
          expect(p.start).toBe(at % n);
          at += p.length;
        }
        expect(at - l.pieces[0].start).toBe(n);
      }
    }
  });
});

describe('the circuits of 140000001', () => {
  it.each([57, 447, 3090])('cuts the %i into three identical thirds at layer 1', (length) => {
    const a = analyses.get(length)!;
    const g = legend(a, 0);
    expect(g.classes).toEqual([{ cls: 0, length: length / 3, copies: 3, drawn: [3, 0, 0, 0] }]);
    expect(g.unmatched).toBe(0);
    expect(a.classes[0].word.repeat(3)).toSatisfy((w: string) => isRotation(w, a.word));
  });

  it("finds the 57's third twice in each third of the 447, below layer 1", () => {
    const a = analyses.get(447)!;
    const thirds = rotations(THIRD_57);
    const found = a.layers.slice(1).flatMap((_, i) =>
      legend(a, i + 1).classes.filter((c) => drawings(a.classes[c.cls].word).some((w) => thirds.includes(w))).map((c) => ({ layer: i + 2, copies: c.copies })),
    );
    expect(found.length).toBeGreaterThan(0);
    expect(found[0].copies).toBe(6);
  });
});

describe('cuts against the supertiles', () => {
  it('counts each cut at the level of the crossing before its piece', () => {
    const layer = { pieces: [{ start: 2, length: 2, cls: 0, drawing: 'forwards' as const }, { start: 4, length: 2, cls: 0, drawing: 'forwards' as const }, { start: 0, length: 2, cls: null, drawing: null }] };
    expect(cutLevels([0, 3, 0, 1, 0, 2], layer)).toEqual([0, 1, 1, 1]);
    expect(crossingLevels([0, 3, 0, 1, 0, 2])).toEqual([3, 1, 1, 1]);
    expect(cutLevels([0, 1], { pieces: [{ start: 0, length: 2, cls: null, drawing: null }] })).toEqual([]);
  });
});

describe('the hexturtle program', () => {
  const file = join(homedir(), 'projects/hexturtle/hexturtle.js');
  const there = existsSync(file);

  it('names classes without the turn letters', () => {
    const names = Array.from({ length: 60 }, (_, i) => className(i));
    expect(new Set(names).size).toBe(60);
    for (const n of names) expect(n).not.toMatch(/^[LlSrR]+$/);
  });

  it('writes the 57 as one piece three times', () => {
    const a = analyses.get(57)!;
    expect(programOf(a, 0).text).toBe(`A = ${a.classes[0].word}\nmain = A*3\n`);
  });

  it('encodes as base64url without padding', () => {
    expect(payloadOf('main = L*6\n')).toBe('bWFpbiA9IEwqNgo');
    expect(payloadOf('~A?>')).not.toMatch(/[+/=]/);
  });

  it('defines only pieces that main leads to, each once', () => {
    for (const a of analyses.values()) {
      a.layers.forEach((_, k) => {
        const defs = new Map(programOf(a, k).text.trim().split('\n').map((l) => l.split(' = ') as [string, string]));
        const reached = new Set(['main']);
        const todo = ['main'];
        while (todo.length) {
          for (const name of defs.get(todo.pop()!)!.match(/[A-Za-z][A-Za-z0-9]*/g) ?? []) {
            if (defs.has(name) && !reached.has(name)) { reached.add(name); todo.push(name); }
          }
        }
        expect([...defs.keys()].filter((name) => !reached.has(name))).toEqual([]);
        expect(new Set(defs.values()).size).toBe(defs.size);
        // every class of the layer shown has its name in the program
        for (const c of legend(a, k).classes) expect(defs.has(className(c.cls))).toBe(true);
      });
    }
  });

  it('writes a stretch with no class in the pieces below it', () => {
    // the 303 has two stretches with no copy at layer 1; at layer 2 they hold pieces E and F
    const a = analyses.get(303)!;
    expect(programOf(a, 0).text.split('\n')).toHaveLength(3);
    const main = programOf(a, 1).text.trim().split('\n').pop()!;
    expect(main).toMatch(/\bE\b/);
    expect(main).toMatch(/\bF\b/);
  });

  it.skipIf(!there)('expands back to the turn word at every layer', () => {
    const turtle = createRequire(import.meta.url)(file) as { parse(t: string): unknown; expand(p: unknown): { turns: number[] }; wordOf(t: number[]): string };
    for (const a of analyses.values()) {
      a.layers.forEach((_, k) => {
        const p = programOf(a, k);
        const drawn = turtle.wordOf(turtle.expand(turtle.parse(p.text)).turns);
        expect(drawn).toBe(a.word.slice(p.start) + a.word.slice(0, p.start));
      });
    }
  });
});

describe('the hexmachine program', () => {
  const rowsOf = (text: string): number => text.split('\n').filter((l) => l.includes('->')).length;

  it('draws pieces forwards, backwards, mirrored and both', () => {
    const B = 'LLRSR', A = 'LS' + backwards(B) + mirrored(B).repeat(2);
    const r = runMachine(machineOf("A = LS B' ~B*2\nB = LLR C\nC = SR\nmain = A ~A' C' ~C' S"));
    expect(r.end).toBe('halt');
    expect(r.word).toBe(A + mirrored(backwards(A)) + backwards('SR') + mirrored(backwards('SR')) + 'S');
  });

  it('makes a lap of each copy when main is one piece several times, and leaves the tape clear', () => {
    const text = machineOf('A = L B\nB = SR\nmain = A*4');
    expect(text).toMatch(/^tape 1 1 1 \[1\]$/m);
    const r = runMachine(text);
    expect(r).toMatchObject({ end: 'halt', word: 'LSR'.repeat(4), left: [] });
  });

  it('keeps item 20 of A apart from item 0 of A2', () => {
    const r = runMachine(machineOf('A = L*21\nA2 = R S\nmain = A A2'));
    expect(r).toMatchObject({ end: 'halt', word: 'L'.repeat(21) + 'RS' });
  });

  it('draws the turn word at every layer', () => {
    for (const a of analyses.values()) {
      a.layers.forEach((_, k) => {
        const p = programOf(a, k);
        const r = runMachine(machineOf(p.text));
        expect(r.end).toBe('halt');
        expect(r.word).toBe(a.word.slice(p.start) + a.word.slice(0, p.start));
        expect(r.left).toEqual([]);
      });
    }
  });

  it('has a row for each item of each piece in each way it is drawn, and three more', () => {
    expect(rowsOf(machineOf(programOf(analyses.get(57)!, 0).text))).toBe(22);
    const a = analyses.get(3090)!;
    expect(rowsOf(machineOf(programOf(a, a.layers.length - 1).text))).toBe(452);
  });

  it('is addressed as hexturtle addresses its programs', () => {
    const text = programOf(analyses.get(57)!, 0).text;
    expect(hexmachineHref(text)).toBe(`${HEXMACHINE_URL}#${payloadOf(machineOf(text))}`);
  });

  const file = join(homedir(), 'projects/hexmachine/hexmachine.js');
  it.skipIf(!existsSync(file))('is read and run by hexmachine itself', () => {
    interface M { end: { kind: string } | null; turns: Int8Array; hexagons: number; run(budget: number): boolean }
    const hm = createRequire(import.meta.url)(file) as { parse(t: string): unknown; machine(p: unknown): M; wordOf(t: Int8Array, n: number): string };
    for (const a of analyses.values()) {
      a.layers.forEach((_, k) => {
        const p = programOf(a, k);
        const m = hm.machine(hm.parse(machineOf(p.text)));
        m.run(1e7);
        expect(m.end?.kind).toBe('halt');
        expect(hm.wordOf(m.turns, m.hexagons)).toBe(a.word.slice(p.start) + a.word.slice(0, p.start));
      });
    }
  });
});
