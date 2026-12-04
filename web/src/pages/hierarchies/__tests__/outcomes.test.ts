import { describe, expect, it } from 'vitest';
import { strandFrom, walkerOf } from '../../breakdowns/lift';
import { hierarchiesOf, placedIn } from '../../breakdowns/starts';
import { backwards, mirrored } from '../../repeats/word';
import { circuitThumb, fit, originalOf, ringOf, tonesOf } from '../drawing';
import { circuitOf, serve, type Reply, type Request, type Row, type Thing } from '../job';
import { circuitKey, findStacks, remove, strandsWith, walkStacks } from '../outcomes';
import { heightsOf, ordered, stackOf } from '../stacks';

const RULE = [0, 2, 3, 4, 6, 8];
const walker = walkerOf(RULE, '140000001');
const c60 = circuitOf(walker, 3, 60);
const c57 = circuitOf(walker, 5, 57);

function drain<T, R>(g: Generator<T, R>): { steps: T[]; value: R } {
  const steps: T[] = [];
  for (;;) { const r = g.next(); if (r.done) return { steps, value: r.value }; steps.push(r.value); }
}

describe('walkStacks', () => {
  it('finds the stacks hierarchiesOf finds, reporting each tile', () => {
    const { steps, value } = drain(walkStacks(walker, c57, 5));
    const ref = hierarchiesOf(walker, c57, 5);
    expect(ordered(value.stacks)).toEqual(ordered(ref.stacks));
    expect(value.cut).toBe(ref.cut);
    expect(steps).toHaveLength(57);
    expect(steps[56]).toEqual({ maxLevel: 5, step: 57, of: 57, stacks: 480 });
  });
});

describe('findStacks', () => {
  it('counts the hierarchies of the 57: 480 five levels high, 2,988 with one level more', () => {
    const low = drain(findStacks(walker, c57, 0)).value;
    expect(low).toMatchObject({ lowest: 5, highest: 5 });
    expect(low.stacks).toHaveLength(480);
    const more = drain(findStacks(walker, c57, 1)).value;
    expect(more).toMatchObject({ lowest: 5, highest: 6 });
    const texts = ordered(more.stacks);
    expect(texts).toHaveLength(2988);
    expect([...heightsOf(texts)]).toEqual([[5, 480], [6, 2508]]);
  });

  it('counts nine for the 60, however high it looks', () => {
    for (const above of [0, 1, 2]) expect(ordered(drain(findStacks(walker, c60, above)).value.stacks)).toHaveLength(9);
  });
});

describe('remove', () => {
  const stacks57 = ordered(drain(findStacks(walker, c57, 0)).value.stacks);
  const in57 = placedIn(walker, c57[0], stackOf(stacks57[0])!, 58).states;

  it('leaves of the 57 three supertiles round a point, at one layer and at two', () => {
    for (const layers of [1, 2]) {
      const r = remove(walker, in57, layers);
      expect(r.visits).toHaveLength(3);
      expect(r.supertiles).toBe(3);
      expect(new Set(r.ring)).toHaveLength(1);
      expect(r.complete).toBe(true);
    }
    expect(remove(walker, in57, 1).raw).toBe(15);
  });

  it('counts each strand through the ring once, with the supertiles it runs through', () => {
    const r = remove(walker, in57, 1);
    for (const t of r.through) expect(t.on).toBeGreaterThan(0);
    const again = remove(walker, in57, 1);
    expect(again.through.map((t) => t.key)).toEqual(r.through.map((t) => t.key));
    // every crossing of every supertile of the ring lies on one of them
    const crossings = r.visits.reduce((n, v) => n + walker.exits[v.address.leaf].filter((x) => x >= 0).length, 0);
    expect(r.through.length).toBeLessThanOrEqual(crossings / 2);
  });

  it('gives nothing when more layers are removed than the hierarchy has', () => {
    const in60 = placedIn(walker, c60[0], drain(findStacks(walker, c60, 0)).value.stacks[0], 61).states;
    expect(remove(walker, in60, 4)).toMatchObject({ visits: [], through: [], supertiles: 0 });
    expect(remove(walker, in60, 3).visits).toHaveLength(0);
  });

  it('stops following strands at the budget', () => {
    const r = remove(walker, in57, 1, 0);
    expect(r.complete).toBe(r.through.length === remove(walker, in57, 1).through.length);
  });
});

describe('strandsWith', () => {
  // the first hierarchy of the 57 that gives a circuit with one layer removed
  const stacks = ordered(drain(findStacks(walker, c57, 0)).value.stacks);
  const found = stacks.map((t) => remove(walker, placedIn(walker, c57[0], stackOf(t)!, 58).states, 1)).find((r) => r.through.some((t) => t.end === 'circuit'))!;

  it('gives the tiles of every strand through the ring, by key, to draw over it', () => {
    for (const t of found.through) {
      const strands = strandsWith(walker, found, t.key);
      expect(strands.length).toBeGreaterThan(0);
      for (const s of strands) expect(s.closed).toBe(t.end === 'circuit');
      // drawn over the ring: a path through the ring's own supertiles, in the ring's frame
      const ring = ringOf(walker, found.visits)!;
      const over = strands.map((s) => circuitThumb(walker, s.states, 1500, ring.by, s.closed));
      expect(over.every((o) => o.d.startsWith('M'))).toBe(true);
      expect(over.some((o) => o.box.min.x < ring.box.max.x && o.box.max.x > ring.box.min.x && o.box.min.y < ring.box.max.y && o.box.max.y > ring.box.min.y)).toBe(true);
    }
    const circuit = found.through.find((t) => t.end === 'circuit')!;
    expect(strandsWith(walker, found, circuit.key)[0].states).toHaveLength(circuit.length);
  });

  it('gives nothing for a key the ring has no strand of', () => {
    expect(strandsWith(walker, found, '1.none')).toEqual([]);
  });
});

