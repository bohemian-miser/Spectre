/**
 * Is a combination's routing a finite machine on crossing addresses?
 *
 * A crossing on edge j of a level-K supertile has an address: the piece of
 * the edge substitution it lies in, the piece of that piece, and so on down
 * to level 1 (`circuit-classes/edge-machine.ts`). For two pieces u, v at
 * level m that some strand joins, the residual is the partial map the
 * strands make from u's crossings to v's; its transitions are the residuals
 * of the sub-piece pairs one level down, labelled by the two sub-piece
 * digits. The routing at every level is a finite machine exactly when the
 * residuals fall into finitely many classes under "same edge types, same
 * labelled transitions into the same classes" (Myhill-Nerode). This module
 * measures that on a finite build.
 *
 * Depth-d signatures: sig_0 is the pair of edge types (and, for a level-1
 * residual, the map itself); sig_(d+1) adds the labelled transitions to the
 * children's sig_d. A residual at level m read to depth d with m - d >= m0
 * never sees a level below m0, so levels below m0 (where the routing has
 * not settled) cannot split it. The machine read off the build has settled
 * at depth d when one more step of refinement splits no class among the
 * residuals it can be applied to: then the classes, with their transitions,
 * are a finite machine consistent with every residual of the build from
 * level m0 up. That is evidence, not proof: a class could still split at a
 * depth the build does not reach.
 */

/** A residual of the residual graph (`residualGraph` in `circuit-classes/edge-machine.ts`). */
export interface ResidualNode {
  readonly m: number;
  readonly from: string;
  readonly to: string;
  readonly hash: string;
  /** Input digit, output digit, index of the residual one level down. */
  readonly next: readonly (readonly [number, number, number])[];
}

/** Integer signatures sig_0 .. sig_maxDepth of every residual (equal ids, equal signatures). */
export function signatures(res: readonly ResidualNode[], maxDepth: number): Int32Array[] {
  const ids = new Map<string, number>();
  const intern = (s: string): number => {
    let v = ids.get(s);
    if (v === undefined) ids.set(s, (v = ids.size));
    return v;
  };
  const base = res.map((r) => (r.m === 1 ? `${r.from}>${r.to}|${r.hash}` : `${r.from}>${r.to}`));
  const out: Int32Array[] = [Int32Array.from(base, intern)];
  for (let d = 1; d <= maxDepth; d++) {
    const prev = out[d - 1];
    out.push(Int32Array.from(res, (r, i) => intern(`${d}#${base[i]}#${r.next.map(([a, b, c]) => `${a},${b},${prev[c]}`).join(';')}`)));
  }
  return out;
}

export interface MachineRow {
  /** Refinement depth. */
  readonly d: number;
  /** Residuals at levels m with m - (d + 1) >= m0: both sig_d and sig_(d+1) see only levels m0 and up. */
  readonly eligible: number;
  readonly classes: number;
  readonly refined: number;
  /** Classes by sig_(d+1) at each level m of the eligible residuals. */
  readonly perLevel: Readonly<Record<number, number>>;
}

export interface Machine {
  readonly m0: number;
  readonly rows: readonly MachineRow[];
  /** The least depth at which refining once more splits nothing, and stays so at the next depth checked; null if none within the build. */
  readonly settledAt: number | null;
  /** Its number of classes (states), or null. */
  readonly states: number | null;
}

/**
 * The machine read off a residual graph, ignoring every level below m0 and
 * every level above `top` (the top levels of a build are its supertiles'
 * own edges, with little context above them). A depth is only checked while
 * its residuals span two levels or more.
 */
export function learnMachine(res: readonly ResidualNode[], m0: number, maxDepth: number, top = Infinity): Machine {
  const sigs = signatures(res, maxDepth + 1);
  const rows: MachineRow[] = [];
  for (let d = 0; d <= maxDepth; d++) {
    const E: number[] = [];
    for (let i = 0; i < res.length; i++) if (res[i].m - (d + 1) >= m0 && res[i].m <= top) E.push(i);
    if (new Set(E.map((i) => res[i].m)).size < 2) break;
    const a = new Set(E.map((i) => sigs[d][i]));
    const b = new Set(E.map((i) => sigs[d + 1][i]));
    const perLevel: Record<number, number> = {};
    const byLevel = new Map<number, Set<number>>();
    for (const i of E) (byLevel.get(res[i].m) ?? byLevel.set(res[i].m, new Set()).get(res[i].m)!).add(sigs[d + 1][i]);
    for (const [m, s] of [...byLevel].sort((x, y) => x[0] - y[0])) perLevel[m] = s.size;
    rows.push({ d, eligible: E.length, classes: a.size, refined: b.size, perLevel });
  }
  let settledAt: number | null = null;
  for (let k = 0; k + 1 < rows.length; k++) {
    if (rows[k].classes === rows[k].refined && rows[k + 1].classes === rows[k + 1].refined) {
      settledAt = rows[k].d;
      break;
    }
  }
  return { m0, rows, settledAt, states: settledAt === null ? null : rows.find((r) => r.d === settledAt)!.classes };
}
