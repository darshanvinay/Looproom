/**
 * Tiny worker whose only job is to post a message every `intervalMs`.
 * See WorkerTicker in ticker.ts for why this lives in a worker.
 */

type TickWorkerMessage = { type: 'start'; intervalMs: number } | { type: 'stop' };

let timerId: ReturnType<typeof setInterval> | null = null;

function clear(): void {
  if (timerId !== null) {
    clearInterval(timerId);
    timerId = null;
  }
}

self.onmessage = (event: MessageEvent<TickWorkerMessage>) => {
  const message = event.data;
  clear();
  if (message.type === 'start') {
    timerId = setInterval(() => self.postMessage('tick'), message.intervalMs);
  }
};
