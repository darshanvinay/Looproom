import { secondsPerStep } from './timing';
import type { Ticker } from './ticker';

/**
 * Lookahead step scheduler ("A Tale of Two Clocks", Chris Wilson, 2013).
 *
 * Two clocks are involved:
 * - The audio clock (AudioContext.currentTime) is sample-accurate but we can't
 *   get callbacks from it.
 * - The JS timer (the Ticker) gives us callbacks but is imprecise and can be
 *   delayed by tens of milliseconds.
 *
 * So on every tick we look `lookaheadSeconds` into the future on the audio
 * clock and hand every step that falls inside that window to `onStep`, along
 * with its exact audio-clock time. `onStep` then schedules sound with
 * `source.start(time)`, and the audio thread plays it exactly on time no
 * matter when our tick actually ran.
 *
 * As long as ticks arrive more often than the lookahead window is long
 * (25 ms vs 100 ms by default), timer jitter never becomes audible.
 *
 * Step times are computed from an anchor (`anchorTime + stepsSinceAnchor *
 * secondsPerStep`) rather than by repeatedly adding secondsPerStep, so
 * floating-point error does not accumulate over long sessions.
 */

export interface SchedulerOptions {
  /** Returns the current audio-clock time in seconds. */
  now: () => number;
  ticker: Ticker;
  /** Called once per step, in order, with the step's exact start time. */
  onStep: (step: number, time: number) => void;
  /** Called at the end of every tick while running, after its steps are handed out. */
  onTick?: () => void;
  bpm: number;
  stepsPerBeat: number;
  /** How far ahead of `now` to schedule, in seconds. */
  lookaheadSeconds?: number;
}

export const DEFAULT_LOOKAHEAD_SECONDS = 0.1;

export class LookaheadScheduler {
  private readonly now: () => number;
  private readonly ticker: Ticker;
  private readonly onStep: (step: number, time: number) => void;
  private readonly onTick: (() => void) | undefined;
  private readonly lookaheadSeconds: number;
  private readonly stepsPerBeat: number;

  private stepDuration: number;
  private running = false;

  // Step `anchorStep` starts at audio time `anchorTime`. Re-anchored on tempo change.
  private anchorTime = 0;
  private anchorStep = 0;
  /** The next step that has not yet been handed to onStep. */
  private nextStep = 0;

  /** Steps dropped because their time had already passed (e.g. after a stalled tab). */
  droppedSteps = 0;

  constructor(options: SchedulerOptions) {
    this.now = options.now;
    this.ticker = options.ticker;
    this.onStep = options.onStep;
    this.onTick = options.onTick;
    this.stepsPerBeat = options.stepsPerBeat;
    this.lookaheadSeconds = options.lookaheadSeconds ?? DEFAULT_LOOKAHEAD_SECONDS;
    this.stepDuration = secondsPerStep(options.bpm, options.stepsPerBeat);
  }

  get isRunning(): boolean {
    return this.running;
  }

  /** Start with step 0 at audio time `startTime`. */
  start(startTime: number): void {
    if (this.running) return;
    this.running = true;
    this.anchorTime = startTime;
    this.anchorStep = 0;
    this.nextStep = 0;
    this.droppedSteps = 0;
    // Schedule immediately instead of waiting for the first tick.
    this.tick();
    this.ticker.start(() => this.tick());
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.ticker.stop();
  }

  /**
   * Change tempo. Takes effect from the next unscheduled step; steps already
   * inside the lookahead window keep their old times (at most ~100 ms worth).
   *
   * Returns the audio time the new tempo applies from, or null when stopped.
   */
  setBpm(bpm: number): number | null {
    if (this.running) {
      this.anchorTime = this.timeOfStep(this.nextStep);
      this.anchorStep = this.nextStep;
    }
    this.stepDuration = secondsPerStep(bpm, this.stepsPerBeat);
    return this.running ? this.anchorTime : null;
  }

  /** Exposed for the ticker and for tests; safe to call at any time. */
  tick(): void {
    if (!this.running) return;
    const now = this.now();
    const horizon = now + this.lookaheadSeconds;

    // If we fell behind (tab was frozen, context was suspended and resumed,
    // a very long GC pause...), don't fire a burst of stale steps that would
    // all play at once. Jump to the first step that is still in the future.
    if (this.timeOfStep(this.nextStep) < now) {
      const firstFutureStep =
        this.anchorStep + Math.ceil((now - this.anchorTime) / this.stepDuration);
      this.droppedSteps += firstFutureStep - this.nextStep;
      this.nextStep = firstFutureStep;
    }

    while (this.timeOfStep(this.nextStep) < horizon) {
      this.onStep(this.nextStep, this.timeOfStep(this.nextStep));
      this.nextStep++;
    }
    this.onTick?.();
  }

  private timeOfStep(step: number): number {
    return this.anchorTime + (step - this.anchorStep) * this.stepDuration;
  }
}
