import { describe, expect, it } from 'vitest';
import { HEX_TYPES, type HexType } from '../../../core';
import { chainFrom, chainNode, childOf, seededChain, type Chain } from '../../../pages/metaExplorer/address';
import { LINE_COMBO, LINE_RULE, lineChain } from '../../../pages/metaExplorer/line';
import { strandId } from '../../../pages/metaExplorer/strandId';
import { Borders } from '../borders';
import { circuitPieces, down, linesOf, parentsOf, slotsOf, up, type Link } from '../climb';
import { Climb, lineKey } from '../graph';

const chainMode = (chain: Chain, from: number) => ({ kind: 'chain' as const, at: (i: number) => chain.linkAt(from + i) });

describe('the infinite line, rule 128 · 010100000', () => {
  const chains: [string, () => Chain][] = [
    ['the chain that repeats every two levels', lineChain],
    ['a seeded chain', () => seededChain('Delta', 2026)],
  ];
  it.each(chains)('climbed along %s, it never closes up to level 9, and strandId agrees', (_name, make) => {
    const chain = make();
    const borders = new Borders(LINE_RULE, LINE_COMBO);
    const tile = chain.typeAt(0);
    const lows = linesOf(borders, 0, tile);
    expect(lows.length).toBeGreaterThan(0);
    for (const low of lows) {
      const climb = new Climb(borders, { level: 0, type: tile, low }, chainMode(chain, 0)).climbTo(9);
      expect(climb.top).toBe(9);
      expect(climb.done).toBe(false);
      for (const l of climb.levels) {
        expect(l.closes.size).toBe(0);
        expect(l.lines.size).toBe(1);
        const [only] = l.lines.values();
        expect(only.type).toBe(chain.typeAt(l.level));
        expect(only.paths).toBe(1n);
      }
      const id = strandId(chain, borders, 0, chainNode(chain, 0), low, 9);
      expect(id.closed).toBe(false);
      const [last] = climb.levels[9].lines.values();
      expect(id).toMatchObject({ level: 9, pos: last.low });
    }
  });

  it('with every parent at every level nothing closes either, and the paths multiply by the links', () => {
    const borders = new Borders(LINE_RULE, LINE_COMBO);
    for (const T of HEX_TYPES) {
      const climb = new Climb(borders, { level: 0, type: T, low: linesOf(borders, 0, T)[0] }, { kind: 'all' }).climbTo(6);
      for (const l of climb.levels) {
        expect(l.closes.size).toBe(0);
        // every path is still on some line: the paths into a level are the paths below times the links each type has
        const total = [...l.lines.values()].reduce((a, r) => a + r.paths, 0n);
        if (l.level > 0) {
          const below = climb.levels[l.level - 1];
          expect(total).toBe([...below.lines.values()].reduce((a, r) => a + r.paths * BigInt(parentsOf(r.type).length), 0n));
        }
      }
    }
  });
});

/** Down from a circuit's first piece to a tile, by the first piece each time: the tile's type, its line, and the links back up. */
function tileUnder(borders: Borders, level: number, parent: HexType, circuit: number): { tile: HexType; low: number; links: Link[] } {
  const first = circuitPieces(borders, level, parent, circuit)[0];
  const links: Link[] = [{ slot: first.slot, parent }];
  let x = first;
  for (let l = level - 1; l >= 0; l--) {
    const below = down(borders, l, x.type, x.p)[0];
    links.unshift({ slot: below.slot, parent: x.type });
    x = below;
  }
  return { tile: x.type, low: Math.min(x.p, x.q), links };
}

