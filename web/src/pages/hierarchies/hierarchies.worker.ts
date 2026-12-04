/** Hierarchies worker: one circuit per worker (`job.ts`). */

import { serve, type Reply, type Request } from './job';

type WorkerScope = {
  onmessage: ((event: MessageEvent<Request>) => void) | null;
  postMessage(message: Reply): void;
};

const scope = globalThis as unknown as WorkerScope;
const inbox: Request[] = [];
let wake: (() => void) | null = null;
let serving = false;

/** Lets a message that has arrived be delivered. */
const pause = (): Promise<void> => new Promise((done) => setTimeout(done, 0));
/** Waits for the next message. */
const sleep = (): Promise<void> => (inbox.length ? Promise.resolve() : new Promise((done) => { wake = done; }));

scope.onmessage = (event) => {
  const m = event.data;
  if (m.type === 'open' && !serving) {
    serving = true;
    serve(m, inbox, (r) => scope.postMessage(r), pause, sleep).catch((err: unknown) => scope.postMessage({ type: 'error', error: err instanceof Error ? err.message : String(err) }));
    return;
  }
  inbox.push(m);
  const w = wake;
  wake = null;
  w?.();
};
