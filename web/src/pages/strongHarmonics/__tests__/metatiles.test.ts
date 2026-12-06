import { describe, expect, it } from 'vitest';
import { HEX_TYPES, buildSystem, flatten, metaEdges } from '../../../core';
import { setup } from '../compute';
import { edgeNumber, edgePairs, supertileStrands } from '../edgeSummary';
import { crossingsOn } from '../metaEdge';
import { zoomAbout } from '../ZoomPan';

const RULE = [0, 2, 3, 4, 6, 8];

describe('edgeNumber', () => {
  it('is the class number the picker puts by each edge, in order round the tile', () => {
    // the picker's circles, one per seam in label order; on the hexagons each seam is one edge
    for (const T of HEX_TYPES) {
      const seams = metaEdges('hex', T);
      expect(seams.flatMap((m) => m.edgeIndices)).toEqual([0, 1, 2, 3, 4, 5]);
      expect([0, 1, 2, 3, 4, 5].map((j) => edgeNumber(T, j))).toEqual(seams.map((m) => m.major));
    }
    expect([0, 1, 2, 3, 4, 5].map((j) => edgeNumber('Delta', j))).toEqual([3, 2, 5, 1, 3, 6]);
  });

  it('carries a crossing exactly where the rule has the number', () => {
    for (const T of HEX_TYPES) for (let j = 0; j < 6; j++) expect(crossingsOn(T, j, 0, RULE).length).toBe(RULE.includes(edgeNumber(T, j)) ? 1 : 0);
  });
});

describe('level-3 metatiles', () => {
  const s = setup('110000001', RULE, 4);
  it('one line per two border crossings, and the strands use every chord of every tile once', () => {
    for (const T of HEX_TYPES) {
      const st = supertileStrands(s.u, 3, T);
      expect(2 * edgePairs(s.states, 3, T).length).toBe(s.states[3][T].mate.length);
      expect(st.pairs.length).toBe(edgePairs(s.states, 3, T).length);
      const chords = flatten(buildSystem('hex', 3)[T]).reduce((a, t) => a + s.states[0][t.type as (typeof HEX_TYPES)[number]].mate.length / 2, 0);
      expect(st.pairs.reduce((a, x) => a + x.steps.length, 0) + st.inside.length).toBe(chords);
    }
  });

  it('works out each supertile once per combination', () => {
    expect(supertileStrands(s.u, 3, 'Delta')).toBe(supertileStrands(s.u, 3, 'Delta'));
    expect(supertileStrands(setup('110000001', RULE, 4).u, 3, 'Delta')).not.toBe(supertileStrands(s.u, 3, 'Delta'));
  });
});

describe('zoomAbout', () => {
  it('keeps the point under the mouse still, and goes back to the whole picture at zoom 1', () => {
    const v = zoomAbout({ z: 1, x: 0, y: 0 }, 2, 100, 50);
    expect(v).toEqual({ z: 2, x: -100, y: -50 });
    // the content point under (100, 50) is (100, 50) before and after
    expect((100 - v.x) / v.z).toBe(100);
    expect(zoomAbout(v, 0.1, 10, 10)).toEqual({ z: 1, x: 0, y: 0 });
  });
});
