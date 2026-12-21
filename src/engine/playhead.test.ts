import { describe, expect, it } from 'vitest';
import { PlayheadTracker } from './playhead';

describe('PlayheadTracker', () => {
  it('returns null before the first step sounds', () => {
    const tracker = new PlayheadTracker();
    expect(tracker.stepAt(0)).toBeNull();
    tracker.record(0, 1);
    expect(tracker.stepAt(0.99)).toBeNull();
  });

  it('reports the step sounding now, not the one most recently scheduled', () => {
    const tracker = new PlayheadTracker();
    // Steps 0..3 scheduled ahead of time, 0.125 s apart.
    [1, 1.125, 1.25, 1.375].forEach((time, step) => tracker.record(step, time));
    expect(tracker.stepAt(1)).toBe(0);
    expect(tracker.stepAt(1.1)).toBe(0);
    expect(tracker.stepAt(1.125)).toBe(1);
    expect(tracker.stepAt(1.3)).toBe(2);
    expect(tracker.stepAt(5)).toBe(3);
  });

  it('forgets everything on clear', () => {
    const tracker = new PlayheadTracker();
    tracker.record(0, 1);
    tracker.clear();
    expect(tracker.stepAt(2)).toBeNull();
  });

  it('reports the fraction of the current step that has elapsed', () => {
    const tracker = new PlayheadTracker();
    tracker.record(4, 1);
    tracker.record(5, 1.5);
    expect(tracker.positionAt(0.5, 0.5)).toBeNull();
    expect(tracker.positionAt(1.25, 0.5)).toBeCloseTo(4.5, 12);
    expect(tracker.positionAt(1.5, 0.5)).toBe(5);
    expect(tracker.positionAt(9, 0.5)).toBeLessThan(6); // never runs into a step not yet scheduled
  });
});
