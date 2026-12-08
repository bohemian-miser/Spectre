/**
 * The Meta Explorer's view of the combination's stack of depoked levels
 * (`depoke.ts`, `DepokedLevels`: each level from the depoked level below,
 * no full metatile built at any level). It draws its Depoked mode from it
 * (`depokeCluster.ts`).
 *
 * A level-(L + 1) depoked metatile is the depoked step of the level-L
 * depoked metatiles: compose them as the full ones are composed (the
 * **composed** metatile), then take off pairs until none is left. So a
 * cluster of depoked children morphs into the composed metatile exactly as
 * a raw cluster does (`buildCluster`), and `above` says how each line of
 * the composed metatile ends up in the depoked one.
 */
import type { HexType } from '../../core';
import { compose, type Border, type Composition, type State } from '../../pages/period/period';
import type { ClusterSource, Spacing } from '../../pages/metaExplorer/cluster';
import { depokedLevels, type DepokedLevels, type ReduceOptions } from './depoke';

/** How a type's composed level-(L + 1) metatile becomes its depoked one. */
export interface Above {
  readonly composed: Border;
  readonly depoked: Border;
  /**
   * By composed border position: the depoked line the line through it is
   * part of, by its lower depoked position; −1 for a line taken off (a
   * turn), −2 for one on a circuit the joins close.
   */
  readonly into: Int32Array;
  /** By depoked border position: the composed position. */
  readonly at: Int32Array;
  /** By composed border position taken off: the other crossing of its pair, and the step that took it off; −1 for one left. */
  readonly partner: Int32Array;
  readonly when: Int32Array;
  /** By composed border position: 1 for a crossing a corner step took off (its pair is either side of a corner). */
  readonly corner: Uint8Array;
}

const offsetsOf = (b: Border): number[] => {
  const o = [0];
  for (const m of b.perEdge) o.push(o[o.length - 1] + m);
  return o;
};

export class Depoked {
  private readonly comps = new Map<string, Composition>();
  private readonly aboves = new Map<string, Above>();
  /** The combination's one stack of depoked levels (`depoke.ts`). */
  readonly stack: DepokedLevels;

  constructor(rule: readonly number[], readonly combo: string, opts: ReduceOptions = {}) { this.stack = depokedLevels(rule, combo, opts); }

  private top = -1;

  state(level: number): State { this.top = Math.max(this.top, level); return this.stack.state(level); }

  /** Levels of depoked borders built. */
  levels(): number { return this.top + 1; }

  /** Where the levels start to repeat, among those built (`DepokedLevels.repeat`). */
  repeat(): { readonly start: number; readonly length: number } | null { return this.stack.repeat(); }

  /** Level L + 1 composed from the depoked level L. */
  composed(L: number): State { return this.stack.composed(L).state; }

  /** What `buildCluster` needs for a level-(L + 1) supertile made of depoked level-L children. */
  source(L: number): ClusterSource {
    return {
      state: (l: number) => (l === L ? this.state(L) : this.composed(L)),
      composition: (_l: number, type: HexType) => {
        const key = `${L}.${type}`;
        let c = this.comps.get(key);
        if (!c) this.comps.set(key, (c = compose(this.state(L), type)));
        return c;
      },
    } as ClusterSource;
  }

  above(L: number, type: HexType): Above {
    const key = `${L}.${type}`;
    let a = this.aboves.get(key);
    if (a) return a;
    const composed = this.composed(L)[type];
    const steps = this.stack.build(L + 1);
    const n = composed.mate.length;
    const into = Int32Array.from({ length: n }, (_, p) => p);
    const partner = new Int32Array(n).fill(-1), when = new Int32Array(n).fill(-1), corner = new Uint8Array(n);
    /** By position of the state before the step: the composed position. */
    let toComposed = Int32Array.from({ length: n }, (_, p) => p);
    let before = composed;
    steps.forEach((s, k) => {
      const it = s.types[type], o = offsetsOf(before);
      for (const r of it.removed) {
        const x = toComposed[o[r.edge] + r.i], y = toComposed[o[r.edge] + r.i + 1];
        partner[x] = y; partner[y] = x; when[x] = when[y] = k;
      }
      for (const r of it.corners ?? []) {
        const x = toComposed[r.at[0]], y = toComposed[r.at[1]];
        partner[x] = y; partner[y] = x; when[x] = when[y] = k;
        corner[x] = corner[y] = 1;
      }
      for (let p = 0; p < n; p++) if (into[p] >= 0) into[p] = it.into[into[p]];
      toComposed = it.from.map((q) => toComposed[q]);
      before = it.state;
    });
    const depoked = this.state(L + 1)[type];
    for (let p = 0; p < n; p++) if (into[p] >= 0) into[p] = Math.min(into[p], depoked.mate[into[p]]);
    a = { composed, depoked, into, at: toComposed, partner, when, corner };
    this.aboves.set(key, a);
    return a;
  }

  /**
   * Where the composed crossings of each side sit at t = 1: those left at
   * their places among the depoked crossings, those taken off in the middle
   * of the gap they fall in.
   */
  spacing(L: number, type: HexType): (side: number) => Spacing {
    const a = this.above(L, type), o = offsetsOf(a.composed);
    return (J) => {
      const num: number[] = [];
      let left = 0;
      for (let p = o[J]; p < o[J + 1]; p++) {
        if (a.partner[p] < 0) { left++; num.push(2 * left); } else num.push(2 * left + 1);
      }
      return { den: 2 * (a.depoked.perEdge[J] + 1), num };
    };
  }
}
