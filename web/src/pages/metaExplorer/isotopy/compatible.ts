/**
 * One triangulation for two drawings of the same lines in the same convex
 * polygon.
 *
 * A drawing is the polygon's boundary, as a cycle of vertices, and chords:
 * polylines from one boundary vertex to another that do not meet. Two
 * drawings have the same vertices in different places. The chords cut the
 * polygon into faces, and a face has the same cycle of vertices in both.
 *
 * Each face is triangulated in each drawing by clipping ears. The two
 * triangulations of a face are two sets of diagonals of one cycle; a
 * diagonal of one crosses a diagonal of the other when their ends alternate
 * round the cycle, and the crossings along a diagonal come in an order the
 * cycle fixes. Putting a new vertex at every crossing cuts the face into
 * cells, each a triangle of the first triangulation meeting a triangle of
 * the second. In the first drawing the new vertices sit evenly along the
 * first triangulation's diagonals, in the second along the second's. Inside
 * a triangle the pieces of the other triangulation's diagonals are then
 * straight segments between points of its sides, in the order they have
 * round it, so they do not meet and the cells are convex in both drawings.
 * A fan in each cell gives triangles that are the right way round in both.
 */

export interface Picture {
  /** Vertex ids round the polygon. */
  readonly boundary: readonly number[];
  /** Vertex ids along each chord; the first and last are boundary vertices. */
  readonly chords: readonly (readonly number[])[];
}

/** The faces the chords cut the polygon into: vertex ids round each, in the boundary's direction. */
export function facesOf(p: Picture): number[][] {
  const nb = p.boundary.length;
  const index = new Map<number, number>(p.boundary.map((v, i) => [v, i]));
  const chordAt = new Map<number, { chord: readonly number[]; back: boolean }>();
  for (const ch of p.chords) {
    chordAt.set(ch[0], { chord: ch, back: false });
    chordAt.set(ch[ch.length - 1], { chord: ch, back: true });
  }
  const used = new Array<boolean>(nb).fill(false);
  const faces: number[][] = [];
  for (let i = 0; i < nb; i++) {
    if (used[i]) continue;
    const face: number[] = [];
    let k = i;
    do {
      used[k] = true;
      face.push(p.boundary[k]);
      let v = (k + 1) % nb;
      const hit = chordAt.get(p.boundary[v]);
      if (hit) {
        const ch = hit.chord, m = ch.length;
        for (let x = 0; x < m - 1; x++) face.push(hit.back ? ch[m - 1 - x] : ch[x]);
        v = index.get(hit.back ? ch[0] : ch[m - 1])!;
      }
      k = v;
    } while (k !== i);
    faces.push(face);
  }
  return faces;
}

const cross = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number =>
  (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);

/**
 * A simple polygon (anticlockwise, x, y per vertex) cut into triangles by
 * clipping ears: index triples, anticlockwise, each with positive area.
 * Among the ears on offer it clips the one with the most area for its longest side.
 */
