/**
 * Drawings of one triangulation between two given ones, with the boundary
 * fixed on a convex polygon (Floater and Gotsman, "How to morph tilings
 * injectively", 1999).
 *
 * In a drawing with every triangle the right way round, each inside vertex
 * is a weighted mean of its neighbours with positive weights; the mean
 * value weights are one such set. Take the weights of the first drawing and
 * of the second, mix them (1 − s) to s, and place every inside vertex at
 * the weighted mean of its neighbours. For positive weights and a convex
 * boundary that drawing has every triangle the right way round (Tutte;
 * Floater 2002), and at s = 0 and s = 1 it is the two given drawings.
 */

export interface Mesh {
  /** Triangles, three vertices each, anticlockwise. */
  readonly tris: Int32Array;
  /** Per vertex: on the boundary. */
  readonly fixed: Uint8Array;
}

export interface Weights {
  /** Per inside vertex (in `inside` order): where its neighbours start in `nbr`; one more entry at the end. */
  readonly inside: Int32Array;
  readonly start: Int32Array;
  readonly nbr: Int32Array;
  /** Per neighbour: its place in `inside`, or −1 for a boundary vertex. */
  readonly col: Int32Array;
  /** Mean value weights in the first and the second drawing, each vertex's summing to 1. */
  readonly w0: Float64Array;
  readonly w1: Float64Array;
}

const area2 = (p: Float64Array, a: number, b: number, c: number): number =>
  (p[2 * b] - p[2 * a]) * (p[2 * c + 1] - p[2 * a + 1]) - (p[2 * c] - p[2 * a]) * (p[2 * b + 1] - p[2 * a + 1]);

/** The least signed area of a triangle of the drawing. */
export function leastOf(mesh: Mesh, p: Float64Array): number {
  let least = Infinity;
  for (let i = 0; i < mesh.tris.length; i += 3) least = Math.min(least, area2(p, mesh.tris[i], mesh.tris[i + 1], mesh.tris[i + 2]) / 2);
  return least;
}

export function weightsOf(mesh: Mesh, p0: Float64Array, p1: Float64Array): Weights {
  const n = mesh.fixed.length;
  // round each vertex: the neighbour after each neighbour, anticlockwise
  const after: Map<number, number>[] = Array.from({ length: n }, () => new Map());
  for (let i = 0; i < mesh.tris.length; i += 3) for (let k = 0; k < 3; k++) {
    const a = mesh.tris[i + k], b = mesh.tris[i + (k + 1) % 3], c = mesh.tris[i + (k + 2) % 3];
    if (!mesh.fixed[a]) after[a].set(b, c);
  }
  const inside: number[] = [], start: number[] = [0], nbr: number[] = [];
  for (let v = 0; v < n; v++) {
    if (mesh.fixed[v]) continue;
    const first = after[v].keys().next().value as number;
    let x = first, count = 0;
    do {
      nbr.push(x); count++;
      const y = after[v].get(x);
      if (y === undefined || count > after[v].size) throw new Error(`weightsOf: the triangles round vertex ${v} do not close`);
      x = y;
    } while (x !== first);
    if (count !== after[v].size) throw new Error(`weightsOf: vertex ${v} is on more than one fan`);
    inside.push(v); start.push(nbr.length);
  }
  const meanValue = (p: Float64Array): Float64Array => {
    const w = new Float64Array(nbr.length);
    inside.forEach((v, r) => {
      const s = start[r], m = start[r + 1] - s;
      const tan = new Float64Array(m), len = new Float64Array(m);
      for (let k = 0; k < m; k++) {
        const a = nbr[s + k], b = nbr[s + (k + 1) % m];
        const ax = p[2 * a] - p[2 * v], ay = p[2 * a + 1] - p[2 * v + 1], bx = p[2 * b] - p[2 * v], by = p[2 * b + 1] - p[2 * v + 1];
        len[k] = Math.hypot(ax, ay);
        // tan of half the angle from a to b
        const sin = ax * by - ay * bx, cos = ax * bx + ay * by;
        tan[k] = sin / (Math.hypot(ax, ay) * Math.hypot(bx, by) + cos);
      }
      let sum = 0;
      for (let k = 0; k < m; k++) { w[s + k] = (tan[(k + m - 1) % m] + tan[k]) / len[k]; sum += w[s + k]; }
      for (let k = 0; k < m; k++) w[s + k] /= sum;
    });
    return w;
  };
  const row = new Int32Array(n).fill(-1);
  inside.forEach((v, r) => { row[v] = r; });
  return { inside: Int32Array.from(inside), start: Int32Array.from(start), nbr: Int32Array.from(nbr), col: Int32Array.from(nbr, (v) => row[v]), w0: meanValue(p0), w1: meanValue(p1) };
}

/**
 * The drawing for weights mixed (1 − s) to s: every inside vertex at the
 * weighted mean of its neighbours. The equations are solved for x and for y
 * by BiCGSTAB from `guess`, to a residual of `tol` times the right-hand
 * side's size.
 */
