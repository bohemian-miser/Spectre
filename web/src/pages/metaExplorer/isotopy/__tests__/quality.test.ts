import { describe, expect, it } from 'vitest';
import { Borders } from '../../borders';
import { certify, meshThenWeights, pageMotion, type Motion } from '../motion';
import { SAMPLES } from '../measure';
import { ownCluster } from '../own';
import { quality } from '../quality';

const xy = (...p: number[]): Float64Array => Float64Array.from(p);

/** A motion of strands only (no circuits, no outline). */
const motion = (times: number[], strands: Float64Array[][]): Motion => ({
  name: 'hand-made', times, strands, loops: [], outline: [], fade: times.map(() => 0),
});

describe('quality of hand-made motions', () => {
  it('a straight line that stays straight does not wiggle, bend, stretch or cross', () => {
    const line = xy(0, 0, 1, 0, 2, 0);
    const m = motion([0, 1], [[line, line]]);
    const q = quality(m);
    expect(q.wiggle).toBe(0);
    expect(q.sharpest).toBe(0);
    expect(q.stretch).toBeCloseTo(1, 12);
    expect(q.crossings).toBe(0);
    expect(q.firstCrossing).toBe(-1);
    expect(q.jerk).toBe(0);
    expect(certify(m).contact).toBeNull();
  });

  it('a line that passes through a zigzag has wiggle above 1 and a sharp angle', () => {
    const flat = xy(0, 0, 1, 0, 2, 0, 3, 0, 4, 0);
    const zig = xy(0, 0, 1, 1, 2, -1, 3, 1, 4, 0);
    const m = motion([0, 0.5, 1], [[flat, zig, flat]]);
    const q = quality(m);
    expect(q.wiggle).toBeGreaterThan(1);
    expect(q.sharpest).toBeGreaterThan(90);
    expect(q.sharpestEnds).toBe(0);
    expect(q.jerk).toBeGreaterThan(0);
    expect(q.crossings).toBe(0);
    expect(certify(m).contact).toBeNull();
  });

  it('two lines that swap places cross, and the certificate sees it', () => {
    const b = xy(-1, 0.5, 1, 0.5, 3, 0.5);
    const m = motion([0, 1], [[xy(0, 0, 1, 0, 2, 0), xy(0, 1, 1, 0.6, 2, 0.2)], [b, b]]);
    const q = quality(m);
    expect(q.crossings).toBeGreaterThan(0);
    expect(q.firstCrossing).toBeGreaterThan(0);
    expect(certify(m).contact).not.toBeNull();
  });

  it('a line that doubles in length half way has stretch 2', () => {
    const short = xy(0, 0, 0.5, 0, 1, 0), long = xy(0, 0, 1, 0, 2, 0);
    const m = motion([0, 0.5, 1], [[short, long, short]]);
    const q = quality(m);
    expect(q.stretch).toBeCloseTo(2, 9);
    expect(q.crossings).toBe(0);
    expect(certify(m).contact).toBeNull();
  });

  it('lines that pass close to each other have clearance below 1', () => {
    const a = xy(0, 0, 1, 0, 2, 0), b0 = xy(0, 1, 1, 1, 2, 1), b1 = xy(0, 0.05, 1, 0.05, 2, 0.05), b2 = xy(0, 1, 1, 1, 2, 1);
    const q = quality(motion([0, 0.5, 1], [[a, a, a], [b0, b1, b2]]));
    // 0.05 against a cap of one grid cell (width over the square root of the point count) at the ends
    expect(q.clearance).toBeGreaterThan(0);
    expect(q.clearance).toBeLessThan(0.1);
  });

  it('a change of direction at a knot shows as jerk', () => {
    const q = quality(motion([0, 0.5, 1], [[xy(0, 0, 1, 0), xy(0, 1, 1, 1), xy(1, 1, 2, 1)]]));
    // the first point goes up, then right: 90 degrees
    expect(q.jerk).toBeCloseTo(90, 6);
  });
});

describe('the page and the weights motion, 128 010100000 level 1 Psi', () => {
  it('the page motion touches and crosses; the weights motion does not', () => {
    const c = ownCluster(new Borders([1, 2, 8], '010100000'), 1, 'Psi', SAMPLES);
    const page = pageMotion(c), weights = meshThenWeights(c);
    expect(certify(page).contact).not.toBeNull();
    expect(quality(page).crossings).toBeGreaterThan(0);
    expect(certify(weights).contact).toBeNull();
    expect(quality(weights).crossings).toBe(0);
  }, 120000);
});