export function clipEars(xy: ArrayLike<number>): number[][] {
  const n = xy.length / 2;
  const prev = Array.from({ length: n }, (_, i) => (i + n - 1) % n), next = Array.from({ length: n }, (_, i) => (i + 1) % n);
  const X = (i: number): number => xy[2 * i], Y = (i: number): number => xy[2 * i + 1];
  const turn = (i: number): number => cross(X(prev[i]), Y(prev[i]), X(i), Y(i), X(next[i]), Y(next[i]));
  /** The sine-like quality of the ear at i: twice its area over the square of its longest side; −1 if it is not an ear. */
  /** An ear's area over the square of its longest side has to be more than this; so does a vertex's distance outside it, to be out of its way. */
  const THIN = 1e-10;
  const ear = (i: number): number => {
    const a = prev[i], b = next[i];
    const area = turn(i);
    const l = Math.max((X(a) - X(i)) ** 2 + (Y(a) - Y(i)) ** 2, (X(b) - X(i)) ** 2 + (Y(b) - Y(i)) ** 2, (X(a) - X(b)) ** 2 + (Y(a) - Y(b)) ** 2);
    if (!(area > THIN * l)) return -1;
    const out = -THIN * l;
    for (let v = next[b]; v !== a; v = next[v]) {
      if (cross(X(a), Y(a), X(i), Y(i), X(v), Y(v)) >= out && cross(X(i), Y(i), X(b), Y(b), X(v), Y(v)) >= out && cross(X(b), Y(b), X(a), Y(a), X(v), Y(v)) >= out) return -1;
    }
    return area / l;
  };
  const out: number[][] = [];
  let left = n, at = 0;
  const quality = new Float64Array(n).fill(NaN);
  while (left > 3) {
    let best = -1, bq = 0;
    for (let pass = 0; pass < 2 && best < 0; pass++) {
      for (let i = at, k = 0; k < left; k++, i = next[i]) {
        // a vertex blocked only by one on the rim of its triangle can become an ear when that one goes: the second pass retests all
        if (Number.isNaN(quality[i]) || pass === 1) quality[i] = ear(i);
        if (quality[i] > bq) { bq = quality[i]; best = i; }
      }
    }
    if (best < 0) throw new Error('clipEars: no ear; the polygon is not simple or not anticlockwise');
    const a = prev[best], b = next[best];
    out.push([a, best, b]);
    next[a] = b; prev[b] = a;
    left--;
    at = a;
    quality[a] = NaN; quality[b] = NaN;
  }
  if (!(turn(at) > 0)) throw new Error('clipEars: the last triangle has no area');
  out.push([prev[at], at, next[at]]);
  return out;
}

export interface Overlay {
  /** New vertices, numbered from n on: the diagonal of each triangulation it is on, and which of how many crossings along each. */
  readonly added: readonly { readonly a: readonly [number, number]; readonly ra: number; readonly ma: number; readonly b: readonly [number, number]; readonly rb: number; readonly mb: number }[];
  /** Triangles over the cycle's vertices 0 to n − 1 and the new ones. */
  readonly tris: readonly (readonly number[])[];
}

