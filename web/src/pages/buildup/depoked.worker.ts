/**
 * Build-up's worker for the depoked metatiles: builds levels one at a time
 * on request (`Borders` with `depoked`), each with the circuits closing at it
 * (`catalogue.ts`, `circuitsAt`), and once the metatiles repeat, the
 * catalogue of every circuit, checked against each level built after.
 */
import { HEX_TYPES, type HexType } from '../../core';
import { Borders } from '../../lib/hierarchy/borders';
import { catalogue, circuitsAt, groupClasses, verify, type Catalogue } from '../../lib/hierarchy/catalogue';
import type { Circuit } from '../../lib/hierarchy/tileCount';

/** Circuits of one level with the same kind and count, together. */
export interface SizeGroup { readonly kind: Circuit['kind']; readonly tiles: bigint; readonly copies: number; readonly types: readonly HexType[] }

export interface DepokedLevelMsg {
  readonly level: number;
  /** Per type: crossings per side, and each line's ends (side, crossing, side, crossing). */
  readonly tiles: readonly { readonly type: HexType; readonly perEdge: readonly number[]; readonly lines: readonly number[] }[];
  readonly crossings: number;
  readonly circuits: readonly SizeGroup[];
}

export type ToDepoked =
  | { readonly type: 'combo'; readonly rule: readonly number[]; readonly combo: string; readonly corners: boolean }
  | { readonly type: 'build'; readonly upTo: number };

export type FromDepoked =
  | { readonly type: 'level'; readonly combo: string; readonly corners: boolean; readonly level: DepokedLevelMsg }
  | { readonly type: 'catalogue'; readonly combo: string; readonly corners: boolean; readonly catalogue: Omit<Catalogue, 'classes' | 'below'>; readonly below: readonly (SizeGroup & { readonly level: number })[]; readonly groups: ReturnType<typeof groupClasses>; readonly checked: number; readonly failed: number | null }
  | { readonly type: 'idle'; readonly combo: string; readonly corners: boolean; readonly built: number }
  | { readonly type: 'error'; readonly combo: string; readonly corners: boolean; readonly level: number; readonly message: string };

type Scope = { onmessage: ((e: MessageEvent<ToDepoked>) => void) | null; postMessage(m: FromDepoked): void };
const scope = globalThis as unknown as Scope;
const post = (m: FromDepoked): void => scope.postMessage(m);
const pause = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

let borders: Borders | null = null;
let combo = '';
let corners = false;
let sent = -1;
let want = -1;
let running = false;
let cat: Catalogue | null = null;

function sizes(cs: readonly Circuit[]): SizeGroup[] {
  const by = new Map<string, { kind: Circuit['kind']; tiles: bigint; copies: number; types: Set<HexType> }>();
  for (const c of cs) {
    const key = `${c.kind}|${c.tiles}`;
    const g = by.get(key) ?? by.set(key, { kind: c.kind, tiles: c.tiles, copies: 0, types: new Set() }).get(key)!;
    g.copies++;
    g.types.add(c.type);
  }
  return [...by.values()].sort((a, b) => (a.tiles < b.tiles ? -1 : a.tiles > b.tiles ? 1 : 0)).map((g) => ({ ...g, types: HEX_TYPES.filter((T) => g.types.has(T)) }));
}

function levelMsg(b: Borders, level: number): DepokedLevelMsg {
  const state = b.state(level);
  const tiles = HEX_TYPES.map((type) => {
    const s = state[type], o = [0];
    for (const m of s.perEdge) o.push(o[o.length - 1] + m);
    const end = (p: number): [number, number] => { let j = 0; while (p >= o[j + 1]) j++; return [j, p - o[j]]; };
    const lines: number[] = [];
    s.mate.forEach((m, p) => { if (m > p) lines.push(...end(p), ...end(m)); });
    return { type, perEdge: s.perEdge, lines };
  });
  return { level, tiles, crossings: HEX_TYPES.reduce((a, T) => a + state[T].mate.length, 0), circuits: sizes(circuitsAt(b, level)) };
}

/** The catalogue as last checked: against every level built so far. */
function postCatalogue(b: Borders): void {
  if (!cat) return;
  const failed = verify(b, cat, sent);
  const { classes: _c, below, ...rest } = cat;
  const byLevel = new Map<number, Circuit[]>();
  for (const x of below) (byLevel.get(x.level) ?? byLevel.set(x.level, []).get(x.level)!).push(x.circuit);
  post({ type: 'catalogue', combo, corners, catalogue: rest, below: [...byLevel].flatMap(([level, cs]) => sizes(cs).map((g) => ({ ...g, level }))), groups: groupClasses(cat), checked: sent, failed });
}

async function run(): Promise<void> {
  if (running) return;
  running = true;
  try {
    while (borders && sent < want) {
      const b = borders, level = sent + 1;
      let msg: DepokedLevelMsg;
      try { msg = levelMsg(b, level); } catch (e) {
        post({ type: 'error', combo, corners, level, message: e instanceof Error ? e.message : String(e) });
        want = sent;
        break;
      }
      if (b !== borders) continue;
      post({ type: 'level', combo, corners, level: msg });
      sent = level;
      if (!cat && b.repeat()) cat = catalogue(b);
      postCatalogue(b);
      await pause();
    }
    if (borders) post({ type: 'idle', combo, corners, built: sent });
  } finally { running = false; }
}

scope.onmessage = (event) => {
  const m = event.data;
  if (m.type === 'combo') {
    borders = new Borders(m.rule, m.combo, { depoked: true, corners: m.corners ? 'circles' : undefined });
    combo = m.combo; corners = m.corners; sent = -1; want = -1; cat = null;
  } else {
    want = Math.max(want, m.upTo);
    run().catch((e) => post({ type: 'error', combo, corners, level: sent + 1, message: e instanceof Error ? e.message : String(e) }));
  }
};