export function drawingAt(w: Weights, s: number, guess: Float64Array, tol = 1e-10, maxSteps = 20000): { p: Float64Array; steps: number } {
  const p = Float64Array.from(guess);
  const m = w.inside.length, start = w.start, col = w.col, nbr = w.nbr, inside = w.inside;
  const mixed = new Float64Array(nbr.length);
  for (let i = 0; i < mixed.length; i++) mixed[i] = (1 - s) * w.w0[i] + s * w.w1[i];
  let steps = 0;
  // out = (I − Λ)v, Λ over the inside neighbours
  const apply = (v: Float64Array, out: Float64Array): void => {
    for (let r = 0; r < m; r++) {
      let sum = v[r];
      for (let k = start[r], end = start[r + 1]; k < end; k++) { const c = col[k]; if (c >= 0) sum -= mixed[k] * v[c]; }
      out[r] = sum;
    }
  };
  const dot = (u: Float64Array, v: Float64Array): number => { let d = 0; for (let i = 0; i < m; i++) d += u[i] * v[i]; return d; };
  const b = new Float64Array(m), x = new Float64Array(m);
  const res = new Float64Array(m), hat = new Float64Array(m), dir = new Float64Array(m), v = new Float64Array(m), sv = new Float64Array(m), t = new Float64Array(m);
  for (let axis = 0; axis < 2; axis++) {
    // the right-hand side: the boundary neighbours
    for (let r = 0; r < m; r++) {
      x[r] = p[2 * inside[r] + axis];
      let sum = 0;
      for (let k = start[r]; k < start[r + 1]; k++) if (col[k] < 0) sum += mixed[k] * p[2 * nbr[k] + axis];
      b[r] = sum;
    }
    const restart = (): void => { apply(x, res); for (let i = 0; i < m; i++) { res[i] = b[i] - res[i]; hat[i] = res[i]; dir[i] = 0; v[i] = 0; } };
    restart();
    const goal = tol * Math.max(1e-300, Math.sqrt(dot(b, b)));
    let rho = 1, alpha = 1, omega = 1;
    for (let it = 0; it < maxSteps && Math.sqrt(dot(res, res)) > goal; it++, steps++) {
      const rhoNew = dot(hat, res);
      if (Math.abs(rhoNew) < 1e-300 || Math.abs(omega) < 1e-300) { restart(); rho = alpha = omega = 1; continue; }
      const beta = (rhoNew / rho) * (alpha / omega);
      rho = rhoNew;
      for (let i = 0; i < m; i++) dir[i] = res[i] + beta * (dir[i] - omega * v[i]);
      apply(dir, v);
      alpha = rho / dot(hat, v);
      for (let i = 0; i < m; i++) sv[i] = res[i] - alpha * v[i];
      apply(sv, t);
      const tt = dot(t, t);
      omega = tt > 0 ? dot(t, sv) / tt : 0;
      for (let i = 0; i < m; i++) { x[i] += alpha * dir[i] + omega * sv[i]; res[i] = sv[i] - omega * t[i]; }
    }
    for (let r = 0; r < m; r++) p[2 * inside[r] + axis] = x[r];
  }
  return { p, steps };
}

export interface Path {
  /** The mix of each drawing, 0 to 1, and the drawings; between neighbours every vertex moves in a straight line. */
  readonly at: readonly number[];
  readonly drawings: readonly Float64Array[];
}

/**
 * Drawings from p0 to p1 such that the move in a straight line from each to
 * the next passes `ok`. The straight move from p0 to p1 is tried first. A step that fails is halved by putting in the
 * drawing for the mix half way. The drawings for mixes s and s′ differ by
 * at most a constant times |s′ − s|, so the straight move between them
 * stays within that of the drawings between; whatever `ok` asks for that
 * holds with room to spare in every drawing between p0 and p1 is passed
 * once the steps are short enough.
 */
export function pathBetween(mesh: Mesh, p0: Float64Array, p1: Float64Array, ok: (a: Float64Array, b: Float64Array) => boolean, maxDepth = 10): Path {
  let w: Weights | null = null;
  const at: number[] = [0], drawings: Float64Array[] = [p0];
  const span = (a: number, pa: Float64Array, b: number, pb: Float64Array, depth: number): void => {
    if (ok(pa, pb)) { at.push(b); drawings.push(pb); return; }
    if (depth >= maxDepth) throw new Error(`pathBetween: no straight move found between mixes ${a} and ${b}`);
    w ??= weightsOf(mesh, p0, p1);
    const mid = (a + b) / 2;
    const guess = new Float64Array(pa.length);
    for (let i = 0; i < guess.length; i++) guess[i] = (pa[i] + pb[i]) / 2;
    const pm = drawingAt(w, mid, guess).p;
    span(a, pa, mid, pm, depth + 1);
    span(mid, pm, b, pb, depth + 1);
  };
  span(0, p0, 1, p1, 0);
  return { at, drawings };
}
