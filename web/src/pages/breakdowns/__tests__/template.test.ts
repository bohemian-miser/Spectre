import { describe, expect, it } from 'vitest';
import { circuitAt, findCircuits } from '../../repeats/circuit';
import { backwards, drawings, mirrored } from '../../repeats/repeats';
import { chainLinks, circuitsOf, familiesOf, packWord, pathOf, unpackWord, type BreakdownData } from '../data';
import { leastRotation, repeatOf, ringForm, symmetryLabel, symmetryOf, templateOfProgram, templatesOf, type Cutter } from '../template';

const RULE = [0, 2, 3, 4, 6, 8];
const turned = (w: string, by: number): string => w.slice(by) + w.slice(0, by);
const reversed = (w: string): string => [...w].reverse().join('');

function wordOf(combo: string, level: number, length: number): string {
  const [hit] = findCircuits({ subset: RULE, combo, level, length });
  return circuitAt(RULE, combo, hit).word;
}

/** Every spelling of a ring tried here: each drawing, started at several letters. */
function spellings(word: string): string[] {
  const starts = [0, 1, 2, 7, Math.floor(word.length / 3), Math.floor(word.length / 2), word.length - 1];
  return drawings(word).flatMap((w) => starts.map((s) => turned(w, s % word.length)));
}

describe('leastRotation', () => {
  it('agrees with trying every rotation', () => {
    let seed = 7;
    const rand = (n: number): number => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed % n; };
    for (let trial = 0; trial < 300; trial++) {
      const w = Array.from({ length: 1 + rand(14) }, () => 'LSR'[rand(3)]).join('');
      const all = Array.from(w, (_, i) => turned(w, i)).sort();
      expect(turned(w, leastRotation(w))).toBe(all[0]);
    }
  });
});

describe('ringForm', () => {
  it('is one spelling for every start, direction and mirror image', () => {
    const w = 'LLSRLSSLRLLS';
    for (const s of spellings(w)) expect(ringForm(s)).toBe(ringForm(w));
    expect(ringForm('LLSRLSSLRLLR')).not.toBe(ringForm(w));
  });
});

describe('symmetry', () => {
  it('counts the repeats of the unit', () => {
    expect(repeatOf('LLL')).toBe(3);
    expect(repeatOf('LSLSLS')).toBe(3);
    expect(repeatOf('LSLSL')).toBe(1);
    expect(repeatOf('LSRLSR')).toBe(2);
    expect(repeatOf(turned('LLSRLLSRLLSR', 5))).toBe(3);
  });

  it('finds the drawings that give the same ring', () => {
    // a mirror axis: the letters read the same in reverse
    expect(symmetryOf('LSLLSL')).toEqual({ repeat: 2, same: ['backwards and mirrored'] });
    expect(symmetryOf('LLSRLLSRLLSR')).toEqual({ repeat: 3, same: [] });
    // not a closed path: left and right in equal measure
    expect(symmetryOf('LR').same).toEqual(['backwards', 'mirrored', 'backwards and mirrored']);
    expect(symmetryOf('LLSLRRSR').same).toEqual(['mirrored']);
    expect(symmetryOf('LLSSRR').same).toEqual(['backwards']);
  });

  it('is the same for every spelling of the ring', () => {
    for (const w of ['LLSRLLSRLLSR', 'LSLLSL', 'LLSLRLLSS']) {
      for (const s of spellings(w)) expect(symmetryOf(s)).toEqual(symmetryOf(w));
    }
  });

  it('is labelled by its repeat and drawings', () => {
    expect(symmetryLabel({ repeat: 3, same: [] })).toBe('A*3');
    expect(symmetryLabel({ repeat: 1, same: [] })).toBe('no repeat');
    expect(symmetryLabel({ repeat: 2, same: ['backwards and mirrored'] })).toBe('A*2, same backwards and mirrored');
    expect(symmetryLabel({ repeat: 1, same: [], near: { slices: 3, differs: 12 } })).toBe('A*3 but for one slice');
  });

  it('finds a ring of slices all alike but one, however it is spelt', () => {
    const a = 'LSRLLSLRRLSLLSRSLLRSLSRRLSLSSRLLSRSRLSLR', odd = `${a.slice(0, 9)}${a[9] === 'L' ? 'S' : 'L'}${a.slice(10)}`;
    const w = a + a + odd;
    expect(symmetryOf(a.repeat(3))).toEqual({ repeat: 3, same: [] });
    for (const s of spellings(w)) expect(symmetryOf(s)).toEqual({ repeat: 1, same: [], near: { slices: 3, differs: 1 } });
  });
});

