/**
 * The Meta Explorer's worker: builds meshes, places supertiles and moves
 * the anchor (`engine.ts`), so the page's thread only draws.
 *
 * A view is answered level by level, the level shown first, pausing between
 * meshes so that an anchor request or a newer view is not kept waiting.
 */
import { HEX_TYPES } from '../../../core';
import { MetaEngine } from './engine';
import type { FromWorker, ToWorker } from './protocol';

type Scope = { onmessage: ((e: MessageEvent<ToWorker>) => void) | null; postMessage(m: FromWorker, transfer?: Transferable[]): void };
const scope = globalThis as unknown as Scope;
const post = (m: FromWorker): void => scope.postMessage(m);
const pause = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

let engine: MetaEngine | null = null;
let anchor = 0;
let next: Extract<ToWorker, { type: 'view' }> | null = null;
let running = false;
/** What the page holds, per level: mesh keys and supertile keys. */
const meshes = new Map<number, Set<string>>();
const held = new Map<number, Set<string>>();

function forget(L: number): void {
  for (const m of [meshes, held]) for (const k of [...m.keys()]) if (k < L - 1 || k > L + 1) m.delete(k);
}

async function show(e: MetaEngine, v: Extract<ToWorker, { type: 'view' }>): Promise<void> {
  const L = Math.floor(v.level);
  e.setLevel(L);
  forget(L);
  // another line style or size: every mesh is sent again and replaces the one the page has
  if (e.setStyle(v.straight, v.unit)) meshes.clear();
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
      meshes.clear(); held.clear(); next = null; anchor = 0;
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
    } else {
      next = m;
      void pump();
    }
  } catch (err) {
    post({ type: 'error', error: err instanceof Error ? err.message : String(err) });
  }
};
