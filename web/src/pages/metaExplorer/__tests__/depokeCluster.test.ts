import { describe, expect, it } from 'vitest';
import { HEX_TYPES } from '../../../core';
import { depokedState } from '../../../lib/hierarchy/depoke';
import { Borders } from '../borders';
import { depokeCluster } from '../depokeCluster';
import { Depoked } from '../depoked';
import { localCluster } from '../view/local';

const SAMPLES = 4;
const CASES = [['258', '001010110'], ['023468', '110000001'], ['128', '010100000']] as const;

/** Distance from (x, y) to the line through a and b. */
const offLine = (x: number, y: number, ax: number, ay: number, bx: number, by: number): number =>
  Math.abs((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / Math.hypot(bx - ax, by - ay);

describe('a supertile morphing from its depoked children to its depoked metatile', () => {
  for (const [rule, combo] of CASES) it(`${rule} · ${combo}, levels 0 to 3`, { timeout: 120000 }, () => {
    const digits = [...rule].map(Number), borders = new Borders(digits, combo), d = new Depoked(digits, combo);
    for (let L = 0; L <= 3; L++) for (const T of HEX_TYPES) {
      const raw = localCluster(borders, L, T, SAMPLES);
      const source = d.source(L);
      const c = localCluster(source, L, T, SAMPLES, false, d.spacing(L, T));
      const above = d.above(L, T);
      const out = depokeCluster(c, above, { lines: raw, at: (t) => d.rawAt(L, t), mate: (t) => borders.state(L)[t].mate }, false, source.composition(L, T));
      const D = depokedState(digits, combo, L + 1)[T];
      expect([...above.depoked.mate]).toEqual([...D.mate]);
      const corner = (J: number): [number, number] => [c.to[2 * c.corners[J % 6]], c.to[2 * c.corners[J % 6] + 1]];
      // a crossing left sits at (i + 1)/(n + 1) of its side, n the depoked crossings there
      const at = (pos: number): [number, number] => {
        let J = 0, i = pos;
        while (i >= D.perEdge[J]) i -= D.perEdge[J++];
        const [ax, ay] = corner(J), [bx, by] = corner(J + 1), u = (i + 1) / (D.perEdge[J] + 1);
        return [ax + (bx - ax) * u, ay + (by - ay) * u];
      };
      // each depoked line: its pieces in a row from one of its crossings to the other, each ending where the next starts
      const byLine = new Map<number, typeof out.strands[number][]>();
      for (const l of out.strands) byLine.set(l.line, [...(byLine.get(l.line) ?? []), l]);
      expect([...byLine.keys()].sort((a, b) => a - b)).toEqual([...D.mate].flatMap((q, p) => (q > p ? [p] : [])));
      for (const [p, run] of byLine) {
        const first = run[0], last = run[run.length - 1], n = last.to.length / 2;
        const a = at(p), b = at(D.mate[p]);
        expect(Math.hypot(first.to[0] - a[0], first.to[1] - a[1])).toBeLessThan(1e-9);
        expect(Math.hypot(last.to[2 * n - 2] - b[0], last.to[2 * n - 1] - b[1])).toBeLessThan(1e-9);
        for (let k = 0; k + 1 < run.length; k++) {
          const m = run[k].to.length / 2;
          expect(Math.hypot(run[k].to[2 * m - 2] - run[k + 1].to[0], run[k].to[2 * m - 1] - run[k + 1].to[1])).toBeLessThan(1e-9);
        }
      }
      // what is followed: one line per depoked line, from one of its crossings to the other, made of the parts drawn
      expect(out.follow.strands.map((l) => l.ends!.p)).toEqual([...byLine.keys()]);
      out.follow.strands.forEach((l, i) => {
        const parts = out.strands.filter((x) => x.pick.index === i && !x.pick.loop);
        expect(l.from.length).toBe(parts.reduce((n, x) => n + x.from.length, 0));
        expect(l.starts[l.starts.length - 1]).toBe(l.from.length / 2 - 1);
        expect(l.pieces.length).toBe(l.starts.length - 1);
        expect(out.comp.routes[i].enters.length).toBe(l.pieces.length);
      });
      expect(out.comp.circuits.length).toBe(out.follow.loops.length);
      // every line of the composed metatile is drawn once, on a depoked line or fading
      const points = (ls: readonly { from: ArrayLike<number> }[]): number => ls.reduce((n, l) => n + l.from.length, 0);
      expect(points(out.strands) + points(out.loops)).toBe(points(c.strands) + points(c.loops));
      // a line taken off lies along a side at t = 1
      const sides = [0, 1, 2, 3, 4, 5].map((J) => [...corner(J), ...corner(J + 1)]);
      for (const l of out.loops) {
        if (l.line !== -1 || !c.strands.some((s) => s.from[0] === l.from[0] && s.from[1] === l.from[1] && above.into[s.ends!.p] === -1) && !c.strands.some((s) => s.from[s.from.length - 2] === l.from[0] && s.from[s.from.length - 1] === l.from[1] && above.into[s.ends!.p] === -1)) continue;
        const off = Math.min(...sides.map(([ax, ay, bx, by]) => Math.max(...Array.from({ length: l.to.length / 2 }, (_, k) => offLine(l.to[2 * k], l.to[2 * k + 1], ax, ay, bx, by)))));
        expect(off).toBeLessThan(1e-9);
      }
    }
  });
});