describe('templateOfProgram', () => {
  it('renames in order of first appearance and writes letters as one mark', () => {
    const program = ['B = LSRL', 'D = B SSL LL ~F\' T*2', 'F = LRRS', 'T = LLS', 'main = D*3 S D\' LRL*2 SS'].join('\n');
    expect(templateOfProgram(program)).toBe(['main = A*3 · A\' ·', 'A = B · C D*2'].join('\n'));
  });

  it('is a single mark for a word with no pieces', () => {
    expect(templateOfProgram('main = LLL\n')).toBe('main = ·');
    expect(templateOfProgram('main = LLS SRL\n')).toBe('main = ·');
  });

  it('gives two programs that differ only in letters and names one template', () => {
    const a = 'A = B C L C\' D\nB = LSL\nC = RRS\nD = SSS\nmain = A*3\n';
    const b = 'M = P Q SSR Q\' X\nP = RRL\nQ = LSS\nX = LLL\nmain = M*3\n';
    expect(templateOfProgram(a)).toBe(templateOfProgram(b));
    expect(templateOfProgram(a)).toBe('main = A*3\nA = B C · C\' D');
  });

  it('does not depend on where main starts or which way it reads', () => {
    const pieces = 'A = LLSR\nB = SSRL\n';
    const want = templateOfProgram(`${pieces}main = A LS B A' RR\n`);
    expect(want).toBe("main = A B · A' ·");
    for (const main of ["LS B A' RR A", "B A' RR A LS", "S B A' RR A L", "A' RR A LS B"]) expect(templateOfProgram(`${pieces}main = ${main}\n`)).toBe(want);
    // the ring read backwards
    expect(templateOfProgram(`${pieces}main = RL A' B' LL A\n`)).toBe(want);
  });

  it('does not depend on which copy of a piece is the unmarked one', () => {
    // one ring read from each of its two copies
    expect(templateOfProgram("A = LLSR\nmain = A ~A' S\n")).toBe(templateOfProgram("A = LLSR\nmain = A S ~A'\n"));
    // B written from its backwards copy: its sentence reads from the far end
    const a = "A = LLSR\nB = A SS A' L\nmain = B R B' S\n";
    const b = "A = LLSR\nB = R A LL A'\nmain = B' R B S\n";
    expect(templateOfProgram(a)).toBe("main = A · A' ·\nA = B · B' ·");
    expect(templateOfProgram(b)).toBe(templateOfProgram(a));
  });

  it('writes the least of the marks that draw a piece the same', () => {
    // LRL reads the same in reverse, so backwards and mirrored are one drawing of it
    expect(templateOfProgram("A = LRL\nB = SSRL\nmain = A B ~A B\n")).toBe("main = A B A B'");
    expect(templateOfProgram("A = LRL\nB = SSRL\nmain = A B ~A' B\n")).toBe('main = A B A B');
  });
});

describe('templatesOf', () => {
  it('reads the breakdown from the cutter it is given, at the ring form', () => {
    const seen: string[] = [];
    const cutter: Cutter = (word) => { seen.push(word); return (depth) => (depth ? 'A = LS\nmain = A*2 L\n' : 'main = LSLSL\n'); };
    expect(templatesOf('SLLSL', 1, cutter)).toEqual(['main = ·', 'main = A*2 ·']);
    expect(seen).toEqual([ringForm('LSLSL')]);
  });

  it('sorts the circuits of 140000001: thirds for the 57, one stretch twice for the 60 and the 303', () => {
    const w57 = wordOf('140000001', 5, 57);
    expect(symmetryOf(w57)).toEqual({ repeat: 3, same: [] });
    const t57 = templatesOf(w57, 2);
    expect(t57[0]).toBe('main = A*3');
    expect(t57[1].split('\n')).toHaveLength(2);

    const w60 = wordOf('140000001', 3, 60), w303 = wordOf('140000001', 4, 303);
    for (const w of [w60, w303]) {
      expect(symmetryOf(w).repeat).toBe(1);
      expect(templatesOf(w, 0)[0]).toBe('main = A · A ·');
    }
  });

  it('does not depend on where the walk started, which way it went, or its mirror image', () => {
    for (const [level, tiles] of [[5, 57], [3, 60], [4, 303]] as const) {
      const w = wordOf('140000001', level, tiles);
      const want = templatesOf(w, 2);
      for (const s of spellings(w)) expect(templatesOf(s, 2)).toEqual(want);
      expect(templatesOf(backwards(turned(mirrored(w), 11)), 2)).toEqual(want);
      expect(templatesOf(reversed(w), 2)).toEqual(want);
    }
  });
});

