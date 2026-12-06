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

/** One state of a machine read off residuals: its edge types and its moves, input digit, output digit, next state. */
export interface MachineState {
  readonly id: number;
  readonly from: string;
  readonly to: string;
  readonly moves: readonly (readonly [number, number, number])[];
  /** The levels at which residuals of this class were seen. */
  readonly levels: readonly number[];
  readonly residuals: number;
}

export interface ClosedMachine {
  readonly m0: number;
  readonly d: number;
  /** States: the depth-d classes of the residuals whose depth-(d + 1) signature reaches no level below m0. */
  readonly states: readonly MachineState[];
  /** Residuals whose depth-(d + 1) signature splits their depth-d class: a nondeterministic move. Zero for a machine. */
  readonly splits: number;
  /** Classes reached by a move that have no row of their own (seen only too near m0 to have one). Zero for a closed machine. */
  readonly open: number;
  /** Per residual index, its state, or -1 if it has none. */
  readonly stateOf: Int32Array;
}

/**
 * The machine of depth-d classes, ignoring levels below m0. A residual r at
 * level m gets a row when m - (d + 1) >= m0: its depth-d class, with moves
 * to its children's depth-d classes. The rows are a deterministic machine
 * when every class has one row (`splits` 0), and a closed one when every
 * class a move reaches has a row (`open` 0). Both are checks on a finite
 * build, not proofs for every level.
 */
export function closedMachine(res: readonly ResidualNode[], m0: number, d: number, sigs = signatures(res, d + 1)): ClosedMachine {
  const rowOf = new Map<number, { key: string; from: string; to: string; moves: [number, number, number][]; levels: Set<number>; n: number }>();
  let splits = 0;
  const stateIdx = new Map<number, number>();
  for (let i = 0; i < res.length; i++) {
    const r = res[i];
    if (r.m - (d + 1) < m0) continue;
    const cls = sigs[d][i];
    const moves = r.next.map(([a, b, c]) => [a, b, sigs[d][c]] as [number, number, number]).sort((x, y) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2]);
    const key = JSON.stringify(moves);
    const have = rowOf.get(cls);
    if (!have) rowOf.set(cls, { key, from: r.from, to: r.to, moves, levels: new Set([r.m]), n: 1 });
    else {
      if (have.key !== key) splits++;
      have.levels.add(r.m);
      have.n++;
    }
  }
  [...rowOf.keys()].forEach((cls, k) => stateIdx.set(cls, k));
  let open = 0;
  const openSet = new Set<number>();
  for (const row of rowOf.values()) for (const [, , c] of row.moves) if (!rowOf.has(c) && !openSet.has(c)) { openSet.add(c); open++; }
  const states: MachineState[] = [...rowOf.entries()].map(([cls, row]) => ({
    id: stateIdx.get(cls)!,
    from: row.from,
    to: row.to,
    moves: row.moves.map(([a, b, c]) => [a, b, stateIdx.get(c) ?? -1] as const),
    levels: [...row.levels].sort((x, y) => x - y),
    residuals: row.n,
  }));
  const stateOf = new Int32Array(res.length).fill(-1);
  for (let i = 0; i < res.length; i++) if (res[i].m - d >= m0) stateOf[i] = stateIdx.get(sigs[d][i]) ?? -1;
  return { m0, d, states, splits, open, stateOf };
}
