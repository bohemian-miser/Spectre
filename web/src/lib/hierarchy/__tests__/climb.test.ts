import { describe, expect, it } from 'vitest';
import { HEX_TYPES, childType, type HexType } from '../../../core';
import { chainFrom, chainNode, parentsOf as addressParents, type Link as ChainLink } from '../../../pages/metaExplorer/address';
import { strandId } from '../../../pages/metaExplorer/strandId';
import { Unfolder } from '../../../pages/harmonicProof/unfold';
import { run } from '../../../pages/period/period';
import { Borders } from '../borders';
import { circuitPieces, down, linesOf, lowOf, parentsOf, slotsOf, up, type Link } from '../climb';

/** Combinations and the levels checked: the borders of 023468 grow with the level, those of 128 do not. */
const WORLDS: readonly { rule: number[]; combo: string; top: number }[] = [
  { rule: [0, 2, 3, 4, 6, 8], combo: '110000001', top: 2 },
  { rule: [0, 2, 3, 4, 6, 8], combo: '140000001', top: 2 },
  { rule: [0, 2, 3, 4, 6, 8], combo: '020000000', top: 2 },
  { rule: [1, 2, 8], combo: '010100000', top: 5 },
  { rule: [1, 5], combo: '000000000', top: 2 },
];

/** A chain whose level-`level` supertile is a `type` sitting in `link`: down from it by the first slot each time to a tile, then those links back up. */
function chainThrough(type: HexType, level: number, link: Link) {
  const below: ChainLink[] = [];
  let t = type;
  for (let l = level; l > 0; l--) {
    const k = slotsOf(t)[0];
    below.unshift({ slot: k.slot, parent: t });
    t = k.type;
  }
  return chainFrom(t, (i) => (i < level ? below[i] : link));
}

describe('slots and parents', () => {
  it('a type\'s slots are its substitution rule, and its parents are where it occurs', () => {
    for (const T of HEX_TYPES) {
      const slots = slotsOf(T);
      expect(slots.length).toBe(T === 'Gamma' ? 7 : 8);
      for (const { slot, type } of slots) expect(childType(T, slot)).toBe(type);
      expect(parentsOf(T)).toEqual(addressParents(T));
      for (const { slot, parent } of parentsOf(T)) expect(childType(parent, slot)).toBe(T);
    }
    // every slot of every type is some type's parent link
    expect(HEX_TYPES.reduce((a, T) => a + parentsOf(T).length, 0)).toBe(7 + 8 * 8);
  });
});

describe.each(WORLDS)('rule $rule, combination $combo', ({ rule, combo, top }) => {
  const borders = new Borders(rule, combo);
  const unfold = new Unfolder(run(rule, [...combo].map(Number), top + 1).states);

  it('up agrees with a walk through the parent (Unfolder.lift) and with strandId, for every line and every link', () => {
    let lines = 0, closed = 0;
    for (let L = 0; L <= top; L++) for (const T of HEX_TYPES) for (const link of parentsOf(T)) {
      const chain = chainThrough(T, L, link);
      const circuits = unfold.circuits(L + 1, link.parent);
      for (const low of linesOf(borders, L, T)) {
        const mate = borders.state(L)[T].mate[low];
        const u = up(borders, L, T, low, link);
        expect(up(borders, L, T, mate, link)).toEqual(u);
        const lift = unfold.lift(L + 1, link.parent, link.slot, low, mate);
        const id = strandId(chain, borders, L, chainNode(chain, L), low, 1);
        if (u.closes) {
          closed++;
          expect(lift.closed).toBe(true);
          expect(id).toMatchObject({ closed: true, level: L + 1, type: link.parent, circuit: u.circuit });
          // the circuit named is the one the walk went round
          const passes = lift.closed ? lift.passes : [];
          expect(circuits[u.circuit].some(([s, e, x]) => s === link.slot && ((e === low && x === mate) || (e === mate && x === low)))).toBe(true);
          expect(passes.length).toBe(circuits[u.circuit].length);
        } else {
          lines++;
          expect(lift.closed).toBe(false);
          if (!lift.closed) expect(Math.min(lift.enter, lift.exit)).toBe(u.low);
          expect(id).toMatchObject({ closed: false, level: L + 1, pos: u.low });
          expect(lowOf(borders, L + 1, link.parent, u.low)).toBe(u.low);
        }
      }
    }
    expect(lines).toBeGreaterThan(0);
    // known: rule 128 with this combination has no circuits at all; the others here have some by level 2
    if (rule.join('') === '128') expect(closed).toBe(0);
    if (combo === '020000000' || rule.join('') === '15') expect(closed).toBeGreaterThan(0);
  });

  it('down gives the child passes of the parent\'s line (Unfolder.childPasses), from either end, and each climbs back up to it', () => {
    for (let L = 0; L <= top; L++) for (const P of HEX_TYPES) {
      const mate = borders.state(L + 1)[P].mate;
      for (let pos = 0; pos < mate.length; pos++) {
        const pieces = down(borders, L, P, pos);
        expect(pieces.map((x) => [x.slot, x.p, x.q])).toEqual(unfold.childPasses(L + 1, P, pos));
        for (const x of pieces) {
          expect(x.type).toBe(childType(P, x.slot));
          expect(up(borders, L, x.type, x.p, { slot: x.slot, parent: P })).toEqual({ closes: false, type: P, low: Math.min(pos, mate[pos]), hops: [] });
        }
      }
    }
  });

  it('a circuit\'s pieces are the Unfolder\'s, and each climbs to that circuit', () => {
    for (let L = 0; L <= top; L++) for (const P of HEX_TYPES) {
      const circuits = unfold.circuits(L + 1, P);
      expect(borders.composition(L, P).circuits.length).toBe(circuits.length);
      circuits.forEach((c, i) => {
        const pieces = circuitPieces(borders, L, P, i);
        expect(pieces.map((x) => [x.slot, x.p, x.q])).toEqual(c);
        for (const x of pieces) expect(up(borders, L, x.type, x.q, { slot: x.slot, parent: P })).toEqual({ closes: true, type: P, circuit: i, hops: [] });
      });
    }
  });
});

describe('up refuses a link the type is not in', () => {
  it('throws', () => {
    const borders = new Borders([1, 2, 8], '010100000');
    const wrong = HEX_TYPES.flatMap((parent) => [0, 1, 2, 3, 4, 5, 6, 7].map((slot) => ({ slot, parent }))).find((l) => childType(l.parent, l.slot) !== 'Gamma')!;
    expect(() => up(borders, 0, 'Gamma', 0, wrong)).toThrow();
  });
});
