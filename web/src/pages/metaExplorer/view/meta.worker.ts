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
import { MetaEngine, REROOT_AT } from './engine';
import { CLIMB_LINKS, Follower } from './followEngine';
import type { FromWorker, ToWorker, TrailMessage } from './protocol';

type Scope = { onmessage: ((e: MessageEvent<ToWorker>) => void) | null; postMessage(m: FromWorker, transfer?: Transferable[]): void };
const scope = globalThis as unknown as Scope;
const post = (m: FromWorker): void => scope.postMessage(m);
const pause = (): Promise<void> => new Promise((done) => setTimeout(done, 0));
/** Supertiles placed and coloured between pauses, and sent in one message. */
const CHUNK = 500;

let engine: MetaEngine | null = null;
let follower: Follower | null = null;
/** The supertiles the page holds, per level, as placed. */
const viewed = new Map<number, readonly Placed[]>();
let walked = 0;
let anchor = 0;
let next: Extract<ToWorker, { type: 'view' }> | null = null;
let running = false;
/**
 * The page drops levels by its own rule and says so (`dropped`). `drops` is
 * the last such it has told of: every message about a level carries it, so
 * the page can tell what was sent before the worker knew. `stale` stops the
 * view being answered, which is then answered again from the start.
 */
let drops = 0;
let stale = false;
/** What the page holds, per level: mesh keys and supertile keys. */
const meshes = new Map<number, Set<string>>();
const held = new Map<number, Set<string>>();
/** The meshes the page has been told the candidate morph of (or that it is refused), per level. */
const knotted = new Map<number, Set<string>>();

function forget(L: number): void {
  for (const m of [meshes, held, viewed, knotted]) for (const k of [...m.keys()]) if (k < L - 1 || k > L + 1) m.delete(k);
}

/** The trail over what the page holds, for the given levels (all held if none are given). */
/** The trail over the levels the page holds (or those given), as a message. */
function trailMessage(f: Follower, levels?: readonly number[]): TrailMessage {
  if (!f.has()) return { type: 'trail', id: 0, walk: walked, status: 'walking', lines: 0, tau: [0, 0], mark: null, circuit: null, levels: [] };
  const out = (levels ?? [...viewed.keys()]).filter((l) => viewed.has(l)).map((l) => f.level(l, viewed.get(l)!));
  const s = f.state();
  return { type: 'trail', id: s.id, walk: walked, status: s.status, lines: s.lines, tau: s.tau, mark: s.mark, circuit: s.circuit, levels: out };
}

function postTrail(levels?: readonly number[]): void {
  if (!follower) return;
  const m = trailMessage(follower, levels);
  scope.postMessage(m, m.levels.map((l) => l.verts.buffer));
}

/**
 * The candidate morph of each mesh of a level the page holds, one at a time
 * after the level is drawn with the page's own morph. False if a newer view
 * or another combination has come meanwhile.
 */
async function sendKnots(e: MetaEngine, l: number, placed: readonly Placed[]): Promise<boolean> {
  const done = knotted.get(l) ?? new Set<string>();
  knotted.set(l, done);
  for (const T of HEX_TYPES) {
    const key = e.meshKey(l, T);
    if (!placed.some((p) => p.node.type === T) || done.has(key) || !meshes.get(l)?.has(key)) continue;
    const r = await e.knots(l, T);
    if (engine !== e || next || stale) return false;
    if (!r) continue;
    done.add(key);
    post({ type: 'knots', level: l, key, morph: e.morph(), knots: r.ok ? r.knots : null, why: r.ok ? null : r.why, drops });
    await pause();
    if (engine !== e || next || stale) return false;
  }
  return true;
}

