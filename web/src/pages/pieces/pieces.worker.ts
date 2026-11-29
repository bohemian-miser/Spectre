/** Pieces worker: one request per worker (`piecesJob.ts`). */

import { cutOf, leastOf, realise, type Reply, type Request } from './piecesJob';

type WorkerScope = {
  onmessage: ((event: MessageEvent<Request>) => void) | null;
  postMessage(message: Reply): void;
};

const scope = globalThis as unknown as WorkerScope;

scope.onmessage = (event) => {
  const m = event.data;
  try {
    if (m.type === 'realise') scope.postMessage({ type: 'realised', members: m.asked.map((a) => realise(m.subset, m.combo, a)) });
    else if (m.type === 'least') scope.postMessage({ type: 'least', least: leastOf(m.words) });
    else scope.postMessage({ type: 'cut', cut: cutOf(m.words, m.method, m.together, m.spans) });
  } catch (err) {
    scope.postMessage({ type: 'error', error: err instanceof Error ? err.message : String(err) });
  }
};
