import { describe, expect, it } from 'vitest';
import { grammarOf, METHODS } from '../../pieces/piecesJob';
import { spell } from '../../pieces/grammar';
import { analyse, cut, type Analysis } from '../repeats';
import { longRuns, oddOf, runsOf, slackOf, slicesOf, standsFor, unitOf, type Run } from '../structure';
import { backwards, canonical, mirrored, reversed } from '../word';

/** A word of L, S and R from a seed. */
function random(n: number, seed: number, letters = 'LSR'): string {
  let s = seed;
  let out = '';
  for (let i = 0; i < n; i++) { s = (Math.imul(s, 1103515245) + 12345) >>> 0; out += letters[Math.floor((s / 4294967296) * letters.length)]; }
  return out;
}
const turned = (w: string, by: number): string => w.slice(by) + w.slice(0, by);
const SWAP: Record<string, string> = { L: 'R', R: 'L', S: 'S' };

/** The runs of a line by trying every period at every letter. */
function slowRuns(w: string): Run[] {
  const n = w.length, out = new Map<string, Run>();
  for (const mirror of [false, true]) {
    const same = (i: number, p: number): boolean => w[i + p] === (mirror ? SWAP[w[i]] : w[i]);
    for (let p = 1; p <= n / 2; p++) {
      for (let s = 0; s + p < n; ) {
        if (!same(s, p)) { s++; continue; }
        let e = s;
        while (e + p < n && same(e, p)) e++;
        const run: Run = { start: s, length: e + p - s, period: p, mirrored: mirror };
        const key = `${s} ${run.length}`, was = out.get(key);
        if (run.length >= 2 * p && (!was || (mirror ? 2 * p <= was.period : p < was.period))) out.set(key, run);
        s = e + 1;
      }
    }
  }
  return [...out.values()].sort((a, b) => a.start - b.start || b.length - a.length);
}

describe('runs', () => {
  it('finds a zigzag as a mirrored run of period 1', () => {
    expect(runsOf('SSLRLRLRLRSS', false)).toContainEqual({ start: 2, length: 8, period: 1, mirrored: true });
    expect(longRuns('SSLRLRLRLRSS', false).map((r) => [r.start, r.length, unitOf(r)])).toEqual([[2, 8, 2]]);
  });
  it('finds a plain run with what is left of a period at its end', () => {
    expect(runsOf('RLSSLSSLSSLSR', false)).toContainEqual({ start: 1, length: 11, period: 3, mirrored: false });
  });
  it('agrees with trying every period on a line', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const w = random(40, seed, seed % 2 ? 'LR' : 'LSR');
      expect(runsOf(w, false), w).toEqual(slowRuns(w));
    }
  });
  it('follows a run past the end of a ring, and leaves out a period of the whole ring', () => {
    const ring = 'RLRLSSLSLLRLRL';
    expect(runsOf(ring, true)).toContainEqual({ start: 9, length: 9, period: 1, mirrored: true });
    expect(runsOf('LSRLSRLSR', true).filter((r) => r.period === 3)).toEqual([]);
  });
});