/** The common refinement of two triangulations of a cycle of n vertices. */
export function overlay(n: number, trisA: readonly (readonly number[])[], trisB: readonly (readonly number[])[]): Overlay {
  const diagonals = (tris: readonly (readonly number[])[]): [number, number][] => {
    const seen = new Set<number>(), out: [number, number][] = [];
    for (const t of tris) for (let k = 0; k < 3; k++) {
      const i = Math.min(t[k], t[(k + 1) % 3]), j = Math.max(t[k], t[(k + 1) % 3]);
      if (j - i === 1 || j - i === n - 1 || seen.has(i * n + j)) continue;
      seen.add(i * n + j);
      out.push([i, j]);
    }
    return out;
  };
  const A = diagonals(trisA), B = diagonals(trisB);
  const inB = new Set(B.map(([i, j]) => i * n + j));
  // per diagonal: the diagonals of the other set that cross it, in order from its lower end
  const hitsA: number[][] = A.map(() => []), hitsB: number[][] = B.map(() => []);
  // B's diagonals by lower end, to find the ones with an end strictly between i and j
  A.forEach(([i, j], a) => {
    B.forEach(([k, l], b) => {
      const kin = k > i && k < j, lin = l > i && l < j;
      if (kin !== lin && k !== i && k !== j && l !== i && l !== j) { hitsA[a].push(b); hitsB[b].push(a); }
    });
  });
  /** Sort the diagonals crossing (i, j) from i to j: by the end inside (i, j) upward, then by the other end, taken past j, downward. */
  const order = (i: number, j: number, list: number[], of: [number, number][]): void => {
    const key = (d: number): [number, number] => {
      const [k, l] = of[d];
      const inner = k > i && k < j ? k : l, outer = k > i && k < j ? l : k;
      return [inner, outer > j ? outer : outer + n];
    };
    const keys = new Map(list.map((d) => [d, key(d)]));
    list.sort((x, y) => keys.get(x)![0] - keys.get(y)![0] || keys.get(y)![1] - keys.get(x)![1]);
  };
  A.forEach(([i, j], a) => order(i, j, hitsA[a], B));
  B.forEach(([k, l], b) => order(k, l, hitsB[b], A));

  const added: Overlay['added'][number][] = [];
  const idOf = new Map<number, number>(); // a * |B| + b
  A.forEach((ea, a) => hitsA[a].forEach((b, ra) => {
    idOf.set(a * B.length + b, n + added.length);
    added.push({ a: ea, ra, ma: hitsA[a].length, b: B[b], rb: hitsB[b].indexOf(a), mb: hitsB[b].length });
  }));
  // neighbours round each vertex, anticlockwise
  const total = n + added.length;
  const round: number[][] = Array.from({ length: total }, () => []);
  // a polygon vertex: its side to v + 1, then diagonals by how far round the other end is, then its side to v − 1
  const from: { far: number; to: number }[][] = Array.from({ length: n }, () => []);
  const chainA = (a: number): number[] => [A[a][0], ...hitsA[a].map((b) => idOf.get(a * B.length + b)!), A[a][1]];
  const chainB = (b: number): number[] => [B[b][0], ...hitsB[b].map((a) => idOf.get(a * B.length + b)!), B[b][1]];
  const chainsA = A.map((_, a) => chainA(a)), chainsB = B.map((_, b) => chainB(b));
  for (let v = 0; v < n; v++) { from[v].push({ far: 1, to: (v + 1) % n }); from[v].push({ far: n - 1, to: (v + n - 1) % n }); }
  const ends = (chain: number[], i: number, j: number): void => {
    from[i].push({ far: (j - i + n) % n, to: chain[1] });
    from[j].push({ far: (i - j + n) % n, to: chain[chain.length - 2] });
  };
  A.forEach(([i, j], a) => { if (!inB.has(i * n + j)) ends(chainsA[a], i, j); });
  B.forEach(([k, l], b) => ends(chainsB[b], k, l));
  for (let v = 0; v < n; v++) round[v] = from[v].sort((x, y) => x.far - y.far).map((x) => x.to);
  // a crossing of (i, j) and (k, l) with k inside (i, j): towards i, k, j, l
  A.forEach(([i, j], a) => hitsA[a].forEach((b, ra) => {
    const x = idOf.get(a * B.length + b)!;
    const ca = chainsA[a], cb = chainsB[b], rb = cb.indexOf(x);
    const [k] = B[b];
    const lowInside = k > i && k < j;
    const toLow = cb[rb - 1], toHigh = cb[rb + 1];
    round[x] = [ca[ra], lowInside ? toLow : toHigh, ca[ra + 2], lowInside ? toHigh : toLow];
  }));

  // cells: the face to the left of each half-edge; a side walked from v to v − 1 has the outside on its left
  const seen = new Set<number>();
  const tris: number[][] = [];
  for (let u = 0; u < total; u++) for (const v0 of round[u]) {
    if (u < n && v0 === (u + n - 1) % n) continue;
    if (seen.has(u * total + v0)) continue;
    const cell: number[] = [];
    let a = u, b = v0;
    for (let guard = 0; ; guard++) {
      if (guard > total + 8) throw new Error('overlay: a cell does not close');
      seen.add(a * total + b);
      cell.push(a);
      const list = round[b];
      const at = list.indexOf(a);
      if (at < 0 || (at === 0 && b < n)) throw new Error('overlay: walked out of the polygon');
      const c = list[(at + list.length - 1) % list.length];
      a = b; b = c;
      if (a === u && b === v0) break;
    }
    for (let k = 1; k + 1 < cell.length; k++) tris.push([cell[0], cell[k], cell[k + 1]]);
  }
  return { added, tris };
}
