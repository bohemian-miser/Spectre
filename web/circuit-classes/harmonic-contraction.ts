/**
 * The contraction the certificate's symbols rely on: for a piece x and its
 * ancestor Y two levels up, how far (in pieces two levels up) the pieces
 * within R of x lie from Y. Over every piece of a supertile `depth` levels
 * above the pieces whose R-ball stays inside it. Pure substitution: no rule
 * or combination.
 *
 *   node_modules/.bin/vite-node circuit-classes/harmonic-contraction.ts -- 6 4 [Delta]
 */
import { HEX_TYPES, childType, type HexType } from '../src/core';
import { PieceGraph } from '../src/pages/harmonicProof/simulation';

const [depthArg, RArg, typeArg] = process.argv.slice(2).filter((a) => a !== '--');
const depth = Number(depthArg), R = Number(RArg);
const roots = typeArg ? [typeArg as HexType] : HEX_TYPES;
for (const T of roots) {
  const g = new PieceGraph(T);
  const pieces: string[] = [];
  const grow = (t: HexType, path: number[]): void => {
    if (path.length === depth) { pieces.push(path.join('.')); return; }
    for (let s = 0; s < 8; s++) { const c = childType(t, s); if (c) grow(c, [...path, s]); }
  };
  grow(T, []);
  const ball = (id: string, r: number, strict = true): Map<string, number> | null => {
    const d = new Map([[id, 0]]);
    const q = [id];
    for (let k = 0; k < q.length; k++) {
      const x = q[k];
      if (d.get(x)! >= r) continue;
      for (const n of g.neighbours(x)) {
        if (!n) { if (strict) return null; continue; }
        if (!d.has(n.id)) { d.set(n.id, d.get(x)! + 1); q.push(n.id); }
      }
    }
    return d;
  };
  const up = (id: string) => id.split('.').slice(0, -2).join('.');
  const hist = new Map<number, number>();
  let inside = 0;
  for (const x of pieces) {
    const b = ball(x, R);
    if (!b) continue;
    inside++;
    const Y = up(x);
    const targets = new Set([...b.keys()].map(up));
    // distance from Y among the pieces two levels up
    const bd = ball(Y, 6, false);
    if (!bd) continue;
    let worst = 0;
    for (const t of targets) worst = Math.max(worst, bd.get(t) ?? 99);
    hist.set(worst, (hist.get(worst) ?? 0) + 1);
  }
  console.log(`${T}: pieces ${pieces.length}, with their ${R}-ball inside ${inside}; farthest ancestor from Y: ${[...hist].sort((a, b) => a[0] - b[0]).map(([k, v]) => `${k}: ${v}`).join(', ')}`);
}
