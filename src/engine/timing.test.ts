import { describe, expect, it } from 'vitest';
import { clampBpm, MAX_BPM, MIN_BPM, secondsPerBeat, secondsPerStep } from './timing';

describe('timing', () => {
  it('converts BPM to seconds per beat', () => {
    expect(secondsPerBeat(120)).toBe(0.5);
    expect(secondsPerBeat(60)).toBe(1);
  });

  it('divides a beat into steps', () => {
    expect(secondsPerStep(120, 4)).toBe(0.125); // sixteenth notes at 120 BPM
    expect(secondsPerStep(120, 1)).toBe(0.5);
  });

  it('rejects invalid stepsPerBeat', () => {
    expect(() => secondsPerStep(120, 0)).toThrow(RangeError);
    expect(() => secondsPerStep(120, 1.5)).toThrow(RangeError);
  });

  it('clamps BPM to the supported range and rejects non-numbers', () => {
    expect(clampBpm(5)).toBe(MIN_BPM);
    expect(clampBpm(5000)).toBe(MAX_BPM);
    expect(clampBpm(128)).toBe(128);
    expect(() => clampBpm(Number.NaN)).toThrow(RangeError);
  });
});
