/**
 * The machine test on residual graphs whose answer is known: the unfolding
 * of a two-state machine settles at two states; a graph whose residuals
 * count their distance to a marker never settles.
 */
import { describe, expect, it } from 'vitest';
import { learnMachine, type ResidualNode } from '../machineClasses';

/** Unfold a machine (state -> transitions to states) from every state to depth K, residuals deduplicated by (level, state). */
function unfold(machine: Record<string, [number, number, string][]>, K: number): ResidualNode[] {
  const res: ResidualNode[] = [];
  const at = new Map<string, number>();
  for (let m = 1; m <= K; m++) {
    for (const [q, moves] of Object.entries(machine)) {
      at.set(`${m}/${q}`, res.length);
      res.push({ m, from: 'A.0', to: 'A.1', hash: q, next: m === 1 ? [] : moves.map(([a, b, t]) => [a, b, at.get(`${m - 1}/${t}`)!] as const) });
    }
  }
  return res;
}

describe('learnMachine', () => {
  it('finds the two states of a two-state machine', () => {
    const res = unfold({ p: [[0, 0, 'p'], [1, 2, 'q']], q: [[0, 1, 'p']] }, 9);
    const m = learnMachine(res, 2, 4);
    expect(m.settledAt).not.toBeNull();
    expect(m.states).toBe(2);
  });

  it('does not settle when residuals count levels to a marker', () => {
    // R(m, k): k levels above the residual that switches digits; each k is its own class.
    const res: ResidualNode[] = [];
    const at = new Map<string, number>();
    const K = 10;
    for (let m = 1; m <= K; m++) {
      for (let k = 0; k < m; k++) {
        at.set(`${m}/${k}`, res.length);
        const next: [number, number, number][] = m === 1 ? [] : k === 0 ? [[1, 1, at.get(`${m - 1}/0`)!]] : [[0, 0, at.get(`${m - 1}/${k - 1}`)!]];
        res.push({ m, from: 'A.0', to: 'A.0', hash: 'x', next });
      }
    }
    const m = learnMachine(res, 1, 6);
    expect(m.settledAt).toBeNull();
    // the classes grow with the depth read
    expect(m.rows.map((r) => r.refined)).toEqual([...m.rows.map((r) => r.refined)].sort((a, b) => a - b));
    expect(m.rows[m.rows.length - 1].refined).toBeGreaterThan(m.rows[0].refined);
  });
});
