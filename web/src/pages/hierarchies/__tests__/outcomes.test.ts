import { describe, expect, it } from 'vitest';
import { strandFrom, walkerOf } from '../../breakdowns/lift';
import { hierarchiesOf, placedIn } from '../../breakdowns/starts';
import { backwards, mirrored } from '../../repeats/word';
import { circuitThumb, detailOf, fit, originalOf, passingOf, ringOf, tonesOf } from '../drawing';
import { circuitOf, serve, type Reply, type Request, type Row, type Thing } from '../job';
import { circuitKey, findStacks, remove, resultOf, tilesOf, walkStacks } from '../outcomes';
import { MOST_ABOVE, atHeight, ordered, stackOf } from '../stacks';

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
  const stacksAt = (circuit: typeof c57, height: number | null): { lowest: number; height: number; texts: string[] } => {
    const found = drain(findStacks(walker, circuit, height, MOST_ABOVE)).value;
    return { lowest: found.lowest, height: found.height, texts: atHeight(ordered(found.stacks), found.height) };
  };

  it('counts the hierarchies of the 57: 480 five levels high, 6,288 six levels high', () => {
    const low = stacksAt(c57, null);
    expect(low).toMatchObject({ lowest: 5, height: 5 });
    expect(low.texts).toHaveLength(480);
    const more = drain(findStacks(walker, c57, 6, MOST_ABOVE)).value;
    expect(more).toMatchObject({ lowest: 5, height: 6 });
    // 480 that fit in five levels and 2,508 that need the sixth
    expect(ordered(more.stacks).map((t) => t.length / 2).sort().join('').replace(/5+/, (m) => `${m.length}x5,`).replace(/6+/, (m) => `${m.length}x6`)).toBe('480x5,2508x6');
    const six = atHeight(ordered(more.stacks), 6);
    expect(six).toHaveLength(6288);
    for (const t of six) expect(t).toHaveLength(12);
    // every hierarchy five levels high goes on in some six levels high
    for (const t of low.texts.slice(0, 40)) expect(six.some((u) => u.startsWith(t))).toBe(true);
  });

  it('keeps the height within what the page lists', () => {
    expect(stacksAt(c57, 2)).toMatchObject({ lowest: 5, height: 5 });
    expect(drain(findStacks(walker, c60, 40, 1)).value).toMatchObject({ lowest: 3, height: 4 });
  });

  it('counts nine for the 60 at three levels, and each of them in several ways one level up', () => {
    expect(stacksAt(c60, null).texts).toHaveLength(9);
    const up = stacksAt(c60, 4).texts;
    expect(up.length).toBeGreaterThan(9);
    for (const t of up) expect(t).toHaveLength(8);
  });

  it('places the circuit in a taller stack as it lies in the shorter one', () => {
    const low = stacksAt(c57, null).texts[7];
    const tall = atHeight([low], 6)[0];
    const a = placedIn(walker, c57[0], stackOf(low)!, 58), b = placedIn(walker, c57[0], stackOf(tall)!, 58);
    expect(b.end).toBe('circuit');
    expect(b.word).toBe(a.word);
  });
});

describe('remove', () => {
  const stacks57 = ordered(drain(findStacks(walker, c57, null, MOST_ABOVE)).value.stacks);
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
    const in60 = placedIn(walker, c60[0], drain(findStacks(walker, c60, null, MOST_ABOVE)).value.stacks[0], 61).states;
    expect(remove(walker, in60, 4)).toMatchObject({ visits: [], through: [], supertiles: 0 });
    expect(remove(walker, in60, 3).visits).toHaveLength(0);
  });

  it('stops following strands at the budget', () => {
    const r = remove(walker, in57, 1, 0);
    expect(r.complete).toBe(r.through.length === remove(walker, in57, 1).through.length);
  });
});

