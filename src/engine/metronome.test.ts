import { describe, expect, it } from 'vitest';
import { clickAtStep, renderClick } from './metronome';

describe('clickAtStep', () => {
  it('clicks on beats only, accenting the first beat of the bar', () => {
    // 4 steps per beat, 4 beats per bar -> 16 steps per bar
    const clicks = Array.from({ length: 16 }, (_, step) => clickAtStep(step, 4, 4));
    expect(clicks[0]).toBe('accent');
    expect(clicks[4]).toBe('beat');
    expect(clicks[8]).toBe('beat');
    expect(clicks[12]).toBe('beat');
    expect(clicks.filter((c) => c === null)).toHaveLength(12);
    expect(clickAtStep(16, 4, 4)).toBe('accent'); // next bar
  });

  it('respects other time signatures', () => {
    expect(clickAtStep(12, 4, 3)).toBe('accent'); // 3/4: bar = 12 steps
    expect(clickAtStep(8, 4, 3)).toBe('beat');
  });
});

describe('renderClick', () => {
  const samples = renderClick({ sampleRate: 48000, frequency: 1000, durationSeconds: 0.05 });

  it('has the requested length', () => {
    expect(samples.length).toBe(2400);
  });

  it('stays within [-1, 1] and decays to near silence', () => {
    const peak = (from: number, to: number) =>
      Math.max(...Array.from(samples.subarray(from, to), Math.abs));
    expect(peak(0, samples.length)).toBeLessThanOrEqual(1);
    expect(peak(0, 200)).toBeGreaterThan(0.5);
    expect(peak(samples.length - 100, samples.length)).toBeLessThan(0.02);
  });
});
