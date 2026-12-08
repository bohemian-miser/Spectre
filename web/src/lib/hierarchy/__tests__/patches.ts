/** Built supertiles for the depoke and corner tests: tiles by address, full metatiles level by level, and a supertile cut into pieces with its strands. */
import { childType, type Address, type HexType } from '../../../core';
import { baseState, expand, step, type State } from '../../../pages/period/period';

export const digits = (s: string): number[] => [...s].map(Number);

export const fullStates = (rule: string, combo: string, top: number): State[] => {
  const out = [baseState(digits(rule), digits(combo))];
  while (out.length <= top) out.push(step(out[out.length - 1]).state);
  return out;
};

/** Every tile of a level-`depth` supertile of type `root`, as an address. */
export function tilesOf(root: HexType, depth: number): Address[] {
  let at: Address[] = [{ leaf: root, path: [] }];
  for (let d = 0; d < depth; d++) {
    const next: Address[] = [];
    for (const a of at) for (let s = 0; s < 8; s++) {
      const t = childType(a.leaf, s);
      if (t) next.push({ leaf: t, path: [{ slot: s, parent: a.leaf }, ...a.path] });
    }
    at = next;
  }
  return at;
}

/**
 * A level-(level + depth) supertile cut into its level-`level` pieces: the
 * full lines on one strand of the patch share a number in `strand`, strands
 * that reach the outside of the patch are in `open`, and `deep[k]` says
 * piece k is at least `far` pieces away from any piece on the outside.
 */
export function patch(states: readonly State[], level: number, root: HexType, depth: number, far: number) {
  const x = expand(states, level + depth, root, depth);
  const base: number[] = [];
  let n = 0;
  for (const p of x.pieces) { base.push(n); n += states[level][p.type].mate.length; }
  const up = Int32Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
  const join = (i: number, j: number): void => { up[find(i)] = find(j); };
  x.pieces.forEach((p, k) => states[level][p.type].mate.forEach((q, i) => join(base[k] + i, base[k] + q)));
  const next: number[][] = x.pieces.map(() => []);
  for (const [a, b] of x.welds) { join(base[a.piece] + a.pos, base[b.piece] + b.pos); next[a.piece].push(b.piece); next[b.piece].push(a.piece); }
  const open = new Set(x.border.map((c) => find(base[c.piece] + c.pos)));
  const dist = new Int32Array(x.pieces.length).fill(-1);
  let ring = [...new Set(x.border.map((c) => c.piece))];
  for (const k of ring) dist[k] = 0;
  for (let d = 1; ring.length; d++) {
    const out: number[] = [];
    for (const k of ring) for (const m of next[k]) if (dist[m] < 0) { dist[m] = d; out.push(m); }
    ring = out;
  }
  return { pieces: x.pieces, strand: (k: number, pos: number): number => find(base[k] + pos), open, deep: Array.from(dist, (d) => d < 0 || d >= far) };
}


