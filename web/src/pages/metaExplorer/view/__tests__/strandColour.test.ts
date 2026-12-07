import { describe, expect, it } from 'vitest';
import { nodeKey } from '../../address';
import { next, type Line, type StrandSource } from '../../follow';
import type { Placed } from '../../layout';
import { LINE_COMBO, LINE_RULE } from '../../line';
import { MetaEngine, type Instance } from '../engine';

const UNIT = 150, W = 1000, H = 700;
const RULE = [0, 2, 3, 4, 6, 8];
const SLOW = 300_000;

/** The engine's background work on strands, run to the end (or for `steps` steps of walking), where the engine has any. */
function settle(engine: MetaEngine, steps = 2_000_000): void {
  const e = engine as unknown as { resolveStrands?: (steps: number) => unknown };
  e.resolveStrands?.(steps);
}

interface Drawn { level: number; p: Placed; i: number; line: Line }

/** Every strand drawn for a view of level L, as a line of its level-(L + 1) supertile. */
function drawn(engine: MetaEngine, L: number, x = 0, y = 0): Drawn[] {
  const out: Drawn[] = [];
  for (const p of engine.around(L, { level: L, x, y }, W, H)) {
    engine.lines(L, p.node.type).strands.forEach((s, i) => out.push({ level: L, p, i, line: { level: L + 1, node: p.node, a: s.ends!.p, b: s.ends!.q } }));
  }
  return out;
}

const alpha = (inst: Instance, i: number): number => inst.colours[4 * i + 3];
const rgb = (inst: Instance, i: number): string => `${inst.colours[4 * i]},${inst.colours[4 * i + 1]},${inst.colours[4 * i + 2]}`;

describe('colour says whether a strand closes', () => {
  it('023468 · 110000001: a circuit that crosses the border of a high-level supertile is coloured as one circuit, at levels 0 to 2', () => {
    const engine = new MetaEngine({ rule: RULE, combo: '110000001', unit: UNIT, samples: 2 });
    const src: StrandSource = { chain: engine.chain, borders: engine.borders, lines: (level, type) => engine.lines(level, type) };
    const report: string[] = [];
    for (const L of [0, 1, 2]) {
      // where to look: a corner of the highest supertile the climb reaches (three of them meet there), carried down to this level's frame
      const top = L + 1 + engine.climbAt(L);
      let corner = { x: 1, y: 0 };
      for (let l = top - 1; l >= L; l--) {
        const sim = engine.tiling.morph(l).sim;
        corner = { x: sim.re * corner.x - sim.im * corner.y + sim.cx, y: sim.im * corner.x + sim.re * corner.y + sim.cy };
      }
      const all = drawn(engine, L, corner.x, corner.y);
      const at = new Map(all.map((d) => [`${nodeKey(d.line.node)}|${Math.min(d.line.a, d.line.b)}`, d]));
      // found by walking, not known beforehand: strands that close within a few thousand lines of this level
      // though no supertile up to the level the borders are worked out to holds them whole
      const circuits: Drawn[][] = [];
      const seen = new Set<string>();
      for (const d of all) {
        const k0 = `${nodeKey(d.line.node)}|${Math.min(d.line.a, d.line.b)}`;
        if (seen.has(k0)) continue;
        // the old colouring: closed if some supertile within the climb holds it
        const climbed = engine.closesWithin(L, d.p, d.i);
        if (climbed) continue;
        const members: Drawn[] = [];
        let line: Line | null = d.line, steps = 0, closed = false;
        while (line && steps < 4000) {
          const k = `${nodeKey(line.node)}|${Math.min(line.a, line.b)}`;
          if (steps > 0 && k === k0) { closed = true; break; }
          seen.add(k);
          const m = at.get(k);
          if (m) members.push(m);
          line = next(src, line);
          steps++;
        }
        if (closed) circuits.push(members);
      }
      expect(circuits.length, `level ${L}: circuits that cross a high-level border, in view`).toBeGreaterThan(0);
      for (const d of all) engine.instance(L, d.p);
      settle(engine);
      let lines = 0;
      const wrong: string[] = [];
      for (const members of circuits) {
        const colours = new Set<string>();
        for (const m of members) {
          const inst = engine.instance(L, m.p);
          lines++;
          if (alpha(inst, m.i) !== 255) wrong.push(`level ${L}: a line of a circuit of ${members.length} lines in view is not coloured as closed (alpha ${alpha(inst, m.i)})`);
          colours.add(rgb(inst, m.i));
        }
        if (colours.size !== 1) wrong.push(`level ${L}: one circuit has ${colours.size} colours`);
      }
      report.push(`level ${L}, at a corner of a level-${top} supertile ${Math.hypot(corner.x, corner.y).toFixed(0)} units out: ${circuits.length} circuits that no supertile up to level ${top} holds, ${lines} of their lines in view, ${wrong.length} wrong`);
      expect(wrong.slice(0, 3)).toEqual([]);
    }
    console.log(report.join('\n'));
  }, SLOW);

  it('colours are kept through a move of the root and a pan back', () => {
    const engine = new MetaEngine({ rule: RULE, combo: '110000001', unit: UNIT, samples: 2 });
    const L = 1;
    const top = L + 1 + engine.climbAt(L);
    let at = { x: 1, y: 0 };
    for (let l = top - 1; l >= L; l--) {
      const sim = engine.tiling.morph(l).sim;
      at = { x: sim.re * at.x - sim.im * at.y + sim.cx, y: sim.im * at.x + sim.re * at.y + sim.cy };
    }
    /** Colour by a name for the line that does not depend on the root. */
    const read = (x: number, y: number): Map<string, string> => {
      const out = new Map<string, string>();
      for (const d of drawn(engine, L, x, y)) {
        const inst = engine.instance(L, d.p);
        out.set(`${nodeKey(engine.toFirst(L + 1, d.p.node))}|${d.i}`, `${rgb(inst, d.i)},${alpha(inst, d.i)}`);
      }
      return out;
    };
    read(at.x, at.y);
    settle(engine);
    const before = read(at.x, at.y);
    const closed = [...before.values()].filter((c) => c.endsWith(',255')).length;
    expect(closed).toBeGreaterThan(100);
    // the root moves under the view: the same lines, written against another chain
    const roots = engine.roots;
    expect(engine.reroot(L, { level: L, x: at.x, y: at.y })).toBe(true);
    expect(engine.roots).toBe(roots + 1);
    const after = read(0, 0);
    let same = 0;
    for (const [k, c] of after) {
      const was = before.get(k);
      if (was === undefined) continue;
      expect(c, k).toBe(was);
      same++;
    }
    expect(same).toBeGreaterThan(300);
  }, SLOW);

  it('the infinite line: nothing is coloured as a circuit', () => {
    const engine = new MetaEngine({ rule: LINE_RULE, combo: LINE_COMBO, unit: UNIT, samples: 2 });
    for (const L of [0, 1, 4]) {
      engine.setLevel(L);
      const all = drawn(engine, L);
      for (const d of all) engine.instance(L, d.p);
      settle(engine, 20_000);
      // and it is known never to close, from its borders: drawn as open, with nothing left to work out
      for (const d of all) expect(alpha(engine.instance(L, d.p), d.i)).toBe(0);
      expect(engine.strandsWaiting()).toBe(0);
    }
    expect(engine.neverCloses()).toBe(true);
    expect(new MetaEngine({ rule: RULE, combo: '110000001', unit: UNIT, samples: 2 }).neverCloses()).toBe(false);
  }, SLOW);
});
