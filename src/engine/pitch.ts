/**
 * Pure pitch helpers. MIDI note numbers throughout: 60 is middle C (C4),
 * 69 is A4 = 440 Hz. No Web Audio, so everything is unit-testable.
 */

export const MIN_PITCH = 0;
export const MAX_PITCH = 127;

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
const BLACK = new Set([1, 3, 6, 8, 10]);

/** Equal temperament, A4 (69) = 440 Hz. */
export function midiToFrequency(pitch: number): number {
  return 440 * 2 ** ((pitch - 69) / 12);
}

/** Scientific pitch notation: 60 -> "C4", 61 -> "C#4", 21 -> "A0". */
export function noteName(pitch: number): string {
  const pc = ((pitch % 12) + 12) % 12;
  return `${NAMES[pc]}${Math.floor(pitch / 12) - 1}`;
}

export function isBlackKey(pitch: number): boolean {
  return BLACK.has(((pitch % 12) + 12) % 12);
}
