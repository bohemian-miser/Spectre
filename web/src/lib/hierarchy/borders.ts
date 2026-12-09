/**
 * A combination's borders level by level (`period.ts`), built on demand and
 * kept once per distinct border set: when a level's borders equal an earlier
 * level's, both levels share one object, so a rule whose borders repeat
 * costs the same at level 100 as at level 2.
 *
 * The borders are the full metatiles, or with `depoked` the depoked ones,
 * read from the combination's one stack of depoked levels
 * (`depoke.ts`, `DepokedLevels`): each level the `step` of the depoked level
 * below, depoked.
 * `settle` says how a parent composed of its children (`composition`) turns
 * into the parent's metatile at the next level.
 */
import { HEX_TYPES, type HexType } from '../../core';
import { baseState, compose, sameState, step, type Composition, type State } from '../../pages/period/period';
import { edgeOfPos, offsets } from '../../pages/harmonicProof/simulation';
import { depokedLevels, type DepokedLevels, type ReduceOptions, type WholeStep } from './depoke';
import { Settle } from './settle';

export interface End { readonly j: number; readonly i: number }

export class Borders {
  /** The distinct border sets met so far. */
  private readonly distinct: State[] = [];
  /** By level: index into `distinct`. */
  private readonly ids: number[] = [];
  private readonly comps = new Map<string, Composition>();
  /** By border set: how the composed level above it settles. */
  private readonly settles = new Map<number, Settle>();
  readonly depoked: boolean;
  /** The depoked levels, when `depoked`. */
  private readonly levels: DepokedLevels | null;

  /** With `depoked`: the reduction the levels are built with (`corners` adds corner steps). */
  readonly reduce: ReduceOptions;

  /** `stack`: depoked levels of this combination and reduction to read, instead of the shared stack (`depokedLevels`). */
  constructor(readonly rule: readonly number[], readonly combo: string, opts: { readonly depoked?: boolean; readonly stack?: DepokedLevels } & ReduceOptions = {}) {
    this.depoked = !!opts.depoked;
    if (opts.corners && !this.depoked) throw new Error('corner steps are part of the depoked build');
    this.reduce = { corners: opts.corners };
    if (opts.stack && (!this.depoked || opts.stack.combo !== combo || opts.stack.rule.join('') !== rule.join('') || opts.stack.opts.corners !== opts.corners)) throw new Error('the stack is of another combination or reduction');
    this.levels = this.depoked ? opts.stack ?? depokedLevels(rule, combo, this.reduce) : null;
    if (!this.levels) {
      this.distinct.push(baseState([...rule], [...combo].map(Number)));
      this.ids.push(0);
    }
  }

  /** Index of the level's border set among the distinct ones. */
  id(level: number): number {
    if (this.levels) return this.levels.id(level);
    while (this.ids.length <= level) {
      const next = this.above(this.ids[this.ids.length - 1]).state;
      let hit = this.distinct.findIndex((s) => sameState(s, next));
      if (hit < 0) { this.distinct.push(next); hit = this.distinct.length - 1; }
      this.ids.push(hit);
    }
    return this.ids[level];
  }

  /**
   * The first level whose borders equal an earlier level's, among the levels
   * built so far, and that earlier level: from `start` on, level l + length
   * has the borders of level l. Null until such a level has been built.
   */
  repeat(): { readonly start: number; readonly length: number } | null {
    if (this.levels) return this.levels.repeat();
    for (let l = 1; l < this.ids.length; l++) {
      const first = this.ids.indexOf(this.ids[l]);
      if (first < l) return { start: first, length: l - first };
    }
    return null;
  }

  /** Levels built so far. */
  built(): number { return this.levels ? this.levels.built() : this.ids.length; }

  /**
   * Take levels built elsewhere (`states[l]` is level l, from level 0), for
   * the levels not built here yet. The level-0 state is this rule's own.
   */
  adopt(states: readonly State[]): void {
    if (this.levels) throw new Error('depoked borders are built from below, not adopted');
    for (let l = this.ids.length; l < states.length; l++) {
      let hit = this.distinct.findIndex((s) => sameState(s, states[l]));
      if (hit < 0) { this.distinct.push(states[l]); hit = this.distinct.length - 1; }
      this.ids.push(hit);
    }
  }

  /** How many distinct border sets the levels built so far have. */
  distinctCount(): number { return this.levels ? this.levels.distinctCount() : this.distinct.length; }

  state(level: number): State { return this.levels ? this.levels.state(level) : this.distinct[this.id(level)]; }

  /** A level-(level + 1) supertile of this type, made from its level-`level` children. */
  composition(level: number, parent: HexType): Composition {
    const key = `${this.id(level)}.${parent}`;
    let c = this.comps.get(key);
    if (!c) this.comps.set(key, (c = compose(this.state(level), parent)));
    return c;
  }

  /** By full border set: the composed level above it, which is the next border set. */
  private readonly aboves = new Map<number, { composed: ReturnType<typeof step>; state: State }>();

  private above(d: number): { composed: ReturnType<typeof step>; state: State } {
    let a = this.aboves.get(d);
    if (!a) {
      const composed = step(this.distinct[d]);
      this.aboves.set(d, (a = { composed, state: composed.state }));
    }
    return a;
  }

  /** How a level-(level + 1) parent composed of its level-`level` children becomes its metatile. */
  settle(level: number): Settle {
    const d = this.id(level);
    let s = this.settles.get(d);
    if (!s) {
      const composed = this.levels ? this.levels.composed(level) : this.above(d).composed;
      this.settles.set(d, (s = new Settle(composed.state, this.build(level + 1), composed.circuits)));
    }
    return s;
  }

  /** The depoking steps from the composed level-`level` metatiles to the level's own: none for the full metatiles, or at level 0. */
  build(level: number): readonly WholeStep[] {
    return this.levels ? this.levels.build(level) : [];
  }

  /** The edge and crossing index of a border position. */
  end(level: number, type: HexType, pos: number): End {
    return edgeOfPos(offsets(this.state(level)[type]), pos);
  }

  /** Every strand through a level-`level` supertile of this type: its two border positions, lower first. */
  lines(level: number, type: HexType): { p: number; q: number; from: End; to: End }[] {
    const b = this.state(level)[type], o = offsets(b);
    const out: { p: number; q: number; from: End; to: End }[] = [];
    for (let p = 0; p < b.mate.length; p++) if (b.mate[p] > p) out.push({ p, q: b.mate[p], from: edgeOfPos(o, p), to: edgeOfPos(o, b.mate[p]) });
    return out;
  }

  /** Circuits closing inside a level-(level + 1) supertile of each type. */
  circuits(level: number): Record<HexType, number> {
    return Object.fromEntries(HEX_TYPES.map((t) => [t, this.composition(level, t).circuits.length])) as Record<HexType, number>;
  }
}
