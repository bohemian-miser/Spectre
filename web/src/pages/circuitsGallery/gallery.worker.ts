/** Circuits gallery worker: a typed combination's classes and forms (`galleryOf`), then its drawings level by level (`drawShapes`). */
import { drawShapes, galleryOf, nearShapes, withRefs, type ComboGallery, type Shape } from './gallery';

export type FromGalleryWorker =
  | { readonly id: number; readonly gallery: ComboGallery }
  | { readonly id: number; readonly level: number; readonly shapes: Record<string, Shape> }
  | { readonly id: number; readonly done: true; readonly level: number; readonly shapes: Record<string, Shape>; readonly near: [string, string, number][] }
  | { readonly id: number; readonly error: string };

export interface ToGalleryWorker { readonly id: number; readonly rule: string; readonly combo: string; readonly maxLevel: number }

type WorkerScope = {
  onmessage: ((event: MessageEvent<ToGalleryWorker>) => void) | null;
  postMessage(message: FromGalleryWorker): void;
};

const scope = globalThis as unknown as WorkerScope;

scope.onmessage = (event) => {
  const { id, rule, combo, maxLevel } = event.data;
  try {
    const g = galleryOf(rule, combo);
    scope.postMessage({ id, gallery: g });
    let last = 0;
    const drawn = drawShapes(g, { maxLevel, each: (level, shapes) => { last = level; scope.postMessage({ id, level, shapes }); } });
    // the outlines compared, and a line of each circuit for circuit.html
    scope.postMessage({ id, done: true, level: last, shapes: withRefs(g, drawn), near: nearShapes(drawn) });
  } catch (err) {
    scope.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};
