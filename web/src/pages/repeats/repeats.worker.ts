/** Repeats worker: one request per worker (`repeatsJob.ts`). */

import { list, open, type Reply, type Request } from './repeatsJob';

type WorkerScope = {
  onmessage: ((event: MessageEvent<Request>) => void) | null;
  postMessage(message: Reply): void;
};

const scope = globalThis as unknown as WorkerScope;

scope.onmessage = (event) => {
  const m = event.data;
  try {
    if (m.type === 'list') {
      list(m, (hit) => scope.postMessage({ type: 'hit', length: hit.length }));
      scope.postMessage({ type: 'listed' });
    } else scope.postMessage({ type: 'opened', opened: open(m, m.length) });
  } catch (err) {
    scope.postMessage({ type: 'error', error: err instanceof Error ? err.message : String(err) });
  }
};
