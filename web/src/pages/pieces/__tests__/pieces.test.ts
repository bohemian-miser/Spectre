import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { HexType } from '../../../core';
import { HarmonicsEngine } from '../../harmonics/harmonicsJob';
import { runMachine } from '../../repeats/__tests__/hexmachine';
import { circuitAt, circuitThrough, findCircuits } from '../../repeats/circuit';
import { machineOf, machinesOf } from '../../repeats/machine';
import { write } from '../../repeats/program';
import { analyse, backwards, mirrored } from '../../repeats/repeats';
import { agreement, place } from '../arrangement';
import { cutApart, draw, gather, inlineOnce, layersOf, nodesOf, spell, unroll, type Grammar } from '../grammar';
import { cheapest, exhaustive, maximalRepeats, optimal } from '../optimal';
import { grammarOf, METHODS } from '../piecesJob';
import { rePair } from '../repair';
import { bitsOf, sizes, total } from '../sizes';
import { cutTogether, wound } from '../together';
import { viewsOf } from '../views';

const RULE = [0, 2, 3, 4, 6, 8];
const words = new Map<number, string>();

beforeAll(() => {
  for (const [level, length] of [[5, 57], [6, 447], [7, 3090]] as const) {
    const [hit] = findCircuits({ subset: RULE, combo: '140000001', level, length });
    words.set(length, circuitAt(RULE, '140000001', hit).word);
  }
}, 120000);

/** Whether each circuit's row spells its word from its start. */
const expands = (g: Grammar): boolean => g.mains.every((m, i) => spell(g.rules, m.body) === g.words[i].slice(m.start) + g.words[i].slice(0, m.start));
/** Whether every rule's body spells its word. */
const consistent = (g: Grammar): boolean => g.rules.every((r) => !r.body || spell(g.rules, r.body) === r.word);

/** A word of L, S and R from a seed. */
function random(n: number, seed: number): string {
  let s = seed;
  let out = '';
  for (let i = 0; i < n; i++) { s = (Math.imul(s, 1103515245) + 12345) >>> 0; out += 'LSR'[Math.floor((s / 4294967296) * 3)]; }
  return out;
}

describe('drawings', () => {
  it('draws by two bits', () => {
    expect(draw('LSR', 0)).toBe('LSR');
    expect(draw('LLS', 1)).toBe('SLL');
    expect(draw('LLS', 2)).toBe(mirrored('LLS'));
    expect(draw('LLS', 3)).toBe(backwards('LLS'));
  });
});

describe('each circuit cut alone', () => {
  it('has the layers of the Repeats page', () => {
    for (const n of [57, 447]) {
      const w = words.get(n)!;
      const g = cutApart([w]);
      const mine = layersOf(g, unroll(g), 'depth')[0].map((row) => row.map((x) => `${x.start}+${x.length}`));
      const theirs = analyse(w).layers.map((l) => l.pieces.map((p) => `${p.start}+${p.length}`));
      expect(mine).toEqual(theirs);
    }
  });
  it('writes the 447 and the 3090 as five pieces, the second and fourth copies', () => {
    const g = cutApart([words.get(447)!, words.get(3090)!]);
    const row = (m: number) => g.rules[g.mains[m].body[0].rule].body!.map((it) => g.rules[it.rule].word.length);
    // either way round, as the circuit was walked
    const either = (r: number[]) => (r[0] > r[4] ? r : [...r].reverse());
    expect(either(row(0))).toEqual([64, 26, 31, 26, 2]);
    expect(either(row(1))).toEqual([564, 204, 43, 204, 15]);
  });
});

