import { describe, expect, it } from 'vitest';
import { createEmptyPattern, instrumentsAtStep, stepsFromString, type Pattern } from './pattern';

describe('pattern', () => {
  const pattern: Pattern = {
    length: 4,
    tracks: {
      kick: stepsFromString('x-x-'),
      hat: stepsFromString('xxxx'),
      snare: stepsFromString('-x--'),
    },
  };

  it('parses shorthand rows', () => {
    expect(stepsFromString('x-X.')).toEqual([true, false, true, false]);
  });

  it('finds the instruments that play on a step', () => {
    expect(instrumentsAtStep(pattern, 0)).toEqual(['kick', 'hat']);
    expect(instrumentsAtStep(pattern, 1)).toEqual(['hat', 'snare']);
  });

  it('wraps absolute steps around the pattern length', () => {
    expect(instrumentsAtStep(pattern, 4)).toEqual(instrumentsAtStep(pattern, 0));
    expect(instrumentsAtStep(pattern, 4001)).toEqual(instrumentsAtStep(pattern, 1));
  });

  it('treats rows shorter than the pattern as silent past their end', () => {
    const short: Pattern = { length: 4, tracks: { kick: [true] } };
    expect(instrumentsAtStep(short, 3)).toEqual([]);
  });

  it('creates empty patterns', () => {
    const empty = createEmptyPattern(16, ['kick']);
    expect(empty.tracks.kick).toHaveLength(16);
    expect(empty.tracks.kick!.every((on) => !on)).toBe(true);
    expect(() => createEmptyPattern(0, [])).toThrow(RangeError);
  });
});
