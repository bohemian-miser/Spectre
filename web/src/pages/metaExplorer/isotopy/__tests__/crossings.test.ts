import { describe, expect, it } from 'vitest';
import { hitsAmong, segmentHit } from '../crossings';

describe('where polylines cross', () => {
  it('two segments cross when each has its ends either side of the other', () => {
    expect(segmentHit(0, 0, 2, 2, 0, 2, 2, 0)).toEqual({ x: 1, y: 1, overlap: false });
    expect(segmentHit(0, 0, 1, 1, 0, 2, 2, 0)).toBeNull(); // an end resting on the other
    expect(segmentHit(0, 0, 1, 0, 1, 0, 2, 5)).toBeNull(); // a shared end
    expect(segmentHit(0, 0, 1, 0, 0, 1, 1, 1)).toBeNull();
  });

  it('collinear segments overlap when they share more than a point', () => {
    expect(segmentHit(0, 0, 2, 0, 1, 0, 3, 0)).toEqual({ x: 1.5, y: 0, overlap: true });
    expect(segmentHit(0, 0, 1, 0, 1, 0, 2, 0)).toBeNull();
    expect(segmentHit(0, 0, 1, 0, 2, 0, 3, 0)).toBeNull();
  });

  it('counts crossings between two curves apart from a curve crossing itself', () => {
    const cross = [{ xy: [0, 0, 2, 2], id: 0 }, { xy: [0, 2, 2, 0], id: 1 }];
    expect(hitsAmong(cross).length).toBe(1);
    expect(hitsAmong(cross, true).length).toBe(0);
    // a figure of eight in one polyline, and the same split over two polylines of one curve
    const eight = [{ xy: [0, 0, 2, 2, 2, 0, 0, 2], id: 0 }];
    expect(hitsAmong(eight).length).toBe(0);
    expect(hitsAmong(eight, true).length).toBe(1);
    expect(hitsAmong([{ xy: [0, 0, 2, 2], id: 7 }, { xy: [2, 0, 0, 2], id: 7 }], true).length).toBe(1);
    // neighbours and the two ends of a closed polyline share a point and are not crossings
    expect(hitsAmong([{ xy: [0, 0, 1, 0, 1, 1, 0, 0], id: 0 }], true).length).toBe(0);
  });

  it('finds what checking every pair of segments finds', () => {
    let seed = 5;
    const rnd = (): number => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const lines = Array.from({ length: 30 }, (_, id) => ({ xy: Array.from({ length: 12 }, rnd), id }));
    let slow = 0;
    for (let a = 0; a < lines.length; a++) for (let b = a + 1; b < lines.length; b++) for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) {
      const A = lines[a].xy, B = lines[b].xy;
      if (segmentHit(A[2 * i], A[2 * i + 1], A[2 * i + 2], A[2 * i + 3], B[2 * j], B[2 * j + 1], B[2 * j + 2], B[2 * j + 3])) slow++;
    }
    expect(slow).toBeGreaterThan(100);
    expect(hitsAmong(lines).length).toBe(slow);
  });
});