describe('slices', () => {
  const unit = 'LSRLLSLRRLSLLSRSLL';
  it('cuts a ring that is one word three times into three, from one start however it is spelt', () => {
    const ring = unit.repeat(3), n = ring.length;
    const s = slicesOf(ring)!;
    expect(s).toMatchObject({ count: 3, length: unit.length, odd: null, differs: 0 });
    for (const by of [1, 5, 17, 30]) expect((slicesOf(turned(ring, by))!.start + by) % unit.length).toBe(s.start % unit.length);
    // read from the far end, a cut after letter i is a cut before letter n - i
    expect((n - slicesOf(reversed(ring))!.start) % unit.length).toBe(s.start % unit.length);
    expect(slicesOf(mirrored(ring))!.start % unit.length).toBe(s.start % unit.length);
  });
  it('cuts a triangle at its corners', () => {
    // four tiles straight on, then a third of a turn
    const s = slicesOf('SSLSSSSLSSSSLSS')!;
    expect(s.count).toBe(3);
    expect(['SSSSL', 'LSSSS']).toContain('SSLSSSSLSSSSLSSSSLSS'.slice(s.start, s.start + 5));
  });
  it('cuts a ring with one slice that differs a little into three, the odd one last', () => {
    const a = random(60, 3), odd = a.slice(0, 20) + (a[20] === 'L' ? 'S' : 'L') + a.slice(21, 40) + (a[40] === 'R' ? 'S' : 'R') + a.slice(41);
    const ring = turned(a + a + odd, 37);
    const s = slicesOf(ring)!;
    expect(s).toMatchObject({ count: 3, length: 60, odd: 2, differs: 2 });
    const part = (j: number): string => (ring + ring).slice(s.start + 60 * j, s.start + 60 * (j + 1));
    expect(part(0)).toBe(part(1));
    expect(part(2)).not.toBe(part(0));
    // each cut in the 20 letters between the two letters that differ
    expect([...part(2)].filter((c, i) => c !== part(0)[i])).toHaveLength(2);
  });
  it('names the letters of the odd slice that differ, and the pieces that stand where pieces of the first slice do', () => {
    const a = random(60, 3), odd = a.slice(0, 20) + (a[20] === 'L' ? 'S' : 'L') + a.slice(21, 40) + (a[40] === 'R' ? 'S' : 'R') + a.slice(41);
    const ring = turned(a + a + odd, 37), n = ring.length;
    const s = slicesOf(ring)!, o = oddOf(ring, s)!;
    expect(o).toMatchObject({ start: (s.start + 120) % n, length: 60, back: 120 });
    expect(o.off).toHaveLength(2);
    for (const t of o.off) expect(ring[t]).not.toBe(ring[(t - 120 + n) % n]);
    expect((o.off[1] - o.off[0] + n) % n).toBe(20);
    expect(oddOf(a.repeat(3), slicesOf(a.repeat(3)))).toBeNull();
    // each slice in pieces of 30, and the odd one's second half in two
    const at = (j: number, from: number, length: number): { start: number; length: number } => ({ start: (s.start + 60 * j + from) % n, length });
    const pieces = [at(0, 0, 30), at(0, 30, 30), at(1, 0, 30), at(1, 30, 30), at(2, 0, 30), at(2, 30, 15), at(2, 45, 15)];
    // the first half holds a letter that differs when the cut leaves one there
    const first = o.off.some((t) => (t - o.start + n) % n < 30);
    expect([...standsFor(pieces, o, n)]).toEqual([-1, -1, -1, -1, first ? 0 : -1, -1, -1]);
    expect([...standsFor(pieces, null, n)]).toEqual([-1, -1, -1, -1, -1, -1, -1]);
  });
  it('finds none in a ring whose slices differ a lot, or that has no such length', () => {
    expect(slicesOf(random(60, 3) + random(60, 4) + random(60, 5))).toBeNull();
    expect(slicesOf(random(61, 3))).toBeNull();
  });
});

describe('cutting by structure', () => {
  const signature = (a: Analysis): string[] => a.layers.map((l) => l.pieces.map((p) => canonical((a.word + a.word).slice(p.start, p.start + p.length))).sort().join(' '));
  it('cuts a ring that is a word three times into the three first, though its halves are copies too', () => {
    // each slice reads the same reversed, so half the ring is the other half read backwards
    const half = 'LSRLLSR', ring = (half + 'S' + reversed(half)).repeat(3);
    expect(analyse(ring).layers[0].pieces.map((p) => p.length)).toEqual([15, 15, 15]);
  });
  it('cuts a run into its periods in one layer', () => {
    expect(cut('SlLRLRLRLRLRLRLRLRlS', false)!.map((s) => s.length)).toEqual([2, 4, 4, 4, 4, 2]);
    expect(cut('RLSSLSSLSSLSSLSSLSR', false)!.filter((s) => s.length === 3).length).toBeGreaterThanOrEqual(5);
  });
  it('cuts a word the same however it is spelt', () => {
    const x = random(14, 8), y = random(9, 2);
    const ring = x + 'SS' + y + backwards(x) + 'LSL' + mirrored(y) + x + 'R' + y;
    const want = signature(analyse(ring));
    expect(want.length).toBeGreaterThan(1);
    for (const w of [turned(ring, 7), turned(ring, 31), backwards(ring), mirrored(turned(ring, 3)), reversed(turned(ring, 19))]) expect(signature(analyse(w))).toEqual(want);
  });
  it('cuts the slice that differs where the others are cut', () => {
    const b = random(12, 5), a = `${b}LSLLS${b}RSRRS${random(11, 6)}`;
    const odd = a.slice(0, 20) + (a[20] === 'L' ? 'S' : 'L') + a.slice(21);
    const an = analyse(a + a + odd);
    expect(an.layers[0].pieces.map((p) => p.cls)).toEqual([0, 0, null]);
    const starts = an.layers[1].pieces.map((p) => p.start % a.length);
    expect(starts.slice(0, starts.length / 3)).toEqual(starts.slice((2 * starts.length) / 3));
  });
  it('gives the slices first by every method of the Pieces page', () => {
    const a = random(40, 11), odd = a.slice(0, 9) + (a[9] === 'L' ? 'S' : 'L') + a.slice(10);
    for (const ring of [turned(a.repeat(3), 13), turned(a + a + odd, 13)]) {
      const s = slicesOf(ring)!;
      for (const m of METHODS) for (const together of [true, false]) {
        const g = grammarOf([ring], m.id, together), main = g.mains[0];
        expect(main.start, m.id).toBe(s.start);
        expect(main.body.map((it) => g.rules[it.rule].word.length), m.id).toEqual([40, 40, 40]);
        expect(spell(g.rules, main.body)).toBe(turned(ring, s.start));
      }
    }
  });
});

