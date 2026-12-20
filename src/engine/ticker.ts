/**
 * A Ticker wakes the scheduler up periodically. It does NOT need to be precise:
 * precision comes from the AudioContext clock, not from the timer (see
 * scheduler.ts). The ticker only has to wake up often enough that we never
 * run out of already-scheduled audio.
 */
export interface Ticker {
  start(onTick: () => void): void;
  stop(): void;
  /** Release any resources (e.g. terminate the worker). */
  dispose(): void;
}

export const DEFAULT_TICK_INTERVAL_MS = 25;

/**
 * Ticks from a dedicated Web Worker.
 *
 * Why a worker: browsers throttle main-thread timers in background tabs
 * (often to once per second), which would starve a 100 ms lookahead window
 * and cause audible gaps. Worker timers are throttled far less aggressively.
 * Main-thread jank (React renders, GC) also doesn't delay a worker's timer,
 * although the tick message still has to wait for the main thread to be free.
 */
export class WorkerTicker implements Ticker {
  private worker: Worker | null = null;
  private onTick: (() => void) | null = null;

  constructor(private readonly intervalMs = DEFAULT_TICK_INTERVAL_MS) {}

  start(onTick: () => void): void {
    this.onTick = onTick;
    if (!this.worker) {
      this.worker = new Worker(new URL('./tickWorker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = () => this.onTick?.();
    }
    this.worker.postMessage({ type: 'start', intervalMs: this.intervalMs });
  }

  stop(): void {
    this.onTick = null;
    this.worker?.postMessage({ type: 'stop' });
  }

  dispose(): void {
    this.stop();
    this.worker?.terminate();
    this.worker = null;
  }
}

/** Fallback for environments without Workers. Same contract, worse in background tabs. */
export class IntervalTicker implements Ticker {
  private id: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly intervalMs = DEFAULT_TICK_INTERVAL_MS) {}

  start(onTick: () => void): void {
    this.stop();
    this.id = setInterval(onTick, this.intervalMs);
  }

  stop(): void {
    if (this.id !== null) {
      clearInterval(this.id);
      this.id = null;
    }
  }

  dispose(): void {
    this.stop();
  }
}

export function createDefaultTicker(): Ticker {
  return typeof Worker !== 'undefined' ? new WorkerTicker() : new IntervalTicker();
}
