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
 *
 * Part way through depoking: with `iteration` k, the metatiles of level
 * `stepLevel` are those after k steps from the full ones (`depokeSteps`),
 * or the stable ones if the level takes k steps or fewer; every other level
 * is stable. A level-(L + 1) supertile is always drawn stable at the top of
 * its morph (the depoked step of its children, stable or not, is the
 * stable metatile: DEPOKE.md, T3). Only one level is drawn part way because
 * the metatile after k steps at level L + 1 is not in general its children
 * after k steps, composed, with more pairs taken off: in 258 · 001010110
 * at k = 1 it keeps 11 to 13 crossings that the children's step has
 * already taken off, at every level.
 */
import { HEX_TYPES, type HexType } from '../../core';
import { compose, step, type Border, type Composition, type State } from '../../pages/period/period';
import type { ClusterSource, Spacing } from '../../pages/metaExplorer/cluster';
import type { Borders } from './borders';
import { depokeSteps, depokedLevels, reduceAll, type DepokeIteration, type DepokedLevels, type ReduceOptions } from './depoke';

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

  private readonly ruleDigits: number[];
  /** The level drawn part way: its metatiles after `iteration` steps, and that level composed. */
  private mid: { state: State; composed: State } | null = null;

  constructor(rule: readonly number[], readonly combo: string, private readonly raw: Borders | null = null, readonly iteration = Infinity, readonly stepLevel = -1, private readonly opts: ReduceOptions = {}) {
    this.ruleDigits = [...rule];
    this.stack = depokedLevels(rule, combo, opts);
  }

  private top = -1;

  /** The level's steps from the full metatiles, by type, when it is drawn part way; null when it is drawn stable. */
  private stepsAt(level: number): Readonly<Record<HexType, DepokeIteration[]>> | null {
    if (level !== this.stepLevel || !this.raw || !(this.iteration < Infinity)) return null;
    const steps = Object.fromEntries(HEX_TYPES.map((T) => [T, depokeSteps(this.ruleDigits, this.combo, level, T, this.opts)])) as Record<HexType, DepokeIteration[]>;
    return this.iteration < steps[HEX_TYPES[0]].length ? steps : null;
  }

  private midAt(level: number): { state: State; composed: State } | null {
    const steps = this.stepsAt(level);
    if (!steps) return null;
    if (!this.mid) {
      const raw = this.raw!.state(level), k = this.iteration;
      const state = Object.fromEntries(HEX_TYPES.map((T) => [T, k === 0 ? raw[T] : steps[T][k - 1].state])) as unknown as State;
      this.mid = { state, composed: step(state).state };
    }
    return this.mid;
  }

  state(level: number): State { this.top = Math.max(this.top, level); return this.midAt(level)?.state ?? this.stack.state(level); }

  /** The step a level's metatile of a type takes next from the one drawn, or null if there is none (stable, or not `stepLevel`). */
  nextStep(level: number, type: HexType): DepokeIteration | null {
    if (level !== this.stepLevel || !this.raw || !(this.iteration < Infinity)) return null;
    return depokeSteps(this.ruleDigits, this.combo, level, type, this.opts)[this.iteration] ?? null;
  }

  /** Levels of depoked borders built. */
  levels(): number { return this.top + 1; }

  /** Where the levels start to repeat, among those built (`DepokedLevels.repeat`). */
  repeat(): { readonly start: number; readonly length: number } | null { return this.stack.repeat(); }

  /** Level L + 1 composed from the depoked level L. */
  composed(L: number): State { return this.midAt(L)?.composed ?? this.stack.composed(L).state; }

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
    const steps = this.midAt(L) ? reduceAll(this.composed(L), this.opts).steps : this.stack.build(L + 1);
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
    // the stable metatile (DEPOKE.md, T3), whether or not the children are drawn part way
    const depoked = (steps.length ? steps[steps.length - 1].state : this.composed(L))[type];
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
