import { describe, expect, it } from 'vitest';
import type { FromWorker, ToWorker } from '../protocol';

/**
 * The worker sends only what it believes the page lacks, so the two must
 * agree on what the page holds. The page drops the levels more than one
 * from the one it shows, and it can cross a level and come back without
 * the worker hearing of it (no view is sent while an anchor is awaited).
 *
 * Here the page is a model that keeps exactly what the messages give it and
 * drops levels by the page's rule; the worker is the real one.
 */
type Scope = { onmessage: ((e: { data: ToWorker }) => void) | null; postMessage: (m: FromWorker) => void };

class PageModel {
  readonly levels = new Map<number, { meshes: Set<string>; instances: Set<string> }>();
  readonly ready = new Set<number>();
  private readonly droppedAt = new Map<number, number>();
  private drops = 0;
  level = 0;
  idle = -1;
  constructor(private readonly send: (m: ToWorker) => void, private readonly tell: boolean) {}
  private store(l: number): { meshes: Set<string>; instances: Set<string> } {
    let s = this.levels.get(l);
    if (!s) this.levels.set(l, (s = { meshes: new Set(), instances: new Set() }));
    return s;
  }
  take(m: FromWorker): void {
    const stamp = (m as { drops?: number }).drops ?? Infinity;
    const live = (l: number): boolean => stamp >= (this.droppedAt.get(l) ?? 0);
    if (m.type === 'mesh') { if (live(m.level)) this.store(m.level).meshes.add(m.mesh.key); }
    else if (m.type === 'instances') {
      if (!live(m.level)) return;
      const s = this.store(m.level);
      if (m.keep) { const keep = new Set(m.keep); for (const k of [...s.instances]) if (!keep.has(k)) s.instances.delete(k); }
      for (const a of m.add) s.instances.add(a.key);
    } else if (m.type === 'ready') { if (live(m.level)) this.ready.add(m.level); }
    else if (m.type === 'idle') this.idle = m.seq;
  }
  /** The page shows another level: those more than one from it are dropped, as `metaView` does. */
  moveTo(level: number): void {
    this.level = level;
    const L = Math.floor(level);
    const gone = [...new Set([...this.levels.keys(), ...this.ready])].filter((l) => l < L - 1 || l > L + 1);
    if (gone.length === 0) return;
    const n = ++this.drops;
    for (const l of gone) { this.levels.delete(l); this.ready.delete(l); this.droppedAt.set(l, n); }
    if (this.tell) this.send({ type: 'dropped', levels: gone, n } as never as ToWorker);
  }
}

describe('the worker and the page agree on what the page holds', () => {
  it('a level dropped while the worker was not told of the move is sent again in full', async () => {
    const scope = globalThis as unknown as Scope;
    const inbox: FromWorker[] = [];
    scope.postMessage = (m) => { inbox.push(m); };
    await import('../meta.worker');
    const send = (m: ToWorker): void => scope.onmessage!({ data: m });
    // `PAGE_SILENT=1` runs the page as it was before it told the worker what it dropped
    const page = new PageModel(send, process.env.PAGE_SILENT !== '1');
    const until = async (seq: number): Promise<void> => {
      for (let i = 0; i < 4000 && page.idle !== seq; i++) {
        await new Promise((done) => setTimeout(done, 2));
        for (const m of inbox.splice(0)) { if (m.type === 'error') throw new Error(m.error); page.take(m); }
      }
      expect(page.idle, `view ${seq} answered`).toBe(seq);
    };
    const view = (seq: number, level: number): ToWorker => ({ type: 'view', seq, level, offset: { x: 0, y: 0 }, width: 900, height: 700, unit: 150, plain: false, straight: false, depoke: false });

    send({ type: 'init', rule: [1, 2, 8], combo: '010100000', unit: 150 } as never as ToWorker);
    page.moveTo(3.6);
    send(view(1, 3.6));
    await until(1);
    expect([...page.ready].sort()).toEqual([2, 3, 4]);
    const before = { meshes: [...page.levels.get(2)!.meshes].sort(), instances: [...page.levels.get(2)!.instances].sort() };
    expect(before.instances.length).toBeGreaterThan(50);

    // over the edge into level 4 and straight back: level 2 is dropped, and no view is sent from level 4
    page.moveTo(4.1);
    expect(page.levels.has(2)).toBe(false);
    page.moveTo(3.6);
    send(view(2, 3.6));
    await until(2);

    // then in to level 2: whatever the page is told is ready must be there
    const got = page.levels.get(2);
    console.log(`level 2 before: ${before.meshes.length} meshes, ${before.instances.length} supertiles; after the page dropped it and came back: ${got?.meshes.size ?? 0} meshes, ${got?.instances.size ?? 0} supertiles, ready ${page.ready.has(2)}`);
    expect(page.ready.has(2)).toBe(true);
    expect([...(got?.instances ?? [])].sort()).toEqual(before.instances);
    expect([...(got?.meshes ?? [])].sort()).toEqual(before.meshes);
  }, 120_000);
});
