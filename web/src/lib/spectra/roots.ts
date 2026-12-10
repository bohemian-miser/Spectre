/**
 * Roots of integer polynomials as floating-point numbers, for display: the
 * polynomials themselves are exact (`poly.ts`); a root's value, a growth
 * rate and a dimension are what get printed.
 */
import type { Poly } from './poly';

export interface Complex { readonly re: number; readonly im: number }

/** Every root, by Durand–Kerner, then each polished by Newton steps. */
export function roots(p: Poly): Complex[] {
  const c = p.map(Number);
  const n = c.length - 1;
  if (n < 1) return [];
  const a = c.map((x) => x / c[0]);
  const ev = (z: Complex): Complex => {
    let re = 1, im = 0;
    for (let i = 1; i <= n; i++) { const r2 = re * z.re - im * z.im + a[i]; im = re * z.im + im * z.re; re = r2; }
    return { re, im };
  };
  const R = 1 + Math.max(...a.slice(1).map(Math.abs));
  let z: Complex[] = Array.from({ length: n }, (_, k) => ({ re: R * Math.cos(2 * Math.PI * k / n + 0.4), im: R * Math.sin(2 * Math.PI * k / n + 0.4) }));
  for (let it = 0; it < 500; it++) {
    let moved = 0;
    z = z.map((zi, i) => {
      let d: Complex = { re: 1, im: 0 };
      z.forEach((zj, j) => {
        if (j === i) return;
        const x = zi.re - zj.re, y = zi.im - zj.im;
        d = { re: d.re * x - d.im * y, im: d.re * y + d.im * x };
      });
      const f = ev(zi), den = d.re * d.re + d.im * d.im || 1e-300;
      const step = { re: (f.re * d.re + f.im * d.im) / den, im: (f.im * d.re - f.re * d.im) / den };
      moved = Math.max(moved, Math.hypot(step.re, step.im));
      return { re: zi.re - step.re, im: zi.im - step.im };
    });
    if (moved < 1e-15 * R) break;
  }
  return z.map((r) => (Math.abs(r.im) < 1e-9 * Math.max(1, Math.abs(r.re)) ? { re: r.re, im: 0 } : r));
}

/** The largest modulus of any root (1 for a polynomial of degree 0). */
export function spectralRadius(p: Poly): number {
  const rs = roots(p);
  return rs.length ? Math.max(...rs.map((r) => Math.hypot(r.re, r.im))) : 1;
}

/** Area grows by 4 + √15 per level. */
export const AREA_PER_LEVEL = 4 + Math.sqrt(15);

/**
 * The dimension of curves whose length grows by `perLevel` each level while
 * their width grows by √(4 + √15): 2 ln g / ln(4 + √15).
 */
export const dimensionOf = (perLevel: number): number => (perLevel <= 1 + 1e-12 ? 0 : (2 * Math.log(perLevel)) / Math.log(AREA_PER_LEVEL));
