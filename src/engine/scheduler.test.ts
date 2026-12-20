import { beforeEach, describe, expect, it } from 'vitest';
import { LookaheadScheduler } from './scheduler';
import { ManualTicker } from './testing/fakes';

// 120 BPM, 4 steps per beat -> one step every 0.125 s. Lookahead 0.1 s.
const STEP = 0.125;

describe('LookaheadScheduler', () => {
  let now: number;
  let ticker: ManualTicker;
  let steps: { step: number; time: number }[];
  let scheduler: LookaheadScheduler;

  beforeEach(() => {
    now = 0;
    ticker = new ManualTicker();
    steps = [];
    scheduler = new LookaheadScheduler({
      now: () => now,
      ticker,
      bpm: 120,
      stepsPerBeat: 4,
      lookaheadSeconds: 0.1,
      onStep: (step, time) => steps.push({ step, time }),
    });
  });

  /** Advance the fake audio clock in small increments, ticking each time. */
  function runFor(seconds: number, tickEvery = 0.025) {
    const end = now + seconds;
    while (now < end - 1e-9) {
      now += tickEvery;
      ticker.fire();
    }
  }

  it('schedules the first step immediately on start', () => {
    scheduler.start(0.05);
    expect(steps).toEqual([{ step: 0, time: 0.05 }]);
    expect(ticker.running).toBe(true);
  });

  it('only schedules steps inside the lookahead window', () => {
    scheduler.start(0);
    now = 0.02;
    ticker.fire();
    // window is [0.02, 0.12): only step 0 (t=0) so far; step 1 is at 0.125
    expect(steps.map((s) => s.step)).toEqual([0]);
    now = 0.03;
    ticker.fire();
    // window now reaches 0.13, so step 1 is scheduled ahead of time
    expect(steps.map((s) => s.step)).toEqual([0, 1]);
    expect(steps[1]!.time).toBe(STEP);
  });

  it('schedules every step exactly once, in order, with no gaps', () => {
    scheduler.start(0);
    runFor(10);
    const indices = steps.map((s) => s.step);
    expect(indices).toEqual(Array.from({ length: indices.length }, (_, i) => i));
    // 10 s at 8 steps/s, plus whatever is inside the lookahead window
    expect(indices.length).toBeGreaterThanOrEqual(80);
  });

  it('is immune to irregular, late ticks as long as they fit in the lookahead', () => {
    scheduler.start(0);
    const jitter = [0.01, 0.09, 0.03, 0.07, 0.05];
    for (let i = 0; i < 200; i++) {
      now += jitter[i % jitter.length]!;
      ticker.fire();
    }
    steps.forEach(({ step, time }) => expect(time).toBeCloseTo(step * STEP, 12));
    expect(scheduler.droppedSteps).toBe(0);
  });

  it('does not accumulate floating-point drift over long sessions', () => {
    scheduler.start(0.05);
    runFor(3600, 0.05); // one hour of playback
    const last = steps.at(-1)!;
    expect(last.step).toBeGreaterThan(28_000);
    // Computed from the anchor, so it matches the closed-form time exactly.
    // Repeatedly adding 0.125 would also be exact here, but not for tempos
    // like 140 BPM whose step length isn't representable in binary.
    expect(last.time).toBe(0.05 + last.step * STEP);
  });

  it('keeps exact grid times at tempos with non-representable step lengths', () => {
    const times: number[] = [];
    const s = new LookaheadScheduler({
      now: () => now,
      ticker,
      bpm: 140,
      stepsPerBeat: 4,
      onStep: (_, time) => times.push(time),
    });
    s.start(0);
    runFor(600, 0.05);
    const stepLength = 60 / 140 / 4;
    const lastIndex = times.length - 1;
    expect(times[lastIndex]).toBe(lastIndex * stepLength);
  });

  it('applies a tempo change from the next unscheduled step, keeping continuity', () => {
    scheduler.start(0);
    runFor(1); // steps 0..8 scheduled (step 8 at 1.0 s is inside the window)
    const lastBefore = steps.at(-1)!;
    scheduler.setBpm(60); // 0.25 s per step
    runFor(2);
    const after = steps.filter((s) => s.step > lastBefore.step);
    // The first new step keeps the old spacing from the last scheduled one...
    expect(after[0]!.time).toBeCloseTo(lastBefore.time + STEP, 12);
    // ...and subsequent steps use the new tempo.
    for (let i = 1; i < after.length; i++) {
      expect(after[i]!.time - after[i - 1]!.time).toBeCloseTo(0.25, 12);
    }
  });

  it('skips stale steps after a stall instead of playing a burst', () => {
    scheduler.start(0);
    runFor(0.5);
    const countBefore = steps.length;
    now += 5; // tab frozen for 5 seconds
    ticker.fire();
    const newSteps = steps.slice(countBefore);
    expect(newSteps.length).toBeLessThanOrEqual(1);
    newSteps.forEach((s) => expect(s.time).toBeGreaterThanOrEqual(now));
    expect(scheduler.droppedSteps).toBeGreaterThan(30);
    // Steps stay on the original grid after the jump.
    runFor(1);
    steps.forEach(({ step, time }) => expect(time).toBeCloseTo(step * STEP, 9));
  });

  it('schedules nothing while the audio clock is frozen (suspended context)', () => {
    scheduler.start(0);
    runFor(0.5);
    const count = steps.length;
    for (let i = 0; i < 50; i++) ticker.fire(); // time does not advance
    expect(steps.length).toBe(count);
  });

  it('stops ticking and ignores late ticks after stop()', () => {
    scheduler.start(0);
    scheduler.stop();
    expect(ticker.running).toBe(false);
    const count = steps.length;
    now = 10;
    scheduler.tick();
    expect(steps.length).toBe(count);
    expect(scheduler.isRunning).toBe(false);
  });

  it('restarts from step 0 after stop()', () => {
    scheduler.start(0);
    runFor(1);
    scheduler.stop();
    steps = [];
    scheduler.start(now + 0.05);
    expect(steps[0]).toEqual({ step: 0, time: now + 0.05 });
  });

  it('ignores start() while already running', () => {
    scheduler.start(0);
    runFor(0.5);
    const count = steps.length;
    scheduler.start(100);
    expect(steps.length).toBe(count);
  });
});