describe('data', () => {
  it('packs and unpacks words', () => {
    for (const w of ['L', 'LSR', 'LSRL', 'RRLSLLSRS', 'LlSrR']) expect(unpackWord(packWord(w), w.length)).toBe(w);
    expect(packWord('LSRLLSRL').length).toBeLessThan(8);
  });

  const data: BreakdownData = {
    rule: '023468', levels: [3, 4], deepLevel: null, deep: [], cap: 100, combinations: 2, swept: 2,
    templates: ['main = A*3', 'main = A*3\nA = B · B', 'main = A*3\nA = B · ~B', 'main = ·'],
    circuits: [
      { c: '000000000', l: 3, n: 3, k: 3, s: 8, t: [3, 3, 3], w: packWord('L') },
      { c: '000000000', l: 3, n: 12, k: 3, s: 0, t: [0, 1, 1], w: packWord('LLSR') },
      { c: '100000000', l: 3, n: 12, k: 3, s: 0, t: [0, 1, 1], w: packWord('LLSR') },
      { c: '100000000', l: 4, n: 84, k: 3, s: 0, t: [0, 2, 2] },
    ],
  };

  it('sorts circuits into symmetries and templates, the largest first', () => {
    const top = familiesOf(circuitsOf(data));
    expect(top.map((f) => [f.text, f.circuits.length, f.combinations])).toEqual([['A*3', 3, 2], ['A*3, same backwards and mirrored', 1, 1]]);
    expect(top[0].families.map((f) => [f.text, f.circuits.length])).toEqual([['main = A*3\nA = B · B', 2], ['main = A*3\nA = B · ~B', 1]]);
    expect(top[0].example?.tiles).toBe(12);
    // no word, so no picture
    expect(top[0].families[1].example).toBeNull();
    expect(top[0].families[0].families[0].depth).toBe(2);
  });

  it('puts the circuits with one slice that differs after those with every slice alike', () => {
    const near = (c: string, n: number, differs: number) => ({ c, l: 4, n, k: 1, s: 0, d: [3, differs] as const, t: [3, 3, 3] });
    const none = (c: string, n: number) => ({ c, l: 4, n, k: 1, s: 0, t: [3, 3, 3] });
    const more: BreakdownData = { ...data, circuits: [...data.circuits.slice(0, 2), near('000000000', 240, 2), near('000000000', 243, 5), near('100000000', 246, 7), none('000000000', 50), none('000000000', 51), none('100000000', 52), none('100000000', 53), none('100000000', 54)] };
    const top = familiesOf(circuitsOf(more));
    expect(top.map((f) => [f.text, f.circuits.length])).toEqual([['no repeat', 5], ['A*3', 1], ['A*3 but for one slice', 3], ['A*3, same backwards and mirrored', 1]]);
    expect(top[2].circuits[0].symmetry.near).toEqual({ slices: 3, differs: 2 });
  });

  it('links circuits a level apart and about seven times the size', () => {
    const links = chainLinks(circuitsOf(data));
    expect(links.map(([a, b]) => [a.combo, a.tiles, b.tiles])).toEqual([['100000000', 12, 84]]);
  });

  it('draws a closed path through the middles of the edges', () => {
    // three hexagons round a corner: the strand is the small triangle round that corner
    const { d, box } = pathOf('L', 3);
    expect(d.endsWith('Z')).toBe(true);
    const pts = [...d.matchAll(/[ML](\S+) (\S+?)(?=[LZ])/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(pts).toHaveLength(3);
    for (let k = 0; k < 3; k++) {
      const [a, b] = [pts[k], pts[(k + 1) % 3]];
      expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeCloseTo(0.5, 2);
    }
    expect(box[2]).toBeCloseTo(0.5, 2);
  });
});
