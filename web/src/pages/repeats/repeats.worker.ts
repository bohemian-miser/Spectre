/** Repeats worker: one request per worker (`repeatsJob.ts`). */

import { find, list, open, type Reply, type Request } from './repeatsJob';

type WorkerScope = {
  onmessage: ((event: MessageEvent<Request>) => void) | null;
  postMessage(message: Reply): void;
};

const scope = globalThis as unknown as WorkerScope;

scope.onmessage = (event) => {
  const m = event.data;
  try {
    if (m.type === 'list') {
      list(m.choice, (hit) => scope.postMessage({ type: 'hit', length: hit.length }));
      scope.postMessage({ type: 'listed' });
    } else if (m.type === 'find') scope.postMessage({ type: 'found', hit: find(m.choice, m.length) });
    else scope.postMessage({ type: 'opened', opened: open(m.choice, m.length) });
  } catch (err) {
    scope.postMessage({ type: 'error', error: err instanceof Error ? err.message : String(err) });
  }
};