describe('023468 · 110000001: a circuit closes where it should', () => {
  const borders = new Borders([0, 2, 3, 4, 6, 8], '110000001');

  it('a tile under each level-4 circuit, climbed along its own ancestors, closes at level 4 in that circuit and nowhere lower', () => {
    // this combination's first circuits close inside level-4 supertiles (the Meta Explorer's follow tests)
    for (let L = 0; L < 3; L++) expect(Object.values(borders.circuits(L)).every((n) => n === 0)).toBe(true);
    let checked = 0;
    for (const P of HEX_TYPES) {
      const n = borders.composition(3, P).circuits.length;
      for (let c = 0; c < n; c++) {
        const { tile, low, links } = tileUnder(borders, 3, P, c);
        const climb = new Climb(borders, { level: 0, type: tile, low }, { kind: 'chain', at: (i) => links[i] }).climbTo(20);
        expect(climb.done).toBe(true);
        expect(climb.top).toBe(4);
        for (let l = 1; l < 4; l++) expect(climb.levels[l].closes.size).toBe(0);
        expect([...climb.levels[4].closes.keys()]).toEqual([`${P}|${c}`]);
        const chain = chainFrom(tile, (i) => links[i]);
        expect(strandId(chain, borders, 0, chainNode(chain, 0), low, 4)).toMatchObject({ closed: true, level: 4, type: P, circuit: c });
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('along the Meta Explorer\'s seeded chain, every line of the children of its level-4 and level-5 supertiles closes where strandId says', () => {
    const chain = seededChain('Delta', 7);
    let closed = 0;
    for (const top of [4, 5]) {
      const P = chain.typeAt(top);
      for (const { slot, type } of slotsOf(P)) {
        const node = childOf(chain, top, chainNode(chain, top), slot)!;
        const mode = { kind: 'chain' as const, at: (i: number): Link => (i === 0 ? { slot, parent: P } : chain.linkAt(top - 1 + i)) };
        for (const low of linesOf(borders, top - 1, type)) {
          const climb = new Climb(borders, { level: top - 1, type, low }, mode).climbTo(6);
          const id = strandId(chain, borders, top - 1, node, low, 7 - top);
          if (id.closed) {
            closed++;
            expect(climb.done).toBe(true);
            expect(climb.top).toBe(id.level);
            expect([...climb.levels[climb.levels.length - 1].closes.keys()]).toEqual([`${id.type}|${id.circuit}`]);
          } else {
            expect(climb.top).toBe(6);
            expect(climb.done).toBe(false);
            const [last] = climb.levels[climb.levels.length - 1].lines.values();
            expect(last.low).toBe(id.pos);
          }
        }
      }
    }
    expect(closed).toBeGreaterThan(0);
  });
});

describe('every parent: the graph against every chain of links, one by one', () => {
  const borders = new Borders([0, 2, 3, 4, 6, 8], '020000000');
  const DEPTH = 3;

  it.each(HEX_TYPES.map((T) => [T]))('from the first line of a %s tile, three levels up', (T) => {
    const low = linesOf(borders, 0, T)[0];
    const climb = new Climb(borders, { level: 0, type: T, low }, { kind: 'all' }).climbTo(DEPTH);
    // every chain of links, climbed by `up` alone
    const seen = new Map<string, string[]>();
    const walk = (level: number, type: HexType, at: number, links: Link[]): void => {
      if (level === DEPTH) return;
      for (const link of parentsOf(type)) {
        const u = up(borders, level, type, at, link);
        const path = [...links, link];
        const key = `${level + 1}|${u.closes ? 'closes' : 'line'}|${link.parent}|${u.closes ? u.circuit : u.low}`;
        const list = seen.get(key) ?? [];
        list.push(path.map((x) => `${x.parent}${x.slot}`).join(' '));
        seen.set(key, list);
        if (!u.closes) walk(level + 1, link.parent, u.low, path);
      }
    };
    walk(0, T, low, []);
    const fromGraph = new Map<string, string[]>();
    for (const l of climb.levels.slice(1)) {
      for (const [kind, map] of [['line', l.lines], ['closes', l.closes]] as const) {
        for (const [key, r] of map) {
          const list: string[] = [];
          for (let i = 0n; i < r.paths; i++) {
            const p = climb.path(l.level, key, i, kind === 'closes');
            expect(p.lines).toHaveLength(l.level);
            expect(p.lines[0]).toEqual({ level: 0, type: T, low });
            list.push(p.steps.map(({ link: x }) => `${x.parent}${x.slot}`).join(' '));
          }
          fromGraph.set(`${l.level}|${kind}|${key}`, list);
        }
      }
    }
    expect(new Set(fromGraph.keys())).toEqual(new Set(seen.keys()));
    for (const [key, list] of seen) expect([...fromGraph.get(key)!].sort()).toEqual([...list].sort());
    expect(() => climb.path(1, lineKey({ type: T, low: -1 }), 0n)).toThrow();
  });
});

describe('whole paths by what they end in', () => {
  const borders = new Borders([0, 2, 3, 4, 6, 8], '110000001');
  const start = { level: 0, type: 'Delta' as HexType, low: linesOf(borders, 0, 'Delta')[0] };
  const climb = new Climb(borders, start, { kind: 'all' }).climbTo(3);
  const key0 = lineKey(start);

  it('every way on from the start ends in a closing or a top line, and wholePath walks each once', () => {
    const all = climb.onward('all'), closes = climb.onward('closes'), open = climb.onward('open');
    const n = all.get(0)!.get(key0)!;
    expect(closes.get(0)!.get(key0)! + open.get(0)!.get(key0)!).toBe(n);
    // the ends counted directly: each closing's paths, and each top line's
    let closings = 0n;
    for (const l of climb.levels) for (const r of l.closes.values()) closings += r.paths;
    let tops = 0n;
    for (const r of climb.levels[climb.levels.length - 1].lines.values()) tops += r.paths;
    expect(closes.get(0)!.get(key0)).toBe(closings);
    expect(open.get(0)!.get(key0)).toBe(tops);
    const seen = new Set<string>();
    for (let i = 0n; i < closes.get(0)!.get(key0)!; i++) {
      const p = climb.wholePath(0, key0, i, false, 'closes', closes);
      expect(p.end.closes).toBe(true);
      expect(p.steps.length).toBe(p.end.level - start.level);
      seen.add(p.steps.map(({ link: x }) => `${x.slot}${x.parent}`).join(' '));
    }
    expect(BigInt(seen.size)).toBe(closings);
  });

  it('a whole path through a line passes it, and its links climb from line to line', () => {
    const open = climb.onward('open');
    const [k, r] = [...climb.levels[1].lines.entries()].find(([key]) => open.get(1)!.get(key)! > 0n)!;
    const ways = r.paths * open.get(1)!.get(k)!;
    for (let i = 0n; i < ways; i++) {
      const p = climb.wholePath(1, k, i, false, 'open', open);
      expect(p.end.closes).toBe(false);
      expect(p.end.level).toBe(climb.top);
      expect(lineKey(p.lines[1])).toBe(k);
      const lines = [...p.lines, { level: p.end.level, type: p.end.type, low: p.end.index }];
      for (let j = 0; j + 1 < lines.length; j++) {
        const u = up(borders, lines[j].level, lines[j].type, lines[j].low, p.steps[j].link);
        expect(u.closes).toBe(false);
        if (!u.closes) expect(u.low).toBe(lines[j + 1].low);
      }
    }
  });
});
