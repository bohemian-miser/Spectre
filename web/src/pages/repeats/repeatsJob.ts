/**
 * What the Repeats page asks of its worker: the circuit lengths found in a
 * combination's supertiles, one circuit found, and one opened: its tiles ready to draw,
 * its turn word, the word's layers (`repeats.ts`) and which of their cuts
 * could be made elsewhere (`structure.ts`).
 */
import type { HexType } from '../../core';
import { strandPathD, tileCentre, tilePoints } from '../../lib/hexBoard';
import { boxOfPoints, expandBox, type Box } from '../../lib/viewport';
import type { ComboChoice } from '../shapes/ComboPicker';
import { circuitAt, findCircuits, type Circuit, type Hit } from './circuit';
import { analyse, type Analysis } from './repeats';
import { longRuns, slackOf, slicesOf, type Cut, type Run, type Slices } from './structure';

/** A circuit ready to draw. */
export interface Drawn {
  readonly choice: ComboChoice;
  readonly root: HexType;
  /** The tile the word starts at: the slots down to it from the level-`choice.level` `root`, and the edge the strand comes in by. */
  readonly first: { readonly id: string; readonly entry: number };
  readonly word: string;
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
  readonly box: Box;
}

export interface Opened extends Drawn {
  readonly analysis: Analysis;
  readonly slices: Slices | null;
  /** The runs of three units or more. */
  readonly runs: readonly Run[];
  /** Per layer, per piece: the cut at its start. */
  readonly cuts: readonly (readonly Cut[])[];
}

export type Request =
  | { readonly type: 'list'; readonly choice: ComboChoice }
  | { readonly type: 'open'; readonly choice: ComboChoice; readonly length: number }
  | { readonly type: 'find'; readonly choice: ComboChoice; readonly length: number };

export type Reply =
  | { readonly type: 'hit'; readonly length: number }
  | { readonly type: 'listed' }
  | { readonly type: 'opened'; readonly opened: Opened }
  | { readonly type: 'found'; readonly hit: Hit }
  | { readonly type: 'error'; readonly error: string };

const outlineD = (xform: Parameters<typeof tilePoints>[0]): string => `M${tilePoints(xform).replace(/ /g, 'L')}Z`;

export function list(c: ComboChoice, onHit: (hit: Hit) => void): void {
  findCircuits(c, onHit);
}

export function drawingOf(c: ComboChoice, circuit: Circuit): Drawn {
  const boundaries: string[] = [];
  for (const e of circuit.edges) boundaries[e.level] = `${boundaries[e.level] ?? ''}M${e.x1} ${e.y1}L${e.x2} ${e.y2}`;
  return {
    choice: c,
    root: circuit.root,
    first: { id: circuit.tiles[0].id, entry: circuit.tiles[0].entry },
    word: circuit.word,
    strands: circuit.tiles.map((t) => strandPathD([t], c.subset)),
    outlines: circuit.tiles.map((t) => outlineD(t.xform)),
    exitLevels: circuit.tiles.map((t) => t.exitLevel),
    near: circuit.near.map((t) => outlineD(t.xform)).join(''),
    boundaries: Array.from(boundaries, (d) => d ?? ''),
    box: expandBox(boxOfPoints(circuit.tiles.map((t) => tileCentre(t.xform))), 3.6),
  };
}

/** A circuit of `length` tiles in the level-`c.level` supertiles. */
export function find(c: ComboChoice, length: number): Hit {
  const [hit] = findCircuits({ ...c, length });
  if (!hit) throw new Error(`no circuit of ${length} tiles found in the level-${c.level} supertiles of ${c.combo}`);
  return hit;
}

export function open(c: ComboChoice, length: number): Opened {
  const hit = find(c, length);
  const drawn = drawingOf(c, circuitAt(c.subset, c.combo, hit));
  const analysis = analyse(drawn.word);
  return { ...drawn, analysis, slices: slicesOf(drawn.word), runs: longRuns(drawn.word, true), cuts: slackOf(drawn.word, analysis.layers.map((l) => l.pieces)) };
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
