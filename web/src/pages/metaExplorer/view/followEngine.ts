/**
 * The worker's side of following a strand: the trail (`follow.ts`) over the
 * engine's own meshes, and what the page needs to draw it.
 *
 * A trail segment is a segment of a strand or circuit of a placed
 * supertile, cut where the trail starts and ends, in the same packed form
 * as the meshes (`VERTEX_FLOATS` per vertex, both position sets), already
 * placed in the level's frame. The third meta float is the trail coordinate
 * of that end instead of a line index; the page colours by it.
 */
import { circuitPieces, down } from '../../../lib/hierarchy/climb';
import { chainNode, childOf, nodeKey, type Node } from '../address';
import { Trail, posAt, reversed, seat, type Line, type Lit, type Pos, type StrandSource, type TrailStatus } from '../follow';
import type { Placed } from '../layout';
import type { Pt } from '../scene';
import { VERTEX_FLOATS, type CircuitStat, type MetaEngine } from './engine';
import type { CacheLit, ChainLine } from './protocol';
import { fromXf, toXf, xfX, xfY, type Xf } from './local';

export interface TrailLevel {
  readonly level: number;
  /** Four vertices per segment. */
  readonly verts: Float32Array;
  readonly segments: number;
  /** The head at t = 0 and at t = 1, in the level's frame; null where the strand has no line at this level or the head's supertile is not laid out. */
  readonly head: { readonly from: Pt; readonly to: Pt } | null;
}

export interface TrailState {
  /** Counts the picks: a new trail has a new id. */
  readonly id: number;
  readonly status: TrailStatus;
  readonly lines: number;
  /** The trail coordinate at the tail and at the head. */
  readonly tau: readonly [number, number];
  /** The part drawn wider, as trail coordinates; null for none. */
  readonly mark: readonly [number, number] | null;
  /** In the Depoked mode, the circuit the line picked is on (`MetaEngine.climbCircuit`); null otherwise. */
  readonly circuit: CircuitStat | null;
}

/** One segment of `TrailLevel.verts`: both ends at t = 0 and at t = 1 (ax, ay, bx, by) and the trail coordinate at each end. */
export function trailSegment(verts: Float32Array, i: number): { from: [number, number, number, number]; to: [number, number, number, number]; tau: [number, number] } {
  const o = i * 4 * VERTEX_FLOATS;
  return {
    from: [verts[o], verts[o + 1], verts[o + 2], verts[o + 3]],
    to: [verts[o + 4], verts[o + 5], verts[o + 6], verts[o + 7]],
    tau: [verts[o + 10], verts[o + 2 * VERTEX_FLOATS + 10]],
  };
}

const lerp = (xy: Float64Array, f: number, k: number): number => {
  const i = Math.min(xy.length / 2 - 2, Math.max(0, Math.floor(f)));
  return xy[2 * i + k] + (xy[2 * i + 2 + k] - xy[2 * i + k]) * (f - i);
};

/** Links of a circuit's climb taken at a time, between other work. */
export const CLIMB_LINKS = 8;

export class Follower {
  private trail: Trail | null = null;
  /** The line drawn wider. */
  private mark: Line | null = null;
  private id = 0;
  /** In the Depoked mode, for the line picked: its circuit (`MetaEngine.climbCircuit`) and a tile on it (`tileOn`). */
  private circuit: CircuitStat | null = null;
  /** Where the climb to the circuit has got to, while it goes on. */
  private climbAt: Pos | null = null;
  private tile: Line | null = null;
  /** The raw lines, for a lit line of the chain (`light`). */
  private readonly src: StrandSource;
  /** What the trail walks: the source it was started on (`MetaEngine.followSource`). */
  private walked: StrandSource;

  /**
   * The trail is kept against the engine's first chain, which names a
   * supertile the same wherever the root has moved to; nodes are rewritten
   * (`toFirst`, `fromFirst`) where the trail meets the layouts.
   */
  constructor(private readonly engine: MetaEngine) {
    this.src = { chain: engine.firstChain, borders: engine.borders, lines: (level, type) => engine.lines(level, type) };
    this.walked = this.src;
  }

