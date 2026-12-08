/**
 * A combination's borders level by level (`period.ts`), built on demand and
 * kept once per distinct border set: when a level's borders equal an earlier
 * level's, both levels share one object, so a rule whose borders repeat
 * costs the same at level 100 as at level 2.
 */
import { HEX_TYPES, type HexType } from '../../core';
import { baseState, compose, sameState, step, type Composition, type State } from '../../pages/period/period';
import { edgeOfPos, offsets } from '../../pages/harmonicProof/simulation';

export interface End { readonly j: number; readonly i: number }

export class Borders {
  /** The distinct border sets met so far. */
  private readonly distinct: State[] = [];
  /** By level: index into `distinct`. */
  private readonly ids: number[] = [];
  private readonly comps = new Map<string, Composition>();

  constructor(readonly rule: readonly number[], readonly combo: string) {
    this.distinct.push(baseState([...rule], [...combo].map(Number)));
    this.ids.push(0);
  }

  /** Index of the level's border set among the distinct ones. */
  id(level: number): number {
    while (this.ids.length <= level) {
      const next = step(this.distinct[this.ids[this.ids.length - 1]]).state;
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
    for (let l = 1; l < this.ids.length; l++) {
      const first = this.ids.indexOf(this.ids[l]);
      if (first < l) return { start: first, length: l - first };
    }
    return null;
  }

  /** Levels built so far. */
  built(): number { return this.ids.length; }

  /** How many distinct border sets the levels built so far have. */
  distinctCount(): number { return this.distinct.length; }

  state(level: number): State { return this.distinct[this.id(level)]; }

  /** A level-(level + 1) supertile of this type, made from its level-`level` children. */
  composition(level: number, parent: HexType): Composition {
    const key = `${this.id(level)}.${parent}`;
    let c = this.comps.get(key);
    if (!c) this.comps.set(key, (c = compose(this.state(level), parent)));
    return c;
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
