import { describe, expect, it } from 'vitest';
import { HEX_TYPES } from '../../../core';
import { Borders } from '../../../lib/hierarchy/borders';
import { depokeSteps } from '../../../lib/hierarchy/depoke';
import { sideLine } from '../../../lib/hierarchy/metatileDrawing';
import { linePoint } from '../../metaExplorer/curves';
import type { Border } from '../../period/period';
import { POINTS, cornerPoint, offsetsOf, tween } from '../model';

/**
 * A corner step drawn as a morph (`tween`): at the end every line the step
 * keeps is the line of the next metatile, and every corner arc taken off is
 * a point at its corner's vertex.
 */
const CIRCLES = { corners: 'circles' } as const;
const text = (xy: readonly number[]): string => xy.map((v) => v.toFixed(7)).join(',');

/** The lines of a metatile as `tween` draws them: POINTS points along each, x then y. */
function drawn(b: Border): string[] {
  const o = offsetsOf(b.perEdge), out: string[] = [], pt = [0, 0];
  const at = (p: number): [number, number] => { let j = 0; while (p >= o[j + 1]) j++; return [j, (p - o[j] + 1) / (b.perEdge[j] + 1)]; };
  for (let p = 0; p < b.mate.length; p++) {
    if (b.mate[p] < p) continue;
    const [ja, ua] = at(p), [jb, ub] = at(b.mate[p]), shape = sideLine(ja, ua, jb, ub), xy: number[] = [];
    for (let k = 0; k < POINTS; k++) { linePoint(shape, k / (POINTS - 1), pt, 0); xy.push(pt[0], pt[1]); }
    out.push(text(xy));
  }
  return out.sort();
}

describe('a corner step morphs into the next metatile', () => {
  for (const [rule, combo] of [['023468', '110000001'], ['01234568', '400420040']] as const) it(`${rule} · ${combo}, levels 0 to 5`, { timeout: 300000 }, () => {
    const digits = [...rule].map(Number), borders = new Borders(digits, combo);
    let arcs = 0;
    for (let L = 0; L <= 5; L++) for (const T of HEX_TYPES) {
      const steps = depokeSteps(digits, combo, L, T, CIRCLES);
      steps.forEach((it, k) => {
        if (!it.corners) return;
        const before = k === 0 ? borders.state(L)[T] : steps[k - 1].state;
        const tw = tween(before, it);
        // every line before is drawn, none is moved apart from the arcs
        expect(tw.from.length).toBe(before.mate.length / 2);
        expect(tw.moved.filter(Boolean).length).toBe(it.corners.length);
        const atVertex = it.corners.map((c) => { const v = cornerPoint(c.corner); return text(Array.from({ length: 2 * POINTS }, (_, i) => v[i % 2])); });
        expect(tw.to.map(text).sort()).toEqual([...drawn(it.state), ...atVertex].sort());
        arcs += it.corners.length;
      });
    }
    expect(arcs).toBeGreaterThan(0);
  });
});
