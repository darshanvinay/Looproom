/**
 * A melody clip: MIDI-style notes on a looping timeline.
 *
 * Time is measured in steps, the same unit the scheduler counts (with
 * stepsPerBeat = 4, a step is a sixteenth note). Starts and durations may be
 * fractional; the UI snaps to whole steps today, the engine doesn't care.
 *
 * Plain serializable data, like `Pattern`, so it can be stored, persisted or
 * synced later without changes.
 */

export interface Note {
  id: string;
  /** MIDI note number, 0..127 (60 = C4). */
  pitch: number;
  /** Start, in steps from the beginning of the clip. */
  start: number;
  /** Length in steps (> 0). */
  duration: number;
  /** MIDI velocity, 1..127. */
  velocity: number;
  /** Kept, but not played. */
  muted?: boolean;
}

export interface MelodyClip {
  /** Steps before the clip loops. */
  length: number;
  notes: readonly Note[];
}

export const MAX_VELOCITY = 127;

export function createEmptyClip(length: number): MelodyClip {
  if (!Number.isInteger(length) || length < 1) {
    throw new RangeError(`Clip length must be a positive integer, got ${length}`);
  }
  return { length, notes: [] };
}

export interface NoteEvent {
  note: Note;
  /** Where in the step the note starts, in steps: 0 <= offset < 1. */
  offset: number;
}

/**
 * Notes that start during absolute step `absoluteStep` (wrapped to the clip),
 * with their offset into that step. The scheduler calls this once per step,
 * so each note is found exactly once per loop.
 */
export function notesAtStep(clip: MelodyClip, absoluteStep: number): NoteEvent[] {
  const position = absoluteStep % clip.length;
  const events: NoteEvent[] = [];
  for (const note of clip.notes) {
    if (!note.muted && note.start >= position && note.start < position + 1 && note.start < clip.length) {
      events.push({ note, offset: note.start - position });
    }
  }
  return events;
}
