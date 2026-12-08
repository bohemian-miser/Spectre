import { describe, expect, it } from 'vitest';
import { triangulate } from '../candidates/cdt';

const rng = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

const area = (p: number[], a: number, b: number, c: number): number =>
  ((p[2 * b] - p[2 * a]) * (p[2 * c + 1] - p[2 * a + 1]) - (p[2 * b + 1] - p[2 * a + 1]) * (p[2 * c] - p[2 * a])) / 2;

function hullArea(p: number[]): number {
  const idx = Array.from({ length: p.length / 2 }, (_, i) => i).sort((i, j) => p[2 * i] - p[2 * j] || p[2 * i + 1] - p[2 * j + 1]);
  const half = (l: number[]): number[] => {
    const h: number[] = [];
    for (const i of l) { while (h.length >= 2 && area(p, h[h.length - 2], h[h.length - 1], i) <= 0) h.pop(); h.push(i); }
    return h;
  };
  const h = [...half(idx).slice(0, -1), ...half([...idx].reverse()).slice(0, -1)];
  let a = 0;
  for (let i = 0; i < h.length; i++) a += area(p, h[0], h[i], h[(i + 1) % h.length]);
  return a;
}

const cross = (p: number[], a: number, b: number, c: number, d: number): boolean => {
  if (a === c || a === d || b === c || b === d) return false;
  const o = (i: number, j: number, k: number) => Math.sign(area(p, i, j, k));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
};

function check(p: number[], segs: number[]): void {
  const { tris } = triangulate(p, segs);
  const n = p.length / 2, T = tris.length / 3;
  let sum = 0;
  const edges = new Set<string>();
  for (let t = 0; t < T; t++) {
    const a = tris[3 * t], b = tris[3 * t + 1], c = tris[3 * t + 2];
    const A = area(p, a, b, c);
    expect(A).toBeGreaterThan(0);
    sum += A;
    for (const [u, v] of [[a, b], [b, c], [c, a]]) edges.add(u < v ? `${u},${v}` : `${v},${u}`);
  }
  expect(Math.abs(sum - hullArea(p))).toBeLessThan(1e-9 * hullArea(p));
  for (let i = 0; i < segs.length; i += 2) {
    const u = segs[i], v = segs[i + 1];
    expect(edges.has(u < v ? `${u},${v}` : `${v},${u}`)).toBe(true);
  }
  // Euler: V - E + F = 1 for a disc
  expect(n - edges.size + T).toBe(1);
}

describe('cdt', () => {
  it('random points with random non-crossing constraints', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const r = rng(seed);
      const n = 30 + Math.floor(r() * 120);
      const p: number[] = [];
      for (let i = 0; i < n; i++) p.push(r() * 10, r() * 10);
      const segs: number[] = [];
      for (let tries = 0; tries < 200 && segs.length < 40; tries++) {
        const a = Math.floor(r() * n), b = Math.floor(r() * n);
        if (a === b) continue;
        let ok = true;
        for (let i = 0; i < segs.length; i += 2) if (cross(p, a, b, segs[i], segs[i + 1])) { ok = false; break; }
        if (ok) segs.push(a, b);
      }
      check(p, segs);
    }
  });

  it('collinear runs and a grid', () => {
    const p: number[] = [];
    const segs: number[] = [];
    // a square boundary with 6 points per side, and two straight lines of points inside
    const side = 6;
    for (let i = 0; i < 4 * side; i++) {
      const s = Math.floor(i / side), u = (i % side) / side;
      p.push(...[[u, 0], [1, u], [1 - u, 1], [0, 1 - u]][s].map((v) => v * 6));
      segs.push(i, (i + 1) % (4 * side));
    }
    const base = p.length / 2;
    for (let i = 0; i < 8; i++) p.push(1 + i * 0.5, 1 + i * 0.5);
    for (let i = 0; i < 7; i++) segs.push(base + i, base + i + 1);
    const b2 = p.length / 2;
    for (let i = 0; i < 7; i++) p.push(1 + i * 0.5, 4.5);
    for (let i = 0; i < 6; i++) segs.push(b2 + i, b2 + i + 1);
    for (let i = 1; i < 6; i++) for (let j = 1; j < 6; j++) if (i !== j && j !== 4.5 && Math.abs(i - j) > 0.3) p.push(i + 0.0, j + 0.25);
    check(p, segs);
  });
});