describe('every method', () => {
  it('spells the words it was given', () => {
    const sets = [[words.get(57)!], [words.get(57)!, words.get(447)!], [random(40, 1), random(55, 2)], ['LSLSLSLS'], ['LLLLLL', 'SSS']];
    for (const set of sets) {
      for (const m of METHODS) {
        for (const together of [true, false]) {
          const g = grammarOf(set, m.id, together);
          expect(expands(g), `${m.id} ${together} ${set.map((w) => w.length)}`).toBe(true);
          expect(consistent(g)).toBe(true);
          const trees = unroll(g);
          layersOf(g, trees, 'rank').forEach((rows, i) => { for (const row of rows) expect(row.reduce((n, x) => n + x.length, 0)).toBe(set[i].length); });
        }
      }
    }
  });
  it('inlines a rule written once', () => {
    const g = cutApart([random(60, 3) + random(60, 3)]);
    const flat = inlineOnce(g);
    expect(expands(flat)).toBe(true);
  });
  it('gathers grammars into one', () => {
    const g = gather([cutApart([words.get(57)!]), cutApart([words.get(447)!])]);
    expect(expands(g)).toBe(true);
    expect(consistent(g)).toBe(true);
  });
});

describe('cut together', () => {
  it('winds a ring down to the word it repeats', () => {
    expect(wound(words.get(57)!).length).toBe(19);
    expect(wound('LSRLS')).toBe('LSRLS');
  });
  it('makes a stretch two circuits share a piece in both', () => {
    const g = cutTogether([words.get(57)!, words.get(447)!, words.get(3090)!]);
    expect(expands(g)).toBe(true);
    const trees = unroll(g);
    const held = trees.map((t) => new Set([...nodesOf(t)].map((x) => x.rule)));
    // the third of the 57 is a piece of both the others, and the 447 and the 3090 share a longer one
    const third = (m: number) => g.mains[m].body[0].rule;
    expect(g.rules[third(1)].word.length).toBe(149);
    expect(Math.max(...[...held[1]].filter((r) => held[2].has(r)).map((r) => g.rules[r].word.length))).toBeGreaterThan(100);
    expect(g.rules[third(0)].word.length).toBe(19);
    expect(held[1].has(third(0))).toBe(true);
    expect(held[2].has(third(0))).toBe(true);
  });
  it('cuts a word that holds another whole at it', () => {
    const a = random(30, 7);
    const g = cutTogether([a + 'LLSRR', `SS${a}RLRLS${random(20, 9)}`]);
    expect(expands(g)).toBe(true);
    const trees = unroll(g);
    const shared = [...nodesOf(trees[0])].filter((x) => x.length >= 30 && [...nodesOf(trees[1])].some((y) => y.rule === x.rule));
    expect(shared.length).toBeGreaterThan(0);
  });
});

describe('commonest pair first', () => {
  it('counts a pair and its backwards copy as one', () => {
    // LS backwards is SR
    const g = rePair(['LSSRLSSR'], true);
    expect(expands(g)).toBe(true);
    expect(total(g).symbols).toBeLessThan(8);
  });
  it('writes the three circuits together in fewer symbols than apart', () => {
    const set = [words.get(57)!, words.get(447)!, words.get(3090)!];
    expect(total(rePair(set, true)).symbols).toBeLessThan(total(rePair(set, false)).symbols);
  });
});

describe('arrangement', () => {
  it('matches sentences of one shape and stops where they differ', () => {
    const g = cutApart([words.get(447)!, words.get(3090)!]);
    const trees = unroll(g);
    place(g, trees);
    const a = agreement(trees[1]);
    expect(a.whole).toBe(2);
    expect(a.layers[1].lengths.map((x) => `${x[0]}>${x[1]}`).sort()).toEqual(['26>204', '2>15', '31>43', '64>564']);
    // corresponding pieces share a place, and copies in one sentence too
    const second = trees.map((t) => t.row[0].kids!);
    const longest = (row: typeof second[0]) => row.reduce((a, b) => (b.length > a.length ? b : a));
    expect(longest(second[0]).place).toBe(longest(second[1]).place);
    expect(second[0].map((x) => x.place).sort()).toEqual(second[1].map((x) => x.place).sort());
    expect(second[0][1].place).toBe(second[0][3].place);
    expect(new Set(second[0].map((x) => x.place)).size).toBe(4);
  });
  it('does not match sentences of different lengths', () => {
    const g = cutApart([words.get(57)!, words.get(447)!]);
    const trees = unroll(g);
    place(g, trees);
    expect(agreement(trees[1]).whole).toBe(1);
  });
  it('gives the page a key per place and per repeated word', () => {
    const { views } = viewsOf(cutApart([words.get(447)!, words.get(3090)!]));
    expect([...views.place.rows[0][1].key].sort()).toEqual([...views.place.rows[1][1].key].sort());
    expect(views.place.keys[0].length).toEqual([149, 1030]);
    expect(views.piece.rows[0].length).toBe(views.piece.rows[1].length);
  });
});

