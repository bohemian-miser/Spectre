/** Ancestry worker: one circuit at one height per worker (`job.ts`); the page ends it to stop. */

import { work, type Reply, type Request } from './job';

type WorkerScope = {
  onmessage: ((event: MessageEvent<Request>) => void) | null;
  postMessage(message: Reply): void;
};

const scope = globalThis as unknown as WorkerScope;
scope.onmessage = (event) => {
  try {
    work(event.data, (r) => scope.postMessage(r));
  } catch (err) {
    scope.postMessage({ type: 'error', error: err instanceof Error ? err.message : String(err) });
  }
};
