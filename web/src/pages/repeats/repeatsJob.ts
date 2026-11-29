/**
 * What the Repeats page asks of its worker: the circuit lengths found in a
 * combination's supertiles, and one circuit opened: its tiles ready to draw,
 * its turn word and the word's layers (`repeats.ts`).
 */
import { transPt, type HexType } from '../../core';
import { HEX_OUTLINE, strandPathD, tileCentre } from '../../lib/hexBoard';
import { circuitAt, findCircuits, surroundings, type Hit } from './circuit';
import { analyse, type Analysis } from './repeats';

export interface Choice {
  readonly rule: string;
  readonly combo: string;
  readonly level: number;
}

export interface Opened {
  readonly choice: Choice;
  readonly root: HexType;
  readonly word: string;
  readonly analysis: Analysis;
  /** Per tile: its strand piece as an SVG path, starting with a move. */
  readonly strands: readonly string[];
  /** Per tile: its outline as a closed SVG subpath. */
  readonly outlines: readonly string[];
  /** Per tile: the level of the crossing the strand leaves it by. */
  readonly exitLevels: readonly number[];
  /** The outlines of the tiles round the circuit, one path. */
  readonly near: string;
  /** Supertile boundary edges by level, one path each; index = level. */
  readonly boundaries: readonly string[];
  readonly box: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
}

export type Request =
  | ({ readonly type: 'list' } & Choice)
  | ({ readonly type: 'open'; readonly length: number } & Choice);

export type Reply =
  | { readonly type: 'hit'; readonly length: number }
  | { readonly type: 'listed' }
  | { readonly type: 'opened'; readonly opened: Opened }
  | { readonly type: 'error'; readonly error: string };

const r3 = (v: number): number => Math.round(v * 1000) / 1000;

const outlineD = (xform: Parameters<typeof tileCentre>[0]): string =>
  `M${HEX_OUTLINE.map((q) => { const p = transPt(xform, q); return `${r3(p.x)} ${r3(p.y)}`; }).join('L')}Z`;

function check(c: Choice): void {
  if (!/^[0-8]+$/.test(c.rule)) throw new Error('a rule is a set of classes 0 to 8');
  if (!/^[0-9a-z]{9}$/.test(c.combo)) throw new Error('a combination has nine digits');
}

export function list(c: Choice, onHit: (hit: Hit) => void): void {
  check(c);
  findCircuits(c, onHit);
}

export function open(c: Choice, length: number): Opened {
  check(c);
  const [hit] = findCircuits({ ...c, length });
  if (!hit) throw new Error(`no circuit of ${length} tiles found in the level-${c.level} supertiles of ${c.combo}`);
  const circuit = circuitAt(c.rule, c.combo, hit);
  const subset = [...c.rule].map(Number);
  const around = surroundings(circuit, 2);
  const boundaries: string[] = [];
  for (const e of around.edges) boundaries[e.level] = `${boundaries[e.level] ?? ''}M${r3(e.x1)} ${r3(e.y1)}L${r3(e.x2)} ${r3(e.y2)}`;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const t of circuit.tiles) {
    const p = tileCentre(t.xform);
    x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
  }
  const pad = 3.6;
  return {
    choice: c,
    root: circuit.root,
    word: circuit.word,
    analysis: analyse(circuit.word),
    strands: circuit.tiles.map((t) => strandPathD([t], subset)),
    outlines: circuit.tiles.map((t) => outlineD(t.xform)),
    exitLevels: circuit.tiles.map((t) => t.exitLevel),
    near: around.near.map((t) => outlineD(t.xform)).join(''),
    boundaries: Array.from(boundaries, (d) => d ?? ''),
    box: { x: x0 - pad, y: y0 - pad, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad },
  };
}

/** Runs one request in a worker of its own; `cancel` stops it. */
export function run(req: Request, onReply: (r: Reply) => void): { cancel(): void } {
  const worker = new Worker(new URL('./repeats.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e: MessageEvent<Reply>) => {
    onReply(e.data);
    if (e.data.type !== 'hit') worker.terminate();
  };
  worker.onerror = (e) => { onReply({ type: 'error', error: e.message }); worker.terminate(); };
  worker.postMessage(req);
  return { cancel: () => worker.terminate() };
}
