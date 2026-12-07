/**
 * The Meta Explorer's worker: builds meshes, places supertiles and moves
 * the anchor (`engine.ts`), so the page's thread only draws.
 *
 * A view is answered level by level, the level shown first, pausing between
 * meshes so that an anchor request or a newer view is not kept waiting.
 */
import { HEX_TYPES } from '../../../core';
import { traceSeedOf, worldChainOf } from '../explorerLink';
import type { Placed } from '../layout';
import { MetaEngine } from './engine';
import { Follower } from './followEngine';
import type { FromWorker, ToWorker } from './protocol';

type Scope = { onmessage: ((e: MessageEvent<ToWorker>) => void) | null; postMessage(m: FromWorker, transfer?: Transferable[]): void };
const scope = globalThis as unknown as Scope;
const post = (m: FromWorker): void => scope.postMessage(m);
const pause = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

let engine: MetaEngine | null = null;
let follower: Follower | null = null;
/** The supertiles the page holds, per level, as placed. */
const viewed = new Map<number, readonly Placed[]>();
let walked = 0;
let anchor = 0;
let next: Extract<ToWorker, { type: 'view' }> | null = null;
let running = false;
/** What the page holds, per level: mesh keys and supertile keys. */
const meshes = new Map<number, Set<string>>();
const held = new Map<number, Set<string>>();

function forget(L: number): void {
  for (const m of [meshes, held, viewed]) for (const k of [...m.keys()]) if (k < L - 1 || k > L + 1) m.delete(k);
}

/** The trail over what the page holds, for the given levels (all held if none are given). */
function postTrail(levels?: readonly number[]): void {
  if (!follower) return;
  if (!follower.has()) { post({ type: 'trail', id: 0, walk: walked, status: 'walking', lines: 0, tau: [0, 0], levels: [] }); return; }
  const out = (levels ?? [...viewed.keys()]).filter((l) => viewed.has(l)).map((l) => follower!.level(l, viewed.get(l)!));
  const s = follower.state();
  scope.postMessage({ type: 'trail', id: s.id, walk: walked, status: s.status, lines: s.lines, tau: s.tau, levels: out }, out.map((l) => l.verts.buffer));
}

async function show(e: MetaEngine, v: Extract<ToWorker, { type: 'view' }>): Promise<void> {
  const L = Math.floor(v.level);
  e.setLevel(L);
  forget(L);
  // drawn at another size: every mesh is sent again and replaces the one the page has
  if (e.setSize(v.unit)) meshes.clear();
  post({ type: 'tracks', anchor, ok: true, tracks: e.tracks() });
  for (const l of [L, L + 1, L - 1]) {
    if (l < 0) continue;
    // a newer view replaces the work for the levels either side
    if (l !== L && next) return;
    let placed;
    try {
      // the camera at that level: this one's, or the nearest moment of the level above or below
      const cam = e.camera(l === L ? v.level : l < L ? L - 1e-9 : l, v.offset, v.unit);
      placed = e.around(l, cam, v.width, v.height, v.unit);
    } catch {
      continue;
    }
    const sent = meshes.get(l) ?? new Set<string>();
    meshes.set(l, sent);
    for (const T of HEX_TYPES) {
      if (!placed.some((p) => p.node.type === T) || sent.has(e.meshKey(l, T))) continue;
      const mesh = e.mesh(l, T);
      sent.add(mesh.key);
      post({ type: 'mesh', level: l, mesh });
      await pause();
      if (engine !== e) return;
    }
    const started = performance.now();
    const have = held.get(l) ?? new Set<string>();
    const add = placed.filter((p) => !have.has(p.key)).map((p) => e.instance(l, p));
    held.set(l, new Set(placed.map((p) => p.key)));
    post({ type: 'instances', level: l, keep: placed.map((p) => p.key), add, ms: performance.now() - started });
    viewed.set(l, placed);
    if (follower?.has()) postTrail([l]);
    post({ type: 'ready', level: l, seq: v.seq });
    if (e.takeCacheChange()) post({ type: 'cache', items: e.cached() });
    await pause();
    if (engine !== e) return;
  }
}

async function pump(): Promise<void> {
  if (running) return;
  running = true;
  try {
    while (next && engine) {
      const v = next;
      next = null;
      await show(engine, v);
      if (!next) post({ type: 'idle', seq: v.seq });
    }
  } catch (err) {
    post({ type: 'error', error: err instanceof Error ? err.message : String(err) });
  } finally {
    running = false;
  }
}

scope.onmessage = (event) => {
  const m = event.data;
  try {
    if (m.type === 'init') {
      engine = new MetaEngine({ rule: m.rule, combo: m.combo, unit: m.unit });
      follower = new Follower(engine);
      meshes.clear(); held.clear(); viewed.clear(); next = null; anchor = 0; walked = 0;
      post({ type: 'tracks', anchor, ok: true, tracks: engine.tracks() });
    } else if (!engine) {
      return;
    } else if (m.type === 'anchor') {
      const ok = engine.reanchor(m.level, m.offset, m.next, m.unit);
      anchor = m.id;
      post({ type: 'tracks', anchor, ok, tracks: engine.tracks() });
    } else if (m.type === 'reset') {
      engine.reset();
      anchor = m.id;
      post({ type: 'tracks', anchor, ok: true, tracks: engine.tracks() });
    } else if (m.type === 'pick') {
      if (follower?.pick(m.level, m.key, m.loop, m.index, m.f)) postTrail();
    } else if (m.type === 'walk') {
      follower?.walk(m.level, m.amount, m.hold);
      walked = m.seq;
      postTrail();
    } else if (m.type === 'where') {
      const tile = engine.tileUnder(m.level, m.offset, m.unit);
      const line = follower?.startLine() ?? null;
      post({
        type: 'where', id: m.id,
        view: tile ? { chain: worldChainOf(engine.chain, tile.node), exact: tile.exact } : null,
        trace: line ? { chain: worldChainOf(engine.chain, line.node), seed: traceSeedOf(engine.borders, line) } : null,
      });
    } else if (m.type === 'clearTrail') {
      follower?.clear();
      postTrail();
    } else {
      next = m;
      void pump();
    }
  } catch (err) {
    post({ type: 'error', error: err instanceof Error ? err.message : String(err) });
  }
};