  /**
   * Start a trail at point index `f` of a strand (or closed circuit) of the
   * level-(level + 1) supertile `key`, walking toward the nearer end of the
   * child line it is on. False if the layout does not hold that supertile.
   */
  pick(level: number, key: string, loop: boolean, index: number, f: number): boolean {
    const placed = this.engine.tiling.morph(level).layout.byKey.get(key);
    if (!placed) return false;
    const src = this.engine.followSource();
    const lines = src.lines(level, placed.node.type);
    if (!(loop ? lines.loops : lines.strands)[index]) return false;
    const at = posAt(src, level, this.engine.toFirst(level + 1, placed.node), loop, index, f);
    this.walked = src;
    this.trail = new Trail(src, at.u >= 0.5 ? at : { ...reversed(at), u: 1 - at.u });
    this.mark = null;
    this.id++;
    // in the Depoked mode: the circuit it is on, and a tile of it for the Explorer
    this.climbAt = this.engine.depokeMode ? at : null;
    this.circuit = this.engine.depokeMode ? { kind: 'climbing', above: at.level + 1 } : null;
    this.climbOn(CLIMB_LINKS);
    this.tile = this.engine.depokeMode ? this.engine.tileOn(at) : null;
    return true;
  }

  /** Light a line of the first chain as a trail that is not walked (`ChainLine`); null clears the trail. */
  light(c: ChainLine | null): void {
    if (!c) { this.clear(); return; }
    const { chain } = this.src, borders = this.engine.borders;
    const out: Line[] = [];
    // a line of a level-`level` node walked from border position a, as its level-`from` lines in order
    const lines = (level: number, node: Node, a: number): void => {
      if (level === c.from) { out.push({ level, node, a, b: borders.state(level)[node.type].mate[a] }); return; }
      for (const p of down(borders, level - 1, node.type, a)) lines(level - 1, childOf(chain, level, node, p.slot)!, p.p);
    };
    const top = chainNode(chain, c.top);
    if (c.closes) for (const p of circuitPieces(borders, c.top - 1, top.type, c.index)) lines(c.top - 1, childOf(chain, c.top, top, p.slot)!, p.p);
    else lines(c.top, top, c.index);
    const at = out.findIndex((l) => nodeKey(l.node) === '' && Math.min(l.a, l.b) === c.mark);
    this.walked = this.src;
    this.circuit = null;
    this.climbAt = null;
    this.tile = null;
    this.trail = Trail.over(this.src, out, Math.max(0, at), c.closes);
    // counted in the lines of the top level, so that zooming up to it does not renumber the trail
    this.trail.keepAt(c.closes ? c.top - 1 : c.top);
    this.mark = at >= 0 ? out[at] : null;
    this.id++;
  }

  clear(): void { this.trail = null; this.mark = null; this.circuit = null; this.climbAt = null; this.tile = null; }

  /** Whether the climb to the picked line's circuit is still going on. */
  climbing(): boolean { return this.climbAt !== null; }

  /** `links` more links of the climb to the picked line's circuit; true if the stat changed. */
  climbOn(links: number): boolean {
    if (!this.climbAt) return false;
    const r = this.engine.climbCircuit(this.climbAt, links);
    if (r.stat) { this.circuit = r.stat; this.climbAt = null; return true; }
    const above = r.at.level + 1, was = this.circuit?.kind === 'climbing' ? this.circuit.above : -1;
    this.climbAt = r.at;
    if (above === was) return false;
    this.circuit = { kind: 'climbing', above };
    return true;
  }

  /** A tile of the strand picked in the Depoked mode and its full line there; otherwise the trail's start (`startLine`). */
  tileLine(): Line | null { return this.tile ?? this.startLine(); }

  /** The line of a tile the trail starts on, walked the way the trail goes; null with no trail. */
  startLine(): Line | null {
    const s = this.trail?.startAt(0);
    return s ? { level: 0, node: s.node, a: s.a, b: s.b } : null;
  }

  /** Walk the head on by `amount` lines of a level; `hold` as `Trail.hold`. */
  walk(level: number, amount: number, hold: number | null): void {
    if (!this.trail) return;
    this.trail.hold = hold;
    this.trail.advance(level, amount);
  }

  state(): TrailState {
    const t = this.trail;
    return t ? { id: this.id, status: t.status, lines: t.lines, tau: t.tauRange(), mark: this.mark ? t.tauOf(this.mark) : null, circuit: this.circuit } : { id: this.id, status: 'walking', lines: 0, tau: [0, 0], mark: null, circuit: null };
  }

  has(): boolean { return this.trail !== null; }

  /** The lines of the metatiles of each level up to `highest` that the trail passes through (`Trail.linesByLevel`). */
  litLines(highest: number): CacheLit[] {
    const out: CacheLit[] = [];
    if (!this.trail) return out;
    for (const [level, byType] of this.trail.linesByLevel(highest)) {
      for (const [type, lows] of byType) out.push({ level, type, lows: [...lows].sort((a, b) => a - b) });
    }
    return out;
  }

