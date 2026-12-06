/**
 * What the Hierarchies page asks of its worker, and the work itself.
 *
 * One worker serves one circuit at one height. It finds the circuit, walks
 * it on every tiling for the stacks it occurs in (`findStacks`), lists the
 * stacks of that height (`atHeight`), and then works out what each gives
 * with one and two layers removed (`resultOf`), in an order spread over the
 * list (`spread`), so the rows sent so far are a sample of it. It stops
 * after `sample` rows until asked for more.
 */
import { addressFromId, idOf, type HexType, type StrandState } from '../../core';
import { strandFrom, walkerOf, type Walker } from '../breakdowns/lift';
import { placedIn } from '../breakdowns/starts';
import { findCircuits } from '../repeats/circuit';
import { circuitThumb, type Thumb } from './drawing';
import { CAP, findStacks, resultOf, type Result, type WalkProgress } from './outcomes';
import { MOST_ABOVE, atHeight, ordered, spread, stackOf } from './stacks';

/** A tile and the edge a strand comes into it by, as the address machine takes it. */
export interface Place { readonly root: HexType; readonly id: string; readonly entry: number; readonly level: number }

/**
 * What a hierarchy gives when layers are removed (`resultOf`): a circuit,
 * a strand that leaves the top supertile (`open`) or passes the cap, no
 * strand through the edge the circuit comes in by (`none`), or nothing,
 * the circuit lying inside one supertile (`inside`).
 */
export interface Thing {
  readonly key: string;
  readonly kind: 'circuit' | 'open' | 'cap' | 'none' | 'inside';
  /** A circuit's tiles. */
  readonly size: number;
  readonly thumb: Thumb | null;
  /** For a circuit: one tile of it. */
  readonly place: Place | null;
}

/** One hierarchy with `layers` removed: the key of what it gives, and the highest level of the full stack that decides it. */
export interface RowPart {
  readonly result: string;
  readonly reach: number;
}

export interface Row { readonly at: number; readonly parts: readonly [RowPart, RowPart] }

export type Request =
  | { readonly type: 'open'; readonly subset: readonly number[]; readonly combo: string; readonly level: number; readonly tiles: number; readonly height: number | null; readonly sample: number }
  | { readonly type: 'more' }
  | { readonly type: 'stop' };

export type Reply =
  | { readonly type: 'circuit'; readonly leaf: HexType; readonly entry: number; readonly found: Place }
  | ({ readonly type: 'progress' } & WalkProgress)
  | { readonly type: 'stacks'; readonly texts: readonly string[]; readonly lowest: number; readonly height: number }
  | { readonly type: 'rows'; readonly rows: readonly Row[]; readonly things: readonly Thing[] }
  | { readonly type: 'idle'; readonly stopped: boolean }
  | { readonly type: 'error'; readonly error: string };

const placeOf = (st: StrandState): Place => {
  const path = st.address.path;
  return { root: path.length ? path[path.length - 1].parent : st.address.leaf, id: idOf(st.address), entry: st.entry, level: path.length };
};

/** The rows of one circuit's hierarchies, and the things met in them, each kept once. */
export class Rows {
  readonly walker: Walker;
  private readonly known = new Set<string>();
  private fresh: Thing[] = [];

  constructor(subset: readonly number[], combo: string, private readonly first: StrandState, private readonly tiles: number) {
    this.walker = walkerOf(subset, combo);
  }

  private part(r: Result | null): RowPart {
    const key = r ? r.key : 'inside';
    if (!this.known.has(key)) {
      this.known.add(key);
      const states = r?.end === 'circuit' ? strandFrom(this.walker, r.start, CAP)!.states : null;
      this.fresh.push({ key, kind: r ? r.end : 'inside', size: states ? states.length : 0, thumb: states && circuitThumb(this.walker, states), place: states && placeOf(r!.start) });
    }
    return { result: key, reach: r ? r.reach : 0 };
  }

  /** The row of the hierarchy with text `text`, at place `at` in the list. */
  row(at: number, text: string): Row {
    const placed = placedIn(this.walker, this.first, stackOf(text)!, this.tiles + 1).states;
    return { at, parts: [this.part(resultOf(this.walker, placed, 1)), this.part(resultOf(this.walker, placed, 2))] };
  }

  /** The things met since this was last called. */
  takeFresh(): Thing[] {
    const out = this.fresh;
    this.fresh = [];
    return out;
  }
}

/** The circuit of `tiles` tiles found in the level-`level` supertiles: its tiles in order. */
export function circuitOf(walker: Walker, level: number, tiles: number): StrandState[] {
  const [hit] = findCircuits({ subset: walker.subset, combo: walker.combo, level, length: tiles });
  if (!hit) throw new Error(`no circuit of ${tiles} tiles found in the level-${level} supertiles of ${walker.combo}`);
  return [...strandFrom(walker, { address: addressFromId(hit.root, hit.id), entry: hit.entry }, tiles + 1)!.states];
}

/**
 * Serves one 'open' request. `inbox` holds the requests that came after it;
 * `pause` gives them a chance to arrive, and `sleep` waits for the next.
 */
export async function serve(
  open: Extract<Request, { type: 'open' }>,
  inbox: Request[],
  post: (r: Reply) => void,
  pause: () => Promise<void>,
  sleep: () => Promise<void>,
): Promise<void> {
  const walker = walkerOf(open.subset, open.combo);
  const circuit = circuitOf(walker, open.level, open.tiles);
  post({ type: 'circuit', leaf: circuit[0].address.leaf, entry: circuit[0].entry, found: placeOf(circuit[0]) });

  let stopped = false, limit = open.sample;
  const read = (): void => {
    for (const m of inbox.splice(0)) {
      if (m.type === 'stop') stopped = true;
      else if (m.type === 'more') { stopped = false; limit = Infinity; }
    }
  };

  const walk = findStacks(walker, circuit, open.height, MOST_ABOVE);
  let found, last = Date.now();
  for (;;) {
    const step = walk.next();
    if (step.done) { found = step.value; break; }
    if (Date.now() - last < 120) continue;
    post({ type: 'progress', ...step.value });
    await pause();
    read();
    if (stopped) { post({ type: 'idle', stopped: true }); return; }
    last = Date.now();
  }
  const texts = atHeight(ordered(found.stacks), found.height);
  post({ type: 'stacks', texts, lowest: found.lowest, height: found.height });

  const rows = new Rows(open.subset, open.combo, circuit[0], open.tiles);
  const order = spread(texts.length);
  let next = 0, batch: Row[] = [];
  const flush = (): void => {
    if (batch.length) post({ type: 'rows', rows: batch, things: rows.takeFresh() });
    batch = [];
  };
  last = Date.now();
  let resting = false;
  for (;;) {
    read();
    if (stopped || next >= order.length || next >= limit) {
      flush();
      if (!resting) post({ type: 'idle', stopped: stopped && next < order.length });
      resting = true;
      await sleep();
      continue;
    }
    resting = false;
    batch.push(rows.row(order[next], texts[order[next]]));
    next++;
    if (Date.now() - last < 150) continue;
    flush();
    await pause();
    last = Date.now();
  }
}
