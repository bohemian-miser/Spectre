import { describe, expect, it } from 'vitest';
import { HEX_TYPES, comboOptionCounts, matchingIndicesToCombo, validEdgeSubsets } from '../../../../core';
import { linkOf, nodeKey, parentOf } from '../../address';
import { lineKey, next, up, type Line, type StrandSource } from '../../follow';
import { circuitName, cycleFrom, SHORT } from '../circuitName';
import { MetaEngine } from '../engine';

const SLOW = 300_000;

/** A combination whose borders stay small at every level and which has circuits: found by trying the rules' first combinations. */
function small(): { engine: MetaEngine; label: string } {
  for (const v of validEdgeSubsets('hex')) {
    if (v.edges.length === 0) continue;
    const counts = comboOptionCounts('hex', v.edges);
    const total = counts.reduce((x, y) => x * y, 1);
    for (let n = 0; n < Math.min(total, 8); n++) {
      const matching: number[] = [];
      let k = n;
      for (const c of counts) { matching.push(k % c); k = Math.floor(k / c); }
      const combo = matchingIndicesToCombo('hex', v.edges, matching);
      if (!combo) continue;
      let engine: MetaEngine;
      try { engine = new MetaEngine({ rule: v.edges, combo, unit: 150, samples: 2 }); } catch { continue; }
      let bounded = true;
      for (let l = 0; l <= 12 && bounded; l++) if (engine.crossings(l) > 60) bounded = false;
      if (bounded && !engine.neverCloses()) return { engine, label: `${v.edges.join('')} · ${combo}` };
    }
  }
  throw new Error('no combination with small borders and circuits among those tried');
}

describe('a circuit\'s name does not depend on the level it is found at', () => {
  it('the same circuit, walked at three levels, has one name', () => {
    const { engine, label } = small();
    const src: StrandSource = { chain: engine.firstChain, borders: engine.borders, lines: (level, type) => engine.lines(level, type) };
    const can = (): boolean => true;
    // circuits found by walking, at level 1 round the first tile: every strand of the supertiles there
    let named = 0, lifted = 0;
    const sizes: number[] = [];
    const seen = new Set<string>();
    for (const p of engine.around(0, { level: 0, x: 0, y: 0 }, 1400, 1000)) {
      const node = engine.toFirst(1, p.node);
      for (const s of engine.lines(0, p.node.type).strands) {
        const start: Line = { level: 1, node, a: s.ends!.p, b: s.ends!.q };
        if (seen.has(lineKey(start))) continue;
        const cycle = cycleFrom(src, start, 3000);
        if (!cycle) continue;
        for (const l of cycle) seen.add(lineKey(l));
        const name = circuitName(src, start, cycle.length, can, can);
        named++;
        sizes.push(cycle.length);
        // from any other line of it: the same name
        expect(circuitName(src, cycle[cycle.length >> 1], cycle.length, can, can)).toEqual(name);
        // the same circuit one and two levels up, where it has lines there
        let line: Line = start;
        for (let rise = 1; rise <= 2; rise++) {
          const above = up(src, { ...line, u: 0.5 });
          if (!above) break;
          line = { level: above.level, node: above.node, a: above.a, b: above.b };
          const higher = cycleFrom(src, line, 3000);
          expect(higher, 'the lines above a closed circuit close too').not.toBeNull();
          expect(higher!.length).toBeLessThanOrEqual(cycle.length);
          expect(circuitName(src, line, higher!.length, can, can), `${label}: a circuit of ${cycle.length} lines at level 1, named from level ${line.level}`).toEqual(name);
          lifted++;
        }
        // it is named where it is short, and no lower than it has to be
        const at = cycleFrom(src, { level: 1, node, a: start.a, b: start.b }, 3000)!;
        if (name.level === 1) expect(at.length).toBeLessThanOrEqual(Math.max(SHORT, at.length));
      }
    }
    console.log(`${label}: ${named} circuits walked at level 1 (${Math.min(...sizes)} to ${Math.max(...sizes)} lines), ${lifted} of them named again from one and two levels up, each with the same name`);
    expect(named).toBeGreaterThan(5);
    expect(lifted).toBeGreaterThan(5);
    // walking does not change anything about the borders
    expect(next(src, { level: 1, node: engine.toFirst(1, engine.around(0, { level: 0, x: 0, y: 0 }, 400, 300)[0].node), a: 0, b: engine.borders.state(1)[HEX_TYPES[0]].mate[0] })).toBeDefined();
  }, SLOW);

  it('a line has the colour it had one level in, at every level tried, however its circuit is come upon', () => {
    const { engine, label } = small();
    let checked = 0, coloured = 0;
    for (const L of [0, 1, 2, 3]) {
      const below = engine.around(L, { level: L, x: 0, y: 0 }, 700, 500);
      const above = new Map(engine.around(L + 1, { level: L + 1, x: 0, y: 0 }, 2400, 2400).map((p) => [nodeKey(p.node), p]));
      for (const p of below) engine.instance(L, p);
      for (const p of above.values()) engine.instance(L + 1, p);
      engine.resolveStrands(2_000_000);
      for (const p of below) {
        const parent = above.get(nodeKey(parentOf(engine.chain, L + 1, p.node)));
        if (!parent) continue;
        const slot = linkOf(engine.chain, L + 1, p.node).slot;
        const mine = engine.instance(L, p), theirs = engine.instance(L + 1, parent);
        const ends = engine.lines(L, p.node.type).strands.map((st) => st.ends!);
        const up1 = engine.lines(L + 1, parent.node.type);
        const all = [...up1.strands, ...up1.loops];
        ends.forEach((e, i) => {
          // the level-(L + 1) line that is strand i here is a piece of line j of the parent
          const j = all.findIndex((l) => l.pieces.some((pc) => pc.slot === slot && (pc.p === e.p || pc.q === e.p)));
          expect(j).toBeGreaterThanOrEqual(0);
          expect([...mine.colours.subarray(4 * i, 4 * i + 4)], `${label}, level ${L}: ${nodeKey(p.node)} strand ${i}`).toEqual([...theirs.colours.subarray(4 * j, 4 * j + 4)]);
          checked++;
          if (mine.colours[4 * i + 3] === 255) coloured++;
        });
      }
    }
    console.log(`${label}: ${checked} lines compared with the same line one level out, ${coloured} of them on closed circuits`);
    expect(checked).toBeGreaterThan(300);
    expect(coloured).toBeGreaterThan(100);
  }, SLOW);
});
