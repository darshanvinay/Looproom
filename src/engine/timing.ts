/**
 * Pure tempo math. No Web Audio here, so everything is unit-testable.
 *
 * Vocabulary used across the engine:
 * - beat:  one quarter note. BPM counts beats per minute.
 * - step:  the smallest grid cell of the step sequencer. With
 *          stepsPerBeat = 4, a step is a sixteenth note.
 */

export const MIN_BPM = 20;
export const MAX_BPM = 999;
export const DEFAULT_BPM = 120;

export function clampBpm(bpm: number): number {
  if (!Number.isFinite(bpm)) {
    throw new RangeError(`BPM must be a finite number, got ${bpm}`);
  }
  return Math.min(MAX_BPM, Math.max(MIN_BPM, bpm));
}

export function secondsPerBeat(bpm: number): number {
  return 60 / bpm;
}

export function secondsPerStep(bpm: number, stepsPerBeat: number): number {
  if (!Number.isInteger(stepsPerBeat) || stepsPerBeat < 1) {
    throw new RangeError(`stepsPerBeat must be a positive integer, got ${stepsPerBeat}`);
  }
  return secondsPerBeat(bpm) / stepsPerBeat;
}
