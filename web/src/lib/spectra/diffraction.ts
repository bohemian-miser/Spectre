/**
 * Diffraction of a finite point set: the intensity
 *
 *     I(k) = |Σⱼ exp(−2πi k·xⱼ)|² / N
 *
 * on a square grid of wave vectors k. For points in long-range order the
 * intensity at a Bragg peak grows like N² (I/N tends to a positive constant
 * times N); between peaks it stays of order 1. For points on a fractal
 * curve of dimension D the circular average of I falls off like |k|^−D over
 * the range of scales the curve has.
 *
 * Floating point throughout: this is a Fourier sum, not exact arithmetic.
 */

export interface Grid {
  /** Wave vectors from −kMax to kMax on each axis, `n` steps (n odd keeps k = 0 on the grid). */
  readonly kMax: number;
  readonly n: number;
  /** I(k)/N, row by row from ky = −kMax, each row from kx = −kMax. */
  readonly values: Float64Array;
  readonly points: number;
}

/** Points as x0, y0, x1, y1, … */
export type Points = Float64Array;

/**
 * The intensity on the grid. Along a row exp(−2πi(kx + Δ)x) is the previous
 * term times exp(−2πiΔx), so each point costs two trigonometric calls per
 * row and one complex product per grid point.
 */
export function intensityGrid(pts: Points, kMax: number, n: number, onRow?: (row: number) => void): Grid {
  const N = pts.length / 2;
  const values = new Float64Array(n * n);
  const dk = n > 1 ? (2 * kMax) / (n - 1) : 0;
  const re = new Float64Array(n), im = new Float64Array(n);
  for (let r = 0; r < n; r++) {
    const ky = -kMax + r * dk;
    re.fill(0); im.fill(0);
    for (let j = 0; j < N; j++) {
      const x = pts[2 * j], y = pts[2 * j + 1];
      const ph = -2 * Math.PI * (-kMax * x + ky * y);
      let cr = Math.cos(ph), ci = Math.sin(ph);
      const st = -2 * Math.PI * dk * x;
      const sr = Math.cos(st), si = Math.sin(st);
      for (let c = 0; c < n; c++) {
        re[c] += cr; im[c] += ci;
        const t = cr * sr - ci * si;
        ci = cr * si + ci * sr;
        cr = t;
      }
    }
    for (let c = 0; c < n; c++) values[r * n + c] = (re[c] * re[c] + im[c] * im[c]) / N;
    onRow?.(r);
  }
  return { kMax, n, values, points: N };
}

/** I(k)/N at one wave vector. */
export function intensityAt(pts: Points, kx: number, ky: number): number {
  let re = 0, im = 0;
  const N = pts.length / 2;
  for (let j = 0; j < N; j++) {
    const ph = -2 * Math.PI * (kx * pts[2 * j] + ky * pts[2 * j + 1]);
    re += Math.cos(ph); im += Math.sin(ph);
  }
  return (re * re + im * im) / N;
}

export interface Peak { readonly kx: number; readonly ky: number; readonly intensity: number }

/**
 * The brightest grid point with |k| ≥ kMin, then climbed: a 5 × 5 search
 * around it at a quarter of the step, repeated with the step quartered,
 * `rounds` times.
 */
export function brightestPeak(pts: Points, grid: Grid, kMin: number, rounds = 4): Peak {
  const { n, kMax, values } = grid;
  const dk = (2 * kMax) / (n - 1);
  let best = { kx: 0, ky: 0, intensity: -1 };
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const kx = -kMax + c * dk, ky = -kMax + r * dk;
    if (Math.hypot(kx, ky) < kMin) continue;
    if (values[r * n + c] > best.intensity) best = { kx, ky, intensity: values[r * n + c] };
  }
  let step = dk / 2;
  for (let i = 0; i < rounds; i++) {
    let next = best;
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
      const kx = best.kx + (a * step) / 2, ky = best.ky + (b * step) / 2;
      const v = intensityAt(pts, kx, ky);
      if (v > next.intensity) next = { kx, ky, intensity: v };
    }
    best = next;
    step /= 4;
  }
  return best;
}

/**
 * The circular average of I(k)/N at `count` values of |k| spaced evenly in
 * log from kLo to kHi, each over `directions` directions in a half turn
 * (I(−k) = I(k) for real points).
 */
export function radialProfile(pts: Points, kLo: number, kHi: number, count: number, directions = 48): { k: number; intensity: number }[] {
  const out: { k: number; intensity: number }[] = [];
  for (let i = 0; i < count; i++) {
    const k = kLo * Math.pow(kHi / kLo, count > 1 ? i / (count - 1) : 0);
    let s = 0;
    for (let a = 0; a < directions; a++) {
      const th = (Math.PI * a) / directions;
      s += intensityAt(pts, k * Math.cos(th), k * Math.sin(th));
    }
    out.push({ k, intensity: s / directions });
  }
  return out;
}

/** Least-squares slope of ln y against ln x. */
export function logSlope(xs: readonly number[], ys: readonly number[]): number {
  const lx = xs.map(Math.log), ly = ys.map(Math.log);
  const n = lx.length, mx = lx.reduce((a, b) => a + b, 0) / n, my = ly.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0;
  for (let i = 0; i < n; i++) { sxy += (lx[i] - mx) * (ly[i] - my); sxx += (lx[i] - mx) ** 2; }
  return sxy / sxx;
}
