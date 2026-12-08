/**
 * The Climb page's worker: builds levels and climbs (`model.ts`), so the
 * page's thread only draws. Levels go out one at a time, with a pause
 * between, so that a newer request is not kept waiting.
 */
import { lineKey, type Climb } from '../../lib/hierarchy/graph';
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
let climb: { id: number; climb: Climb } | null = null;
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
      post({ type: 'tiles', combo: m.combo, level, tiles });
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
        climb = { id: req.id, climb: model.climb(req.start, req.pick) };
        post({ type: 'column', id: req.id, column: columnOf(climb.climb.levels[0]) });
      }
      const c = climb.climb;
      if (c.top >= req.top || c.done) {
        post({ type: 'climbed', id: req.id, top: c.top, done: c.done, fate: model.fate(c.start) });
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
      model = new ClimbModel(m.rule, m.combo);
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
      const p = climb.climb.path(m.end.level, key, BigInt(m.index), m.end.closes);
      post({ type: 'path', id: m.id, end: m.end, index: m.index, steps: p.lines.map((line, i) => ({ line, link: p.links[i] })) });
    } else if (m.type === 'supertile' && model) {
      const s = model.supertile(m.level, m.parent, m.end, m.from, m.unit);
      post({ type: 'supertile', id: m.id, supertile: s }, [s.mesh.verts.buffer, s.mesh.index.buffer, s.mesh.piece.buffer]);
    }
  } catch (err) { fail(err); }
};