describe('least cost', () => {
  /** The fewest symbols for a line with the pieces as words, by trying every way. */
  const brute = (text: string, pieces: readonly string[]): number => {
    const memo = new Map<number, number>();
    const forms = pieces.filter((p) => p.length < text.length || true).flatMap((p) => [0, 1, 2, 3].map((d) => draw(p, d)));
    const from = (i: number): number => {
      if (i === text.length) return 0;
      const hit = memo.get(i);
      if (hit !== undefined) return hit;
      let best = 1 + from(i + 1);
      for (const f of [text[i], ...forms]) {
        if (f.length >= text.length && f.length > 1) continue;
        let k = 0;
        while (text.startsWith(f, i + k * f.length)) {
          k++;
          best = Math.min(best, (k >= 3 ? 2 : k) + from(i + k * f.length));
        }
      }
      memo.set(i, best);
      return best;
    };
    return from(0);
  };
  it('cuts against a fixed dictionary as cheaply as trying every way', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const half = random(5 + (seed % 4), seed);
      const w = half + random(2, seed + 50) + half + 'SSSS' + draw(half, 3);
      const cands = maximalRepeats([w]).filter((c) => c.length < w.length / 2).slice(-3);
      const piecesText = cands.map((c) => (w + w).slice(c.copies[0].start, c.copies[0].start + c.length));
      // every start of the ring, the pieces written in the shorter ones
      let want = Infinity;
      for (let s = 0; s < w.length; s++) want = Math.min(want, brute(w.slice(s) + w.slice(0, s), piecesText));
      for (const p of piecesText) want += brute(p, piecesText.filter((q) => q.length < p.length));
      expect(cheapest([w], cands), `seed ${seed}`).toBe(want);
    }
  });
  it('is never worse than letters and spells the words', () => {
    for (const set of [[random(50, 4)], [words.get(57)!], [words.get(57)!, words.get(447)!]]) {
      const o = optimal(set);
      expect(expands(o.grammar)).toBe(true);
      expect(o.bits).toBeLessThanOrEqual(bitsOf(set.reduce((s, w) => s + w.length, 0), 0) + 1e-9);
      // the page's count of the grammar is the cost the method reached, less what writing equal slices as a count saves
      expect(total(o.grammar).symbols).toBeLessThanOrEqual(o.symbols);
    }
  });
  it('reaches the exhaustive minimum on the 57', () => {
    const w = words.get(57)!;
    const e = exhaustive([w], 400000);
    expect(e.complete).toBe(true);
    expect(e.bits).toBeLessThanOrEqual(optimal([w]).bits + 1e-9);
    expect(expands(e.grammar)).toBe(true);
  }, 120000);
});

describe('sizes', () => {
  it('charges a later circuit only for what it adds', () => {
    const g = cutTogether([words.get(57)!, words.get(447)!, words.get(3090)!]);
    const s = sizes(g);
    expect(s[0].added).toBe(s[0].symbols);
    expect(s.reduce((x, y) => x + y.added, 0)).toBe(total(g).symbols);
    expect(s[2].added).toBeLessThan(s[2].symbols);
  });
});

describe('the hexturtle program', () => {
  const file = join(homedir(), 'projects/hexturtle/hexturtle.js');
  it.skipIf(!existsSync(file))('draws every circuit, alone and all from one dictionary', () => {
    const turtle = createRequire(import.meta.url)(file) as { parse(t: string): unknown; expand(p: unknown): { turns: number[] }; wordOf(t: number[]): string };
    const set = [words.get(57)!, words.get(447)!];
    for (const m of METHODS) {
      const g = grammarOf(set, m.id, true);
      set.forEach((w, i) => {
        const drawn = turtle.wordOf(turtle.expand(turtle.parse(write(g, [i]).text)).turns);
        expect(drawn, m.id).toBe(w.slice(g.mains[i].start) + w.slice(0, g.mains[i].start));
      });
      const all = turtle.wordOf(turtle.expand(turtle.parse(write(g, [0, 1], undefined, ['c57', 'c447'], [9]).text)).turns);
      expect(all.length).toBe(57 + 9 + 447);
      expect(all.slice(57, 66)).toBe('SSSSSSSSS');
    }
  });
});

