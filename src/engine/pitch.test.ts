import { describe, expect, it } from 'vitest';
import { isBlackKey, midiToFrequency, noteName } from './pitch';

describe('pitch', () => {
  it('converts MIDI notes to equal-tempered frequencies', () => {
    expect(midiToFrequency(69)).toBe(440);
    expect(midiToFrequency(81)).toBeCloseTo(880, 10);
    expect(midiToFrequency(60)).toBeCloseTo(261.6256, 3);
  });

  it('names notes with octaves (60 = C4)', () => {
    expect(noteName(60)).toBe('C4');
    expect(noteName(61)).toBe('C#4');
    expect(noteName(21)).toBe('A0');
    expect(noteName(0)).toBe('C-1');
    expect(noteName(127)).toBe('G9');
  });

  it('knows the black keys', () => {
    const octave = Array.from({ length: 12 }, (_, i) => isBlackKey(60 + i));
    expect(octave).toEqual([false, true, false, true, false, false, true, false, true, false, true, false]);
  });
});
