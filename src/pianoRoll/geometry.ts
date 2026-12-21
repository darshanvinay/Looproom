import { HIGHEST_PITCH, LOWEST_PITCH } from './pianoRollState';

/** Pixel layout of the piano roll. Pure functions so drag math is testable. */
export const CELL_WIDTH = 28; // one step (sixteenth note)
export const ROW_HEIGHT = 16; // one semitone
export const KEYBOARD_WIDTH = 64;
export const RULER_HEIGHT = 24;
export const VELOCITY_LANE_HEIGHT = 64;
export const STEPS_PER_BEAT = 4;

export const PITCH_COUNT = HIGHEST_PITCH - LOWEST_PITCH + 1;
export const GRID_HEIGHT = PITCH_COUNT * ROW_HEIGHT;

/** Highest first: the order rows are drawn in. */
export const PITCHES_TOP_DOWN = Array.from({ length: PITCH_COUNT }, (_, i) => HIGHEST_PITCH - i);

export function topOfPitch(pitch: number): number {
  return (HIGHEST_PITCH - pitch) * ROW_HEIGHT;
}

/** Pitch under a y coordinate in the grid, clamped to the keyboard. */
export function pitchAtY(y: number): number {
  const row = Math.floor(y / ROW_HEIGHT);
  return Math.min(HIGHEST_PITCH, Math.max(LOWEST_PITCH, HIGHEST_PITCH - row));
}

/** Position under an x coordinate, in (fractional) steps, clamped to the clip. */
export function stepAtX(x: number, length: number): number {
  return Math.min(length, Math.max(0, x / CELL_WIDTH));
}

/** Velocity (1..127) for a y coordinate in the velocity lane: top is loudest. */
export function velocityAtY(y: number): number {
  const fraction = 1 - y / VELOCITY_LANE_HEIGHT;
  return Math.min(127, Math.max(1, Math.round(fraction * 127)));
}

/** "Bar.beat" label for a step, 1-based, e.g. step 20 -> "2.2". */
export function beatLabel(step: number): string {
  const beat = Math.floor(step / STEPS_PER_BEAT);
  const bar = Math.floor(beat / 4) + 1;
  const beatInBar = (beat % 4) + 1;
  return beatInBar === 1 ? String(bar) : `${bar}.${beatInBar}`;
}

/** Full position for screen readers: bar.beat.sixteenth, 1-based, e.g. step 6 -> "1.2.3". */
export function positionLabel(step: number): string {
  const beat = Math.floor(step / STEPS_PER_BEAT);
  return `${Math.floor(beat / 4) + 1}.${(beat % 4) + 1}.${Math.floor(step % STEPS_PER_BEAT) + 1}`;
}
