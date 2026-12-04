import { describe, expect, it } from 'vitest';
import { addressFromId, edgeParts, idOf, HEX_TYPES, type StrandState } from '../../../core';
import { circuitAt, findCircuits } from '../../repeats/circuit';
import { childOf, chosen, follows, lift, linksRound, strandFrom, strandsOver, surrounded, walkerOf } from '../lift';
import { ringForm } from '../template';

const RULE = [0, 2, 3, 4, 6, 8];
const walker = walkerOf(RULE, '140000001');

function circuitOf(level: number, length: number, w = walker): readonly StrandState[] {
  const [hit] = findCircuits({ subset: RULE, combo: w.combo, level, length });
  return strandFrom(w, { address: addressFromId(hit.root, hit.id), entry: hit.entry }, length + 1)!.states;
}

/** The lengths of `lifts` lifts, one on the other. */
function chain(circuit: readonly StrandState[], lifts: number, cap: number): number[] {
  const out: number[] = [];
  let cur = circuit;
  for (let k = 0; k < lifts; k++) {
    const up = lift(walker, cur, cap)!;
    out.push(up.length);
    cur = strandFrom(walker, up.start, cap)!.states;
  }
  return out;
}

describe('strandFrom', () => {
  it('reads the ring the Repeats page draws', () => {
    const [hit] = findCircuits({ subset: RULE, combo: '140000001', level: 4, length: 303 });
    const s = strandFrom(walker, { address: addressFromId(hit.root, hit.id), entry: hit.entry }, 1000)!;
    expect(s.end).toBe('circuit');
    expect(ringForm(s.word)).toBe(ringForm(circuitAt(RULE, '140000001', hit).word));
  });

  it('stops at the cap, at the edge of the root, and on an edge no strand crosses', () => {
    const [first] = circuitOf(3, 60);
    expect(strandFrom(walker, first, 10)).toMatchObject({ end: 'cap', word: expect.stringMatching(/^[LSR]{10}$/) });
    expect(strandFrom(walker, { address: addressFromId('Psi', '0'), entry: 4 }, 1000)!.end).toBe('open');
    // a Psi has crossings on edges 4 and 5 alone
    expect(strandFrom(walker, { address: addressFromId('Psi', '0'), entry: 0 }, 1000)).toBeNull();
  });
});

describe('childOf', () => {
  it('adds a link at the leaf end', () => {
    const a = addressFromId('Gamma', '0.6');
    expect(a.leaf).toBe('Phi');
    const c = childOf(a, 0)!;
    expect(idOf(c)).toBe('0.6.0');
    expect(c).toEqual(addressFromId('Gamma', '0.6.0'));
    // slot 2 of a Gamma is empty
    expect(childOf(addressFromId('Delta', '7'), 2)).toBeNull();
  });
});

describe('lift', () => {
  it('gives 57, 447, 3,090, 21,705', () => {
    expect(chain(circuitOf(5, 57), 3, 30000)).toEqual([447, 3090, 21705]);
  });

  it('gives 60, 303, 2,079, 14,679', () => {
    expect(chain(circuitOf(3, 60), 3, 30000)).toEqual([303, 2079, 14679]);
  });

  it('gives the circuit sampling finds', () => {
    const up = lift(walker, circuitOf(3, 60), 5000)!;
    const [hit] = findCircuits({ subset: RULE, combo: '140000001', level: 4, length: 303 });
    expect(ringForm(up.word)).toBe(ringForm(circuitAt(RULE, '140000001', hit).word));
  });

  it('is the same from the root set inside larger supertiles', () => {
    const c = circuitOf(3, 60);
    expect(ringForm(lift(walker, surrounded(c), 5000)!.word)).toBe(ringForm(lift(walker, c, 5000)!.word));
  });

  it('two levels up is the lift of the lift', () => {
    const c = circuitOf(3, 60);
    expect(lift(walker, c, 5000, 2)!.length).toBe(2079);
  });

  it('finds nothing that follows the 69 of 120000001 one level up, and the 5,181 two levels up', () => {
    const w = walkerOf(RULE, '120000001');
    const c = surrounded(circuitOf(5, 69, w));
    expect(lift(w, c, 30000)).toBeNull();
    // one level up the 23,988 is over 42 of its 54 tiles, with a fiftieth of its own tiles under them
    const over = strandsOver(w, c, { cap: 30000 }).strands.find((s) => s.length === 23988)!;
    expect(over).toMatchObject({ end: 'circuit', tiles: 42 });
    expect(over.inside / over.length).toBeLessThan(0.05);
    expect(chosen(strandsOver(w, c, { cap: 30000 }).strands)!.length).toBeLessThan(600);
    expect(lift(w, c, 30000, 2)).toMatchObject({ length: 5181, tiles: 45 });
  });
});

describe('strandsOver', () => {
  const c = circuitOf(5, 57);
  const r = strandsOver(walker, c, { cap: 5000 });

  it('counts every (child, edge) once', () => {
    let pairs = 0;
    for (const address of new Map(c.map((st) => [idOf(st.address), st.address])).values()) {
      for (let slot = 0; slot < 8; slot++) {
        const child = childOf(address, slot);
        if (child) pairs += walker.exits[child.leaf].filter((x) => x >= 0).length;
      }
    }
    expect(r.complete).toBe(true);
    expect(r.strands.reduce((a, s) => a + s.starts, 0)).toBe(pairs);
  });

  it('finds the 447 on every tile of the 57, and smaller circuits and strands that do not close beside it', () => {
    // the 57 passes through 15 of its 42 tiles twice
    expect(r.tiles).toBe(42);
    const best = chosen(r.strands)!;
    expect(best).toMatchObject({ length: 447, tiles: 42, starts: 684, inside: 342 });
    expect(r.strands.filter((s) => s.end === 'circuit').map((s) => s.length).sort((a, b) => a - b)).toEqual([57, 60, 60, 60, 447]);
    expect(r.strands.some((s) => s.end !== 'circuit')).toBe(true);
  });

  it('with `followers`, follows no strand further than the choices of where to start', () => {
    const tight = strandsOver(walker, c, { cap: 5000, followers: true });
    expect(tight.pairs).toBe(1158);
    expect(Math.max(...tight.strands.map((s) => s.length))).toBeLessThanOrEqual(tight.pairs);
    expect(chosen(tight.strands)).toMatchObject({ length: 447, tiles: 42 });
  });

  it('with `first`, stops at the follower', () => {
    const part = strandsOver(walker, c, { cap: 5000, first: true });
    expect(part.complete).toBe(false);
    const last = part.strands[part.strands.length - 1];
    expect(follows(last, part.tiles, c.length)).toBe(true);
    expect(last.length).toBe(447);
  });

  it('stops starting strands when the budget is spent', () => {
    const part = strandsOver(walker, c, { cap: 5000, budget: 10 });
    expect(part.complete).toBe(false);
    expect(part.strands.length).toBeLessThan(r.strands.length);
  });
});

describe('linksRound', () => {
  it('leaves no edge of the root on the top boundary', () => {
    for (const root of HEX_TYPES) {
      const links = linksRound(root);
      let edges = new Set([0, 1, 2, 3, 4, 5]);
      for (const { slot, parent } of links) {
        edges = new Set([0, 1, 2, 3, 4, 5].filter((j) => edgeParts(parent, j).some((p) => p.s === slot && edges.has(p.e))));
      }
      expect(edges.size).toBe(0);
    }
  });
});
