import { MAX_VELOCITY, createEmptyClip, type MelodyClip, type Note } from '../engine';

/**
 * Everything the piano roll edits, as plain data. Pure reducer: no React, no
 * Web Audio. Every action keeps notes inside the clip and the visible pitch
 * range, so the engine never sees an invalid note.
 */

export const STEPS_PER_BAR = 16;
export const BAR_OPTIONS = [1, 2, 4] as const;
/** Visible keyboard range: C2 (36) to C6 (84). */
export const LOWEST_PITCH = 36;
export const HIGHEST_PITCH = 84;
export const DEFAULT_VELOCITY = 100;
export const DEFAULT_MELODY_VOLUME = 0.7;

export interface PianoRollState {
  clip: MelodyClip;
  selectedId: string | null;
  /** Length used for the next new note: the last length the user drew or resized to. */
  defaultDuration: number;
  volume: number;
}

export type PianoRollAction =
  | { type: 'addNote'; note: Note }
  | { type: 'moveNote'; id: string; pitch: number; start: number }
  | { type: 'resizeNote'; id: string; duration: number }
  | { type: 'setVelocity'; id: string; velocity: number }
  | { type: 'deleteNote'; id: string }
  | { type: 'select'; id: string | null }
  | { type: 'clear' }
  | { type: 'setBars'; bars: number }
  | { type: 'setVolume'; volume: number };

let idCounter = 0;
/** Fresh note id. Ids are generated outside the reducer so it stays pure. */
export function newNoteId(): string {
  idCounter += 1;
  return `note-${Date.now().toString(36)}-${idCounter}`;
}

export function createInitialPianoRoll(bars = 2): PianoRollState {
  return {
    clip: createEmptyClip(bars * STEPS_PER_BAR),
    selectedId: null,
    defaultDuration: 2,
    volume: DEFAULT_MELODY_VOLUME,
  };
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function clampPitch(pitch: number): number {
  return clamp(Math.round(pitch), LOWEST_PITCH, HIGHEST_PITCH);
}

export function clampVelocity(velocity: number): number {
  return clamp(Math.round(velocity), 1, MAX_VELOCITY);
}

/** Force a note to fit the clip: start on the grid, at least one step long, no overhang. */
export function fitNote(note: Note, length: number): Note {
  const duration = clamp(Math.round(note.duration), 1, length);
  const start = clamp(Math.round(note.start), 0, length - duration);
  return {
    ...note,
    pitch: clampPitch(note.pitch),
    start,
    duration,
    velocity: clampVelocity(note.velocity),
  };
}

function updateNote(state: PianoRollState, id: string, update: (note: Note) => Note): PianoRollState {
  const index = state.clip.notes.findIndex((n) => n.id === id);
  if (index < 0) return state;
  const current = state.clip.notes[index]!;
  const next = update(current);
  if (
    next.pitch === current.pitch &&
    next.start === current.start &&
    next.duration === current.duration &&
    next.velocity === current.velocity
  ) {
    return state; // no-op drags don't produce new state (or engine updates)
  }
  const notes = state.clip.notes.slice();
  notes[index] = next;
  return { ...state, clip: { ...state.clip, notes } };
}

export function pianoRollReducer(state: PianoRollState, action: PianoRollAction): PianoRollState {
  const { length } = state.clip;
  switch (action.type) {
    case 'addNote': {
      if (state.clip.notes.some((n) => n.id === action.note.id)) return state;
      const note = fitNote(action.note, length);
      return { ...state, clip: { ...state.clip, notes: [...state.clip.notes, note] }, selectedId: note.id };
    }
    case 'moveNote':
      return updateNote(state, action.id, (note) => fitNote({ ...note, pitch: action.pitch, start: action.start }, length));
    case 'resizeNote': {
      const next = updateNote(state, action.id, (note) => {
        const duration = clamp(Math.round(action.duration), 1, length - note.start);
        return { ...note, duration };
      });
      const note = next.clip.notes.find((n) => n.id === action.id);
      return note && note.duration !== state.defaultDuration ? { ...next, defaultDuration: note.duration } : next;
    }
    case 'setVelocity':
      if (!Number.isFinite(action.velocity)) return state;
      return updateNote(state, action.id, (note) => ({ ...note, velocity: clampVelocity(action.velocity) }));
    case 'deleteNote': {
      const notes = state.clip.notes.filter((n) => n.id !== action.id);
      if (notes.length === state.clip.notes.length) return state;
      return {
        ...state,
        clip: { ...state.clip, notes },
        selectedId: state.selectedId === action.id ? null : state.selectedId,
      };
    }
    case 'select':
      if (action.id !== null && !state.clip.notes.some((n) => n.id === action.id)) return state;
      return state.selectedId === action.id ? state : { ...state, selectedId: action.id };
    case 'clear':
      return { ...state, clip: { ...state.clip, notes: [] }, selectedId: null };
    case 'setBars': {
      if (!Number.isInteger(action.bars) || action.bars < 1) return state;
      const newLength = action.bars * STEPS_PER_BAR;
      // Shortening drops notes that start past the new end and trims the rest.
      const notes = state.clip.notes
        .filter((n) => n.start < newLength)
        .map((n) => ({ ...n, duration: Math.min(n.duration, newLength - n.start) }));
      const selectedId = notes.some((n) => n.id === state.selectedId) ? state.selectedId : null;
      return { ...state, clip: { length: newLength, notes }, selectedId };
    }
    case 'setVolume':
      if (!Number.isFinite(action.volume)) return state;
      return { ...state, volume: clamp(action.volume, 0, 1) };
  }
}
