/**
 * Tracks which step is audible *now*.
 *
 * The scheduler hands steps out up to ~100 ms before they sound, so "the step
 * just scheduled" runs ahead of what the listener hears. The engine records
 * every scheduled step with its exact audio time here, and the UI asks
 * "which step is sounding at audio time t?" (usually once per animation
 * frame). Plain logic, no Web Audio, no React.
 */
export class PlayheadTracker {
  /** Scheduled steps, oldest first. Only the last one at or before "now" matters. */
  private queue: { step: number; time: number }[] = [];

  record(step: number, time: number): void {
    this.queue.push({ step, time });
  }

  /** The absolute step sounding at `time`, or null if none has started yet. */
  stepAt(time: number): number | null {
    // Drop entries that a later entry has already replaced as "current".
    while (this.queue.length > 1 && this.queue[1]!.time <= time) this.queue.shift();
    const first = this.queue[0];
    return first && first.time <= time ? first.step : null;
  }

  /**
   * Like stepAt, plus the fraction of the step that has elapsed (0..1), for
   * a playhead that glides instead of jumping cell to cell.
   */
  positionAt(time: number, stepDuration: number): number | null {
    const step = this.stepAt(time);
    if (step === null) return null;
    const elapsed = (time - this.queue[0]!.time) / stepDuration;
    return step + Math.min(Math.max(elapsed, 0), 0.999);
  }

  clear(): void {
    this.queue = [];
  }
}