describe('slack', () => {
  const layersOf = (a: Analysis) => a.layers.map((l) => l.pieces);
  it('lets the cuts of a ring of equal slices slide all the way round', () => {
    const ring = random(20, 9).repeat(3);
    const cuts = slackOf(ring, layersOf(analyse(ring)))[0];
    expect(cuts.map((c) => c.kind)).toEqual(['slides', 'slides', 'slides']);
  });
  it('lets the cuts round an odd slice slide as far as the slices stay copies', () => {
    const a = random(60, 3), odd = a.slice(0, 20) + (a[20] === 'L' ? 'S' : 'L') + a.slice(21, 40) + (a[40] === 'R' ? 'S' : 'R') + a.slice(41);
    const ring = a + a + odd;
    const cuts = slackOf(ring, layersOf(analyse(ring)))[0];
    // no cut may pass a letter that differs: they are 20 apart, in slices of 60
    for (const c of cuts) expect([c.kind, c.left + c.right]).toEqual(['slides', 39]);
  });
  it('holds a cut where a repeat ends, between a piece and its backwards copy, and under a cut of the layer above', () => {
    const x = 'LLSRSLSRRSLL';
    const pieces = (w: string, parts: [string, number | null, 'forwards' | 'backwards' | null][]) => { let at = 0; return parts.map(([t, cls, drawing]) => { const p = { start: at, length: t.length, cls, drawing }; at += t.length; expect(w.slice(p.start, at)).toBe(t); return p; }); };
    const apart = `${x}SRS${x}RSL`;
    expect(slackOf(apart, [pieces(apart, [[x, 0, 'forwards'], ['SRS', null, null], [x, 0, 'forwards'], ['RSL', null, null]])])[0].map((c) => c.kind)).toEqual(['end', 'end', 'end', 'end']);
    const met = `${x}${backwards(x)}SRSRL`;
    expect(slackOf(met, [pieces(met, [[x, 0, 'forwards'], [backwards(x), 0, 'backwards'], ['SRSRL', null, null]])])[0][1].kind).toBe('axis');
    // LRLR four times fills its piece: the cuts between are in a row, and held by the cuts of the layer above
    const row = `SRS${'LRLR'.repeat(4)}SSL`;
    const top = pieces(row, [['SRS', null, null], ['LRLR'.repeat(4), null, null], ['SSL', null, null]]);
    const below = pieces(row, [['SRS', null, null], ['LRLR', 0, 'forwards'], ['LRLR', 0, 'forwards'], ['LRLR', 0, 'forwards'], ['LRLR', 0, 'forwards'], ['SSL', null, null]]);
    expect(slackOf(row, [top, below])[1].map((c) => c.kind)).toEqual(['end', 'end', 'row', 'row', 'row', 'end']);
    // made in one layer with two letters of the run to spare before the row, they slide by them
    const spare = `SR${'LRLR'.repeat(4)}LS`;
    const cuts = slackOf(spare, [pieces(spare, [['SRL', null, null], ['RLRL', 0, 'forwards'], ['RLRL', 0, 'forwards'], ['RLRL', 0, 'forwards'], ['RLRL', 0, 'forwards'], ['S', null, null]])])[0];
    expect(cuts.slice(1).map((c) => [c.kind, c.left, c.right])).toEqual(Array.from({ length: 5 }, () => ['slides', 2, 0]));
  });
});