async function show(e: MetaEngine, v: Extract<ToWorker, { type: 'view' }>): Promise<void> {
  const L = Math.floor(v.level);
  e.setLevel(L);
  forget(L);
  // drawn at another size: every mesh is sent again and replaces the one the page has
  // another size or line style: the meshes are sent again and replace the ones the page has, and the trail, drawn from them, follows
  // a trail walks the lines of one mode: another mode ends it
  const remoded = e.setDepoke(v.depoke);
  if (remoded && follower?.has()) { follower.clear(); postTrail(); }
  // and colours other lines: every supertile is sent again
  if (remoded) held.clear();
  const restyled = [e.setSize(v.unit), e.setStraight(v.straight), remoded].some(Boolean);
  if (restyled) { meshes.clear(); knotted.clear(); }
  // far from the root: move the root under the camera, and send everything the page holds again in the new frames, at once
  const here = e.camera(v.level, v.offset, v.unit);
  if (Math.hypot(here.x, here.y) > REROOT_AT && e.reroot(L, here)) {
    const levels = [];
    for (const l of [...held.keys()]) {
      try {
        const cam = e.camera(l === L ? v.level : l < L ? L - 1e-9 : l, v.offset, v.unit);
        const placed = e.around(l, cam, v.width, v.height, v.unit);
        levels.push({ level: l, keep: placed.map((p) => p.key), add: placed.map((p) => e.instance(l, p)) });
        held.set(l, new Set(placed.map((p) => p.key)));
        viewed.set(l, placed);
      } catch {
        levels.push({ level: l, keep: [], add: [] });
        held.delete(l);
        viewed.delete(l);
      }
    }
    // the trail is drawn in the same frames: it goes in the same message
    const trail = follower?.has() ? trailMessage(follower) : null;
    scope.postMessage({ type: 'rebase', anchor, tracks: e.tracks(), levels, trail, drops }, trail ? trail.levels.map((l) => l.verts.buffer) : []);
  } else {
    post({ type: 'tracks', anchor, ok: true, tracks: e.tracks() });
  }
  // a plain zoom stays on its level, and may take in a great many supertiles: the levels either side are not prepared
  for (const l of v.plain ? [L] : [L, L + 1, L - 1]) {
    if (l < 0) continue;
    // a newer view replaces the work for the levels either side
    if (l !== L && next) return;
    let placed, cam;
    try {
      // the camera at that level: this one's, or the nearest moment of the level above or below
      cam = e.camera(l === L ? v.level : l < L ? L - 1e-9 : l, v.offset, v.unit);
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
      post({ type: 'mesh', level: l, mesh, drops });
      await pause();
      // another combination, or a newer view: that one asks for what it needs, and what is built is kept
      if (engine !== e || next || stale) return;
    }
    // what the page holds of this level, less what has left the view; then the new ones, nearest first, a chunk at a time
    const have = held.get(l) ?? new Set<string>();
    const wanted = new Set(placed.map((p) => p.key));
    for (const k of [...have]) if (!wanted.has(k)) have.delete(k);
    held.set(l, have);
    const todo = placed.filter((p) => !have.has(p.key));
    if (todo.length > CHUNK) {
      const far = (p: (typeof placed)[number]): number => (p.at.a + p.at.b / 2 - centre.x) ** 2 + ((p.at.b * Math.sqrt(3)) / 2 - centre.y) ** 2;
      const centre = e.centreAbove(l, cam);
      todo.sort((p, q) => far(p) - far(q));
    }
    for (let i = 0, first = true; first || i < todo.length; i += CHUNK, first = false) {
      const started = performance.now();
      const add = todo.slice(i, i + CHUNK).map((p) => e.instance(l, p));
      for (const a of add) have.add(a.key);
      post({ type: 'instances', level: l, keep: first ? [...wanted] : null, add, total: placed.length, ms: performance.now() - started, drops });
      if (i + CHUNK < todo.length) {
        await pause();
        // another combination, or a newer view: that one goes on from what has been sent
        if (engine !== e || next || stale) return;
      }
    }
    viewed.set(l, placed);
    if (follower?.has()) postTrail([l]);
    post({ type: 'ready', level: l, seq: v.seq, drops });
    if (!(await sendKnots(e, l, placed))) return;
    if (e.takeCacheChange()) post({ type: 'cache', items: e.cached() });
    await pause();
    if (engine !== e || stale) return;
  }
  if (restyled && follower?.has()) postTrail();
}