  /** The trail over the given supertiles of a level, and its head there. */
  level(level: number, placed: readonly Placed[]): TrailLevel {
    const trail = this.trail;
    if (!trail) return { level, verts: new Float32Array(0), segments: 0, head: null };
    const sim = this.engine.tiling.morph(level).sim;
    const runs: { lit: Lit; from: Xf; to: Xf; p: Placed }[] = [];
    let segments = 0;
    for (const p of placed) {
      const lits = trail.litIn(level, this.engine.toFirst(level + 1, p.node));
      if (lits.length === 0) continue;
      const from = fromXf(p), to = toXf(sim, p);
      for (const lit of lits) {
        runs.push({ lit, from, to, p });
        segments += Math.max(1, Math.ceil(lit.f1) - Math.floor(lit.f0));
      }
    }
    const verts = new Float32Array(segments * 4 * VERTEX_FLOATS);
    let n = 0;
    const a = [0, 0, 0, 0], b = [0, 0, 0, 0];
    for (const { lit, from, to, p } of runs) {
      const lines = this.walked.lines(level, p.node.type);
      const line = (lit.loop ? lines.loops : lines.strands)[lit.index];
      // a turn drawn to where the line it joins is (`turnsOf`)
      const goal = lit.loop ? this.engine.turnsOf(level, p).get(lit.index) : undefined;
      const point = (f: number, out: number[]): void => {
        const x0 = lerp(line.from, f, 0), y0 = lerp(line.from, f, 1), x1 = goal ? goal.x : lerp(line.to, f, 0), y1 = goal ? goal.y : lerp(line.to, f, 1);
        out[0] = xfX(from, x0, y0); out[1] = xfY(from, x0, y0); out[2] = xfX(to, x1, y1); out[3] = xfY(to, x1, y1);
      };
      const tauAt = (f: number): number => (lit.f1 > lit.f0 ? lit.tau0 + ((f - lit.f0) / (lit.f1 - lit.f0)) * (lit.tau1 - lit.tau0) : lit.tau0);
      let f = lit.f0;
      point(f, a);
      while (f < lit.f1) {
        const g = Math.min(lit.f1, Math.floor(f) + 1);
        point(g, b);
        if (line.gaps?.[Math.floor(f)]) { a[0] = b[0]; a[1] = b[1]; a[2] = b[2]; a[3] = b[3]; f = g; continue; }
        for (let k = 0; k < 4; k++) {
          const o = (n * 4 + k) * VERTEX_FLOATS;
          verts[o] = a[0]; verts[o + 1] = a[1]; verts[o + 2] = b[0]; verts[o + 3] = b[1];
          verts[o + 4] = a[2]; verts[o + 5] = a[3]; verts[o + 6] = b[2]; verts[o + 7] = b[3];
          verts[o + 8] = k >> 1; verts[o + 9] = k & 1 ? 1 : -1;
          verts[o + 10] = tauAt(k >> 1 ? g : f);
        }
        n++;
        a[0] = b[0]; a[1] = b[1]; a[2] = b[2]; a[3] = b[3];
        f = g;
      }
    }
    return { level, verts: n === segments ? verts : verts.slice(0, n * 4 * VERTEX_FLOATS), segments: n, head: this.head(level) };
  }

  private head(level: number): TrailLevel['head'] {
    const h = this.trail!.headAt(level);
    if (!h) return null;
    const s = seat(this.walked, h);
    const m = this.engine.tiling.morph(level);
    // the head may have run on past what the view has laid out
    const p = this.engine.locate(level + 1, this.engine.fromFirst(level + 1, s.parent));
    if (!p) return null;
    const lines = this.walked.lines(level, s.parent.type);
    const line = (s.loop ? lines.loops : lines.strands)[s.index];
    const from = fromXf(p), to = toXf(m.sim, p);
    const goal = s.loop ? this.engine.turnsOf(level, p).get(s.index) : undefined;
    const x0 = lerp(line.from, s.f, 0), y0 = lerp(line.from, s.f, 1), x1 = goal ? goal.x : lerp(line.to, s.f, 0), y1 = goal ? goal.y : lerp(line.to, s.f, 1);
    return { from: { x: xfX(from, x0, y0), y: xfY(from, x0, y0) }, to: { x: xfX(to, x1, y1), y: xfY(to, x1, y1) } };
  }
}
