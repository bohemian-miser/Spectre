/**
 * Circuits read from the borders alone: the circuits closing in a type at a
 * level, and any circuit or arc taken down to its raw visits at a lower level.
 *
 * A raw visit at level f is one pass of the strand through a level-f
 * supertile: its slot path from the top, its type, and the border positions
 * it enters and leaves by. Nothing is cancelled.
 */
import { childType, type HexType } from '../../core';
import { compose, type Composition, type State } from '../period/period';

export interface RawVisit {
  /** Slot path from the top supertile down to this level-f piece. */
  readonly path: readonly number[];
  readonly type: HexType;
  readonly enter: number;
  readonly exit: number;
}

export class Unfolder {
  private readonly cache = new Map<string, Composition>();
  private readonly posOf = new Map<string, Map<number, number>>();
  constructor(readonly states: readonly State[]) {}

  comp(level: number, type: HexType): Composition {
    const k = `${level}.${type}`;
    let c = this.cache.get(k);
    if (!c) {
      c = compose(this.states[level - 1], type);
      this.cache.set(k, c);
      this.posOf.set(k, new Map(c.border.map((x, i) => [x.slot * 16777216 + x.pos, i])));
    }
    return c;
  }

  /** The child passes of an arc of a level-`level` T entered at border position `enter`: [slot, child enter, child exit]. */
  childPasses(level: number, T: HexType, enter: number): [number, number, number][] {
    const c = this.comp(level, T);
    const pos = this.posOf.get(`${level}.${T}`)!;
    const across = this.across(level, T);
    const out: [number, number, number][] = [];
    let x = c.border[enter];
    for (;;) {
      const kt = childType(T, x.slot)!;
      const exitPos = this.states[level - 1][kt].mate[x.pos];
      out.push([x.slot, x.pos, exitPos]);
      const k = x.slot * 16777216 + exitPos;
      if (pos.has(k)) return out;
      x = across.get(k)!;
    }
  }

  private readonly acrossCache = new Map<string, Map<number, { slot: number; pos: number }>>();
  private across(level: number, T: HexType): Map<number, { slot: number; pos: number }> {
    const k = `${level}.${T}`;
    let a = this.acrossCache.get(k);
    if (!a) {
      a = new Map();
      for (const [x, y] of this.comp(level, T).welds) {
        a.set(x.slot * 16777216 + x.pos, y);
        a.set(y.slot * 16777216 + y.pos, x);
      }
      this.acrossCache.set(k, a);
    }
    return a;
  }

  /**
   * The strand through child `slot` of a level-`level` T, which crosses that
   * child from its border position `enter` to `exit`, followed through T:
   * either the circuit it closes in T, as child passes starting with this
   * one, or the arc of T it lies on, by T's border positions.
   */
  lift(level: number, T: HexType, slot: number, enter: number, exit: number): { closed: true; passes: [number, number, number][] } | { closed: false; enter: number; exit: number } {
    this.comp(level, T);
    const pos = this.posOf.get(`${level}.${T}`)!;
    const across = this.across(level, T);
    const mate = (s: number, p: number) => this.states[level - 1][childType(T, s)!].mate[p];
    const passes: [number, number, number][] = [[slot, enter, exit]];
    let s = slot, p = exit, out = -1;
    for (;;) {
      const k = s * 16777216 + p;
      if (pos.has(k)) { out = pos.get(k)!; break; }
      const x = across.get(k);
      if (!x) throw new Error(`a strand ends inside a level-${level} ${T}`);
      if (x.slot === slot && x.pos === enter) return { closed: true, passes };
      passes.push([x.slot, x.pos, mate(x.slot, x.pos)]);
      s = x.slot; p = mate(x.slot, x.pos);
    }
    s = slot; p = enter;
    for (;;) {
      const k = s * 16777216 + p;
      if (pos.has(k)) return { closed: false, enter: pos.get(k)!, exit: out };
      const x = across.get(k);
      if (!x) throw new Error(`a strand ends inside a level-${level} ${T}`);
      s = x.slot; p = mate(x.slot, x.pos);
    }
  }

  /** The circuits closing in a level-`level` T: each as its child passes, cyclic. */
  circuits(level: number, T: HexType): [number, number, number][][] {
    const c = this.comp(level, T);
    return c.circuits.map((walk) => walk.map((x) => [x.slot, x.pos, this.states[level - 1][childType(T, x.slot)!].mate[x.pos]] as [number, number, number]));
  }

  /** Chords on a circuit given as child passes of a level-`level` T. */
  length(level: number, T: HexType, passes: readonly [number, number, number][]): number {
    return passes.reduce((a, [s, e]) => a + this.states[level - 1][childType(T, s)!].chords[e], 0);
  }

  /** Raw visits at level f of child passes of a level-`level` T (paths start with the child slot). */
  rawAt(level: number, T: HexType, passes: readonly [number, number, number][], f: number, out: RawVisit[] = [], prefix: number[] = []): RawVisit[] {
    for (const [s, e, x] of passes) {
      const kt = childType(T, s)!;
      const path = [...prefix, s];
      if (level - 1 === f) out.push({ path, type: kt, enter: e, exit: x });
      else this.rawAt(level - 1, kt, this.childPasses(level - 1, kt, e), f, out, path);
    }
    return out;
  }
}
