import { describe, expect, it } from 'vitest';
import { HEX_TYPES } from '../../../core';
import { linesOf, parentsOf } from '../../../lib/hierarchy/climb';
import { chainOf } from '../../metaExplorer/address';
import { MetaEngine } from '../../metaExplorer/view/engine';
import { Follower } from '../../metaExplorer/view/followEngine';
import { ClimbModel, chainLinks, columnOf, pathPlace } from '../model';

describe('Climb page model', () => {
  const model = new ClimbModel([0, 2, 3, 4, 6, 8], '110000001');

  it('each level\'s metatiles list every line once, by its lower end, with the ends\' sides and crossings', () => {
    for (let level = 0; level <= 2; level++) {
      const tiles = model.tiles(level);
      expect(tiles.map((t) => t.type)).toEqual(HEX_TYPES);
      for (const t of tiles) {
        expect(t.lows).toEqual(linesOf(model.borders, level, t.type));
        expect(t.lines.length).toBe(4 * t.lows.length);
        const b = model.borders.state(level)[t.type];
        expect(t.perEdge).toEqual(b.perEdge);
        t.lows.forEach((low, i) => {
          const e = model.borders.end(level, t.type, low), f = model.borders.end(level, t.type, b.mate[low]);
          expect(t.lines.slice(4 * i, 4 * i + 4)).toEqual([e.j, e.i, f.j, f.i]);
        });
      }
    }
  });

  it('a seeded chain\'s links are links the types have, and the same seed gives the same links', () => {
    const a = chainLinks('Pi', 5), b = chainLinks('Pi', 5);
    let type = 'Pi' as (typeof HEX_TYPES)[number];
    for (let i = 0; i < 12; i++) {
      expect(a(i)).toEqual(b(i));
      expect(parentsOf(type)).toContainEqual(a(i));
      type = a(i).parent;
    }
  });

  it('a column carries every line and closing of its level with its path count', () => {
    const climb = model.climb({ level: 0, type: 'Delta', low: linesOf(model.borders, 0, 'Delta')[0] }, { kind: 'all' }).climbTo(2);
    const col = columnOf(climb.levels[2]);
    expect(col.lines.length).toBe(climb.levels[2].lines.size);
    for (const x of col.lines) expect(BigInt(x.paths)).toBe(climb.paths(2, `${x.type}|${x.low}`));
  });

  it('a path\'s place: the chain runs through the path\'s links, and the lit line is the end\'s, with the start marked', () => {
    for (const pick of [{ kind: 'all' }, { kind: 'seed', seed: 3 }] as const) {
      const start = { level: 1, type: 'Psi' as const, low: linesOf(model.borders, 1, 'Psi')[0] };
      const climb = model.climb(start, pick).climbTo(4);
      const [key, reached] = [...climb.levels.find((l) => l.level === 3)!.lines.entries()][0];
      const p = climb.path(3, key, 0n);
      const steps = p.lines.map((line, i) => ({ line, link: p.links[i] }));
      const { place, line } = pathPlace(start, steps, { level: 3, closes: false, index: reached.low }, pick, 1);
      const chain = chainOf(place.chain);
      expect(chain.typeAt(1)).toBe('Psi');
      steps.forEach((s, i) => expect(chain.linkAt(1 + i)).toEqual(s.link));
      expect(chain.typeAt(3)).toBe(reached.type);
      expect(place.focus).toEqual({ level: 1, low: start.low, open: 1 });
      const engine = new MetaEngine({ rule: model.rule, combo: model.combo, unit: 100, chain: place.chain, focus: place.focus });
      const f = new Follower(engine);
      f.light(line);
      const s = f.state();
      expect(s.status).toBe('end');
      expect(s.mark).not.toBeNull();
      // the start line is one of the end line's lines at the start's level
      expect(s.lines).toBeGreaterThan(1);
      // counted along the end line: the whole of it, and the start line a part of it
      expect(s.tau[0]).toBeCloseTo(0, 6);
      expect(s.tau[1]).toBeCloseTo(1, 6);
      expect(s.mark![0]).toBeGreaterThanOrEqual(s.tau[0] - 1e-9);
      expect(s.mark![1]).toBeLessThanOrEqual(s.tau[1] + 1e-9);
      expect(s.mark![1]).toBeGreaterThan(s.mark![0]);
    }
  });
});
