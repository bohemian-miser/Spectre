import { describe, expect, it } from 'vitest';
import { firstContact, touchTimes, turning } from '../certificate';
import { hitsAmong, mixed } from '../crossings';

describe('whether moving lines ever touch', () => {
  it('a point crossing a still segment touches it once, at the time it is on it', () => {
    expect(touchTimes([0, 0, 0, 0], [2, 0, 2, 0], [1, -1, 1, 3])).toEqual([0.25]);
    expect(touchTimes([0, 0, 0, 0], [2, 0, 2, 0], [3, -1, 3, 3])).toEqual([]); // crosses the line beyond the segment
    expect(touchTimes([0, 0, 0, 0], [2, 0, 2, 0], [1, 1, 1, 3])).toEqual([]);
  });

  it('a point and a turning segment', () => {
    // the segment swings from the x axis to the y axis about the origin; the point sits at (1, 1)
    const ts = touchTimes([0, 0, 0, 0], [3, 0, 0, 3], [1, 1, 1, 1]);
    expect(ts.length).toBe(1);
    expect(ts[0]).toBeCloseTo(0.5, 12);
  });

  it('lines that slide side by side never touch; lines that swap places do', () => {
    const a = { from: [0, 0, 1, 0], to: [0, 1, 1, 1] }, b = { from: [0, 2, 1, 2], to: [0, 3, 1, 3] };
    expect(firstContact([a, b])).toBeNull();
    const c = { from: [0, 2, 1, 2], to: [0, -1, 1, -1] };
    expect(firstContact([a, c])!.t).toBeCloseTo(0.5, 12);
  });

  it('a line folding over itself touches itself', () => {
    // a hairpin's far leg is pulled back through the near one
    const hit = firstContact([{ from: [0, 0, 2, 0, 2, 1, 0, 1], to: [0, 0, 2, 0, 2, 1, 1, -1] }]);
    expect(hit).not.toBeNull();
    expect(hit!.line).toBe(hit!.onLine);
  });

  it('a point that is an end of the segment at both times is not a touch', () => {
    const outline = { from: [0, 0, 1, 0, 2, 0], to: [0, 0, 1, 0, 2, 0] };
    const strand = { from: [1, 0, 1, 1], to: [1, 0, 1.5, 1] };
    expect(firstContact([outline, strand])).toBeNull();
  });

  it('agrees with sampling: whenever sampled pictures show a crossing, a touch is found before it', () => {
    let seed = 11;
    const rnd = (): number => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    let crossed = 0, clear = 0;
    for (let trial = 0; trial < 300; trial++) {
      const lines = Array.from({ length: 3 }, (_, k) => {
        const from = Array.from({ length: 8 }, (_, i) => (i % 2 ? k + 0.6 * rnd() : (i / 2) + 0.3 * rnd()));
        return { from, to: from.map((x) => x + 1.6 * (rnd() - 0.5)) };
      });
      let firstSeen = -1;
      for (let s = 0; s <= 200 && firstSeen < 0; s++) {
        const now = lines.map((l, id) => ({ xy: mixed(l.from, l.to, s / 200), id }));
        if (hitsAmong(now).length + hitsAmong(now, true).length) firstSeen = s / 200;
      }
      const hit = firstContact(lines);
      if (firstSeen === 0) continue;
      if (firstSeen > 0) { crossed++; expect(hit).not.toBeNull(); expect(hit!.t).toBeLessThanOrEqual(firstSeen); } else if (!hit) clear++;
    }
    expect(crossed).toBeGreaterThan(20);
    expect(clear).toBeGreaterThan(20);
  }, 120000);

  it('turning: a straight line 0, a quarter circle a quarter turn, a spiral its number of turns', () => {
    expect(turning([0, 0, 1, 0, 2, 0, 5, 0])).toBe(0);
    const arc = (turns: number, n: number): number[] => Array.from({ length: n + 1 }, (_, i) => { const a = (2 * Math.PI * turns * i) / n, r = 1 + i / n; return [r * Math.cos(a), r * Math.sin(a)]; }).flat();
    const quarter = Array.from({ length: 91 }, (_, i) => [Math.cos((i * Math.PI) / 180), Math.sin((i * Math.PI) / 180)]).flat();
    expect(turning(quarter)).toBeCloseTo(0.25 - 1 / 360, 6);
    expect(turning(arc(2, 400))).toBeGreaterThan(1.95);
    expect(turning(arc(2, 400))).toBeLessThan(2.05);
    // an S turns a half turn one way and back: the most between two segments is the half turn
    const s = [...Array.from({ length: 181 }, (_, i) => [Math.cos((i * Math.PI) / 180), Math.sin((i * Math.PI) / 180)]), ...Array.from({ length: 180 }, (_, i) => [-2 + Math.cos(((i + 1) * Math.PI) / 180), -Math.sin(((i + 1) * Math.PI) / 180)])].flat();
    expect(turning(s)).toBeCloseTo(0.5, 2);
  });
});