/**
 * Works out the strands the engine has not finished with, a slice at a time,
 * whenever no view is being answered, for as long as there are any. The
 * page is told which supertiles changed colour and how many strands are left.
 */
/** Climbs the picked line to its circuit a few links at a time, whenever no view is being answered, and sends the trail when the stat changes. */
async function climbCircuits(e: MetaEngine): Promise<void> {
  while (engine === e) {
    if (running || next || !follower?.climbing()) { await new Promise((done) => setTimeout(done, 40)); continue; }
    try {
      if (follower.climbOn(CLIMB_LINKS)) postTrail();
    } catch (err) {
      follower.clear();
      post({ type: 'error', error: err instanceof Error ? err.message : String(err) });
    }
    await pause();
  }
}

async function walkStrands(e: MetaEngine): Promise<void> {
  let told = -1;
  while (engine === e) {
    if (running || next || e.strandsWaiting() === 0) {
      if (e.strandsWaiting() === 0 && told !== 0) { told = 0; post({ type: 'colours', list: [], waiting: 0 }); }
      await new Promise((done) => setTimeout(done, 40));
      continue;
    }
    const changed = e.resolveStrands(20_000, 12).filter((c) => held.get(c.level)?.has(c.key));
    const waiting = e.strandsWaiting();
    if (changed.length > 0 || waiting !== told) {
      told = waiting;
      scope.postMessage({ type: 'colours', list: changed, waiting }, changed.map((c) => c.colours.buffer));
    }
    await pause();
  }
}

async function pump(): Promise<void> {
  if (running) return;
  running = true;
  try {
    while (next && engine) {
      const v = next;
      next = null;
      // answered again from the start if the page dropped a level meanwhile
      do { stale = false; await show(engine, v); } while (stale && !next && engine);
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
      engine = new MetaEngine({ rule: m.rule, combo: m.combo, unit: m.unit, chain: m.chain, focus: m.focus, depoke: m.depoke });
      void walkStrands(engine);
      void climbCircuits(engine);
      follower = new Follower(engine);
      meshes.clear(); held.clear(); viewed.clear(); knotted.clear(); next = null; anchor = 0; walked = 0; drops = 0; stale = false;
      post({ type: 'tracks', anchor, ok: true, tracks: engine.tracks() });
    } else if (!engine) {
      return;
    } else if (m.type === 'dropped') {
      drops = m.n;
      for (const l of m.levels) { meshes.delete(l); held.delete(l); viewed.delete(l); knotted.delete(l); }
      if (running) stale = true;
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
    } else if (m.type === 'morph') {
      if (engine.setMorph(m.morph)) knotted.clear();
    } else if (m.type === 'raw') {
      engine?.borders.adopt(m.states);
    } else if (m.type === 'held') {
      if (engine) post({ type: 'held', id: m.id, ...engine.held() });
    } else if (m.type === 'where') {
      const tile = engine.tileUnder(m.level, m.offset, m.unit);
      const line = follower?.tileLine() ?? null;
      post({
        type: 'where', id: m.id,
        view: tile ? { chain: worldChainOf(engine.chain, tile.node), exact: tile.exact } : null,
        trace: line ? { chain: worldChainOf(engine.firstChain, line.node), seed: traceSeedOf(engine.borders, line) } : null,
      });
    } else if (m.type === 'lit') {
      post({ type: 'lit', id: m.id, trail: follower?.has() ? follower.state().id : 0, lines: follower?.litLines(engine.highestCached()) ?? [] });
    } else if (m.type === 'light') {
      follower?.light(m.line);
      postTrail();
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