describe('the hexmachine program', () => {
  it('draws every circuit, alone and all from one dictionary', () => {
    const set = [words.get(57)!, words.get(447)!];
    for (const m of METHODS) {
      const g = grammarOf(set, m.id, true);
      set.forEach((w, i) => {
        const r = runMachine(machineOf(write(g, [i]).text));
        expect(r.end, m.id).toBe('halt');
        expect(r.word, m.id).toBe(w.slice(g.mains[i].start) + w.slice(0, g.mains[i].start));
      });
      const all = runMachine(machineOf(write(g, [0, 1], undefined, ['c57', 'c447'], [9]).text));
      expect(all.end).toBe('halt');
      expect(all.word.length).toBe(57 + 9 + 447);
      expect(all.word.slice(57, 66)).toBe('SSSSSSSSS');
    }
  });

  it('draws circuits cut together from one table of rows, a tape each', () => {
    const set = [words.get(57)!, words.get(447)!, words.get(3090)!], labels = ['c57', 'c447', 'c3090'];
    const table = (program: string): string[] => program.split('\n').slice(1);
    for (const m of METHODS.filter((x) => x.id !== 'cost')) {
      const g = grammarOf(set, m.id, true);
      const { programs, counts } = machinesOf(write(g, [0, 1, 2], undefined, labels, [9, 9]).text, labels);
      programs.forEach((p, i) => {
        const r = runMachine(p);
        expect(r, m.id).toMatchObject({ end: 'halt', word: set[i].slice(g.mains[i].start) + set[i].slice(0, g.mains[i].start), left: [] });
        expect(table(p)).toEqual(table(programs[0]));
      });
      programs.forEach((p, i) => expect(p.split('\n')[0]).toMatch(new RegExp(`^tape (${i + 1} )*\\[${i + 1}\\]$`)));
      // each row is new to one circuit
      expect(counts[0].before).toBe(0);
      expect(counts.reduce((n, c) => n + c.rows - c.before, 0)).toBe(table(programs[0]).filter((l) => l.includes('->')).length);
      for (const c of counts) expect(c.own).toBeLessThanOrEqual(c.rows - c.before);
    }
  });

  it('counts the rows two circuits share', () => {
    const { programs, counts } = machinesOf("A = LS\nB = RS\nx = A B\ny = A ~B A'\nmain = x y", ['x', 'y']);
    expect(programs[0].split('\n').filter((l) => l.includes('->'))).toHaveLength(2 + 2 + 2 + 3 + 2 + 2 + 2 + 2);
    // x: its start, the two rows every circuit uses, x, A and B; y shares A and those two with it
    expect(counts).toEqual([{ rows: 3 + 2 + 2 + 2, before: 0, own: 1 + 2 + 2 }, { rows: 3 + 3 + 2 + 2 + 2, before: 2 + 2, own: 1 + 3 + 2 + 2 }]);
  });
});

describe('a circuit the Harmonics engine names', () => {
  it('is followed tile by tile from its first tile', () => {
    const r = new HarmonicsEngine({ family: 'hex', subset: RULE, combo: '140000001', level: 6 }).result();
    const c = r.circuits.find((x) => x.length === 447)!;
    const hit = circuitThrough(RULE, '140000001', c.type as HexType, c.level, c.first.path.map((p) => p[1]).join('.'), c.length)!;
    const w = circuitAt(RULE, '140000001', hit).word;
    expect((w + w).includes(words.get(447)!) || (w + w).includes(backwards(words.get(447)!))).toBe(true);
    expect(circuitThrough(RULE, '140000001', c.type as HexType, c.level, c.first.path.map((p) => p[1]).join('.'), 446)).toBeNull();
  });
});