describe('circuitKey', () => {
  it('is one key for a circuit read from any tile, either way round, or mirrored', () => {
    const word = strandFrom(walker, c60[0], 61)!.word;
    const key = circuitKey(word);
    expect(key.startsWith('60.')).toBe(true);
    for (const w of [word.slice(11) + word.slice(0, 11), backwards(word), mirrored(word)]) expect(circuitKey(w)).toBe(key);
    expect(circuitKey(strandFrom(walker, c57[0], 58)!.word)).not.toBe(key);
  });
});

describe('drawings', () => {
  const stack = drain(findStacks(walker, c60, 0)).value.stacks[0];
  const placed = placedIn(walker, c60[0], stack, 61).states;
  const r = remove(walker, placed, 1);

  it('draws every supertile the circuit runs through, those of the ring in the tones the ring gives them', () => {
    const o = originalOf(walker, placed, 1, r.visits);
    expect(o.supertiles).toHaveLength(o.centres.size);
    expect(new Set(o.supertiles.map((s) => s.tone).filter((t) => t !== null)).size).toBe(tonesOf(r.visits).size);
    expect(o.strand.startsWith('M')).toBe(true);
    expect(o.boundary).not.toBe('');
  });

  it('lays the hexagons of the ring on their supertiles', () => {
    const o = originalOf(walker, placed, 1, r.visits);
    const ring = ringOf(walker, r.visits, new Map(), o.centres)!;
    expect(ring.hexes).toHaveLength(tonesOf(r.visits).size);
    // inside the picture of the tiles, give or take a supertile
    expect(ring.box.min.x).toBeGreaterThan(o.box.min.x - 4);
    expect(ring.box.max.x).toBeLessThan(o.box.max.x + 4);
    expect(ringOf(walker, [])).toBeNull();
  });

  it('fits a turn, a scale and a flip exactly', () => {
    const from = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 2 }];
    const to = from.map((p) => ({ x: 3 - 2 * p.y, y: 1 - 2 * p.x }));
    expect(fit(from, to, true).miss).toBeCloseTo(0, 9);
    expect(fit(from, to, false).miss).toBeGreaterThan(0.1);
  });

  it('draws a long circuit centre to centre', () => {
    expect(circuitThumb(walker, c60, 10).d).toMatch(/^M[-\d. ]+L.*Z$/);
    expect(circuitThumb(walker, c60).d).toContain('C');
  });
});

describe('serve', () => {
  async function run(tiles: number, level: number, sample: number, later: Request[] = []): Promise<Reply[]> {
    const out: Reply[] = [];
    const inbox: Request[] = [];
    let idle = 0;
    const stop = new Error('test over');
    await serve(
      { type: 'open', subset: RULE, combo: '140000001', level, tiles, above: 0, sample },
      inbox,
      (r) => { out.push(r); },
      async () => undefined,
      async () => { if (idle++ < later.length) inbox.push(later[idle - 1]); else throw stop; },
    ).catch((err) => { if (err !== stop) throw err; });
    return out;
  }
  const rowsOf = (out: Reply[]): Row[] => out.flatMap((r) => (r.type === 'rows' ? r.rows : []));
  const thingsOf = (out: Reply[]): Thing[] => out.flatMap((r) => (r.type === 'rows' ? r.things : []));

  it('sends the circuit, the stacks in order, a row for each, and each thing once', async () => {
    const out = await run(60, 3, 100);
    expect(out[0]).toMatchObject({ type: 'circuit', entry: c60[0].entry });
    const stacks = out.find((r) => r.type === 'stacks')!;
    expect(stacks).toMatchObject({ lowest: 3, highest: 3 });
    expect((stacks as Extract<Reply, { type: 'stacks' }>).texts).toHaveLength(9);
    expect(rowsOf(out).map((r) => r.at).sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    const keys = thingsOf(out).map((t) => t.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const row of rowsOf(out)) for (const p of row.parts) { expect(keys).toContain(p.ring); for (const [key] of p.things) expect(keys).toContain(key); }
    expect(out[out.length - 1]).toEqual({ type: 'idle', stopped: false });
  });

  it('stops at the sample, works out a row asked for by name, and goes on when asked for more', async () => {
    const sampled = await run(57, 5, 6);
    expect(rowsOf(sampled)).toHaveLength(6);
    const out = await run(57, 5, 6, [{ type: 'want', at: 479 }, { type: 'stop' }]);
    expect(rowsOf(out).map((r) => r.at)).toContain(479);
    expect(rowsOf(out)).toHaveLength(rowsOf(sampled).some((r) => r.at === 479) ? 6 : 7);
    const all = await run(60, 3, 2, [{ type: 'more' }]);
    expect(rowsOf(all)).toHaveLength(9);
  });
});