describe('tilesOf', () => {
  // the first hierarchy of the 57 that gives a circuit with one layer removed
  const stacks = ordered(drain(findStacks(walker, c57, null, MOST_ABOVE)).value.stacks);
  const found = stacks.map((t) => remove(walker, placedIn(walker, c57[0], stackOf(t)!, 58).states, 1)).find((r) => r.through.some((t) => t.end === 'circuit'))!;

  it('gives the tiles of a strand through the ring, to draw over it', () => {
    for (const t of found.through) {
      const strands = tilesOf(walker, t);
      expect(strands.length).toBeGreaterThan(0);
      for (const s of strands) expect(s.closed).toBe(t.end === 'circuit');
      // drawn over the ring: a path through the ring's own supertiles, in the ring's frame
      const ring = ringOf(walker, found.visits)!;
      const over = strands.map((s) => circuitThumb(walker, s.states, 1500, ring.by, s.closed));
      expect(over.every((o) => o.d.startsWith('M'))).toBe(true);
      expect(over.some((o) => o.box.min.x < ring.box.max.x && o.box.max.x > ring.box.min.x && o.box.min.y < ring.box.max.y && o.box.max.y > ring.box.min.y)).toBe(true);
    }
    const circuit = found.through.find((t) => t.end === 'circuit')!;
    expect(tilesOf(walker, circuit)[0].states).toHaveLength(circuit.length);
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
  const stack = drain(findStacks(walker, c60, null, MOST_ABOVE)).value.stacks[0];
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
  async function run(tiles: number, level: number, sample: number, later: Request[] = [], height: number | null = null): Promise<Reply[]> {
    const out: Reply[] = [];
    const inbox: Request[] = [];
    let idle = 0;
    const stop = new Error('test over');
    await serve(
      { type: 'open', subset: RULE, combo: '140000001', level, tiles, height, sample },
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
    expect(stacks).toMatchObject({ lowest: 3, height: 3 });
    expect((stacks as Extract<Reply, { type: 'stacks' }>).texts).toHaveLength(9);
    expect(rowsOf(out).map((r) => r.at).sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    const keys = thingsOf(out).map((t) => t.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const row of rowsOf(out)) for (const p of row.parts) expect(keys).toContain(p.result);
    expect(out[out.length - 1]).toEqual({ type: 'idle', stopped: false });
  });

  it('stops at the sample, and goes on when asked for more', async () => {
    const sampled = await run(57, 5, 6);
    expect(rowsOf(sampled)).toHaveLength(6);
    expect(new Set(rowsOf(sampled).map((r) => r.at)).size).toBe(6);
    const all = await run(60, 3, 2, [{ type: 'more' }]);
    expect(rowsOf(all)).toHaveLength(9);
  });

  it('lists the stacks of the height asked for', async () => {
    const out = await run(60, 3, 3, [], 4);
    const stacks = out.find((r) => r.type === 'stacks') as Extract<Reply, { type: 'stacks' }>;
    expect(stacks).toMatchObject({ lowest: 3, height: 4 });
    for (const t of stacks.texts) expect(t).toHaveLength(8);
    expect(rowsOf(out)).toHaveLength(3);
  });

  it('rests when stopped, with what it had', async () => {
    const out = await run(57, 5, 400, [{ type: 'stop' }]);
    expect(out.some((r) => r.type === 'stacks')).toBe(true);
    expect(out.filter((r) => r.type === 'idle').length).toBeGreaterThan(0);
  });
});

describe('passingOf', () => {
  const straight = (d: string): number => (d.match(/L/g) ?? []).length;

  it('draws the strands through the ring once per kind, the tiles of a short one under it', () => {
    const texts = atHeight(ordered(drain(findStacks(walker, c57, 6, MOST_ABOVE)).value.stacks), 6);
    const placed = placedIn(walker, c57[0], stackOf(texts[0])!, 58).states;
    const removed = remove(walker, placed, 1);
    const ring = ringOf(walker, removed.visits)!;
    const passing = passingOf(walker, removed, ring.by);
    expect(passing.map((p) => p.key).sort()).toEqual([...new Set(removed.through.map((t) => t.key))].sort());
    for (const p of passing) {
      expect((p.d + p.coarse).startsWith('M')).toBe(true);
      expect(p.box.max.x).toBeGreaterThan(p.box.min.x);
      expect(straight(p.d)).toBe(0);
      if (p.end === 'circuit' && p.length <= 4000) expect(p.tiles.split('Z').length - 1).toBe(p.length);
    }
  });

  it('keeps a long strand centre to centre as a whole, and curved through each tile of any part asked for', () => {
    // the 57 seven levels high with the 14,679 through its ring
    const placed = placedIn(walker, c57[0], stackOf('75560037660407')!, 58).states;
    const removed = remove(walker, placed, 1);
    const ring = ringOf(walker, removed.visits)!;
    const long = passingOf(walker, removed, ring.by).find((p) => p.length === 14679)!;
    expect(long.d).toBe('');
    expect(straight(long.coarse)).toBe(14678);
    expect(long.long[0].steps).toHaveLength(14679);
    const near = { min: { x: ring.box.min.x - 4, y: ring.box.min.y - 4 }, max: { x: ring.box.max.x + 4, y: ring.box.max.y + 4 } };
    const detail = detailOf(long, walker.subset, near);
    expect(straight(detail)).toBe(0);
    const curves = (detail.match(/C/g) ?? []).length;
    expect(curves).toBeGreaterThan(2);
    expect(curves).toBeLessThan(400);
    expect((detailOf(long, walker.subset, long.box).match(/C/g) ?? []).length).toBe(14679);
    expect(detailOf(long, walker.subset, { min: { x: 1e6, y: 1e6 }, max: { x: 2e6, y: 2e6 } })).toBe('');
  });
});

describe('resultOf', () => {
  const first = { address: { leaf: c57[0].address.leaf, path: [] }, entry: c57[0].entry };
  const at = (h: string) => placedIn(walker, first, stackOf(h)!, 58).states;

  it('follows the strand into the level-1 supertile holding the first tile, by the edge the 57 comes in by', () => {
    // the 57 comes into a Phi by its edge 0 and goes straight back out; the strand the Phi's edge 0 carries one level up decides
    for (const [h, length, reach] of [['755600670417', 303, 5], ['755600071711', 2079, 6]] as const) {
      const r = resultOf(walker, at(h), 1)!;
      expect(r).toMatchObject({ end: 'circuit', length, reach, start: { entry: 0, address: { leaf: 'Phi' } } });
      expect(r.key).toBe(circuitKey(strandFrom(walker, r.start, 30000)!.word));
    }
  });

  it('does not take a strand that only grazes the supertiles left: here the one in by edge 0 leaves the top', () => {
    const r = resultOf(walker, at('755600170107'), 1)!;
    expect(r.end).toBe('open');
    // the old reading, the strand through most of the supertiles left, was the 2,079
    expect(remove(walker, at('755600170107'), 1).through.find((t) => t.end !== 'open')!.length).toBe(2079);
  });

  it('says when no strand crosses the edge the circuit comes in by', () => {
    // two levels up, the 57 comes into a Pi by its edge 1, which carries no strand in this combination
    expect(resultOf(walker, at('755600670417'), 2)).toMatchObject({ end: 'none', start: { entry: 1, address: { leaf: 'Pi' } } });
  });
});
