import { describe, expect, it } from 'vitest';
import { Borders } from '../../borders';
import { localCluster } from '../local';
import { fingerprint, groupSame, same } from '../same';

describe('comparing cached clusters', () => {
  const borders = new Borders([0, 2, 3, 4, 6, 8], '110000001');
  const a = fingerprint(localCluster(borders, 1, 'Delta', 4));

  it('a cluster is the same as itself built again, and not as another type or level', () => {
    expect(same(a, fingerprint(localCluster(borders, 1, 'Delta', 4)))).toBe(true);
    expect(same(a, fingerprint(localCluster(borders, 1, 'Theta', 4)))).toBe(false);
    expect(same(a, fingerprint(localCluster(borders, 2, 'Delta', 4)))).toBe(false);
  });

  it('a moved point or a changed pairing makes it different', () => {
    const moved = { structure: a.structure, points: a.points.slice() };
    moved.points[7] += 1e-6;
    expect(same(a, moved)).toBe(false);
    moved.points[7] -= 1e-6;
    expect(same(a, moved)).toBe(true);
    expect(same(a, { structure: a.structure.replace('1', '2'), points: a.points })).toBe(false);
  });

  it('groups by the first equal item', () => {
    const b = fingerprint(localCluster(borders, 1, 'Theta', 4));
    expect(groupSame([a, b, a, b, a])).toEqual([0, 1, 0, 1, 0]);
  });
});
