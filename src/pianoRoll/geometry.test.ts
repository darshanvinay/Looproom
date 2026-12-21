import { describe, expect, it } from 'vitest';
import { CELL_WIDTH, ROW_HEIGHT, beatLabel, pitchAtY, positionLabel, stepAtX, topOfPitch, velocityAtY } from './geometry';
import { HIGHEST_PITCH, LOWEST_PITCH } from './pianoRollState';

describe('piano roll geometry', () => {
  it('maps rows to pitches, highest on top, and back', () => {
    expect(pitchAtY(0)).toBe(HIGHEST_PITCH);
    expect(pitchAtY(ROW_HEIGHT - 0.1)).toBe(HIGHEST_PITCH);
    expect(pitchAtY(ROW_HEIGHT)).toBe(HIGHEST_PITCH - 1);
    expect(pitchAtY(topOfPitch(60) + 3)).toBe(60);
    expect(pitchAtY(-50)).toBe(HIGHEST_PITCH);
    expect(pitchAtY(1e6)).toBe(LOWEST_PITCH);
  });

  it('maps x to steps within the clip', () => {
    expect(stepAtX(CELL_WIDTH * 3.5, 16)).toBe(3.5);
    expect(stepAtX(-10, 16)).toBe(0);
    expect(stepAtX(1e6, 16)).toBe(16);
  });

  it('maps the velocity lane top to loud and bottom to soft', () => {
    expect(velocityAtY(0)).toBe(127);
    expect(velocityAtY(1000)).toBe(1);
    expect(velocityAtY(32)).toBe(64);
  });

  it('labels bars and beats', () => {
    expect(beatLabel(0)).toBe('1');
    expect(beatLabel(4)).toBe('1.2');
    expect(beatLabel(16)).toBe('2');
    expect(beatLabel(28)).toBe('2.4');
  });

  it('gives a full bar.beat.sixteenth position', () => {
    expect(positionLabel(0)).toBe('1.1.1');
    expect(positionLabel(6)).toBe('1.2.3');
    expect(positionLabel(31)).toBe('2.4.4');
  });
});
