/**
 * The Climb page's worker: builds levels and climbs (`model.ts`), so the
 * page's thread only draws. Levels go out one at a time, with a pause
 * between, so that a newer request is not kept waiting.
 */
import { piecesBelow } from '../../lib/hierarchy/climb';
import { lineKey, type Climb, type EndKind, type Onward } from '../../lib/hierarchy/graph';
import { ClimbModel, columnOf } from './model';
import type { FromWorker, ToWorker } from './protocol';

type Scope = { onmessage: ((e: MessageEvent<ToWorker>) => void) | null; postMessage(m: FromWorker, transfer?: Transferable[]): void };
const scope = globalThis as unknown as Scope;
const post = (m: FromWorker, transfer: Transferable[] = []): void => scope.postMessage(m, transfer);
const pause = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

let model: ClimbModel | null = null;
let sent = -1;
let want = -1;
let building = false;
/** The climb, and its ways on per kind of end as last counted (at its top then). */
let climb: { id: number; climb: Climb; onward: Partial<Record<EndKind, Onward>> } | null = null;
let climbWant: Extract<ToWorker, { type: 'climb' }> | null = null;
let climbing = false;

async function build(): Promise<void> {
  if (building) return;
  building = true;
  try {
    while (model && sent < want) {
      const m = model;
      const level = sent + 1;
      const tiles = m.tiles(level);
      if (m !== model) continue;
      post({ type: 'tiles', combo: m.combo, depoked: m.depoked, corners: m.corners, level, tiles });
      sent = level;
      await pause();
    }
  } finally { building = false; }
}

async function climbOn(): Promise<void> {
  if (climbing) return;
  climbing = true;
  try {
    while (model && climbWant) {
      const req = climbWant;
      if (!climb || climb.id !== req.id) {
        climb = { id: req.id, climb: model.climb(req.start, req.pick), onward: {} };
        post({ type: 'column', id: req.id, column: columnOf(climb.climb.levels[0]) });
      }
      const c = climb.climb;
      if (c.top >= req.top || c.done) {
        post({ type: 'climbed', id: req.id, top: c.top, done: c.done, fate: model.fate(c.start) });
        climb.onward = model.onward(c);
        const kinds: Partial<Record<EndKind, [number, [string, string][]][]>> = {};
        for (const [k, on] of Object.entries(climb.onward) as [EndKind, Onward][]) kinds[k] = [...on].map(([l, m]) => [l, [...m].map(([key, n]) => [key, n.toString()])]);
        post({ type: 'onward', id: req.id, top: c.top, kinds });
        if (climbWant === req) climbWant = null;
        continue;
      }
      post({ type: 'column', id: req.id, column: columnOf(c.step()) });
      await pause();
    }
  } finally { climbing = false; }
}

function fail(err: unknown): void {
  post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
}

scope.onmessage = (event) => {
  const m = event.data;
  try {
    if (m.type === 'combo') {
      model = new ClimbModel(m.rule, m.combo, m.depoked, m.corners);
      sent = -1; want = -1; climb = null; climbWant = null;
    } else if (m.type === 'build') {
      want = Math.max(want, m.upTo);
      build().catch(fail);
    } else if (m.type === 'climb') {
      climbWant = m;
      climbOn().catch(fail);
    } else if (m.type === 'path') {
      if (!climb || climb.id !== m.id) return;
      const key = lineKey({ type: m.end.type, low: m.end.index });
      const on = climb.onward[m.kind];
      if (!on) return;
      const p = climb.climb.wholePath(m.end.level, key, BigInt(m.index), m.end.closes, m.kind, on);
      post({ type: 'path', id: m.id, end: m.end, index: m.index, kind: m.kind, steps: p.lines.map((line, i) => ({ line, ...p.steps[i] })), last: p.end });
    } else if (m.type === 'full' && model?.depoked) {
      post({ type: 'full', line: m.line, lines: model.fullLines(m.line) });
    } else if (m.type === 'pieces' && model) {
      const below = piecesBelow(model.borders, m.line.level, m.line.type, m.line.low);
      post({ type: 'pieces', id: m.id, line: m.line, levels: [...below].map(([level, lines]) => ({ level, lines: [...lines.values()].map((x) => ({ type: x.type, low: x.low, count: x.count.toString() })) })) });
    }
  } catch (err) { fail(err); }
};
