import { MAX_VELOCITY, createEmptyClip, fitInstrument, type InstrumentConfig, type MelodyClip, type Note } from '../engine';
import { createInstrument } from '../sounds/sound';

/**
 * Everything the piano roll edits, as plain data. Pure reducer: no React, no
 * Web Audio. Every action keeps notes inside the clip and the visible pitch
 * range, so the engine never sees an invalid note.
 */

export const STEPS_PER_BAR = 16;
export const BAR_OPTIONS = [1, 2, 4, 8] as const;
/** Pasting lengthens a melody up to this. */
export const MAX_PASTE_BARS = BAR_OPTIONS.at(-1)!;
/** Visible keyboard range: C2 (36) to C6 (84). */
export const LOWEST_PITCH = 36;
export const HIGHEST_PITCH = 84;
export const DEFAULT_VELOCITY = 100;

/**
 * Notes sit on a grid of this many parts of a step. It has a place for
 * thirty-seconds and for triplets, and rounding to it keeps thirds from drifting.
 */
const GRID_PARTS = 24;
export const onGrid = (steps: number) => Math.round(steps * GRID_PARTS) / GRID_PARTS;

/** In steps: a step is a sixteenth. */
export const NOTE_SNAP_OPTIONS = [
  { label: '1/4', steps: 4 },
  { label: '1/8', steps: 2 },
  { label: '1/8 triplet', steps: 4 / 3 },
  { label: '1/16', steps: 1 },
  { label: '1/16 triplet', steps: 2 / 3 },
  { label: '1/32', steps: 1 / 2 },
] as const;
/** The shortest note there can be. */
export const MIN_DURATION = 1 / 2;

export interface PianoRollState {
  clip: MelodyClip;
  /** Selected notes, in the order they were selected. The last one is the "primary" note. */
  selectedIds: readonly string[];
  /** Length used for the next new note: the last length the user drew or resized to. */
  defaultDuration: number;
  /** What plays the clip. */
  instrument: InstrumentConfig;
  /** Where Paste puts notes, in steps. */
  cursor: number;
  /** Grid that edits snap to, in steps. */
  snap: number;
}

export type PianoRollAction =
  | { type: 'addNote'; note: Note }
  | { type: 'moveNote'; id: string; pitch: number; start: number }
  | { type: 'resizeNote'; id: string; duration: number }
  | { type: 'setVelocity'; id: string; velocity: number }
  | { type: 'deleteNote'; id: string }
  | { type: 'select'; id: string | null }
  | { type: 'toggleSelect'; id: string }
  | { type: 'selectMany'; ids: readonly string[] }
  | { type: 'setCursor'; step: number }
  /** Adds the notes exactly as they are, lengthening the melody if they need it, and selects them. */
  | { type: 'pasteNotes'; notes: readonly Note[] }
  /** Move a group by one offset. `origins` are the notes as they were when the drag began. */
  | { type: 'moveNotes'; origins: readonly Note[]; deltaStep: number; deltaPitch: number }
  /** Lengthen or shorten a group by one offset. The first origin is the note being dragged. */
  | { type: 'resizeNotes'; origins: readonly Note[]; delta: number }
  | { type: 'setVelocities'; ids: readonly string[]; velocity: number }
  | { type: 'deleteNotes'; ids: readonly string[] }
  /** Louder or softer by the same amount. */
  | { type: 'shiftVelocities'; origins: readonly Note[]; delta: number }
  | { type: 'setMuted'; ids: readonly string[]; muted: boolean }
  /** Cut notes in two at a position. `newId` is for the second part. */
  | { type: 'sliceNotes'; cuts: readonly { id: string; newId: string }[]; at: number }
  /** Adds those that don't cover a note already there. */
  | { type: 'paintNotes'; notes: readonly Note[] }
  /** Move the notes' starts to the nearest grid line. */
  | { type: 'quantize'; ids: readonly string[]; grid: number }
  /** End each note where the next of them starts. Notes of a chord end together, and the last ones stay as they are. */
  | { type: 'legato'; ids: readonly string[] }
  | { type: 'setSnap'; snap: number }
  | { type: 'clear' }
  | { type: 'setBars'; bars: number }
  /** Another sound or changed settings, for the same instrument: its id doesn't change. */
  | { type: 'setInstrument'; instrument: InstrumentConfig };

let idCounter = 0;
/** Fresh note id. Ids are generated outside the reducer so it stays pure. */
export function newNoteId(): string {
  idCounter += 1;
  return `note-${Date.now().toString(36)}-${idCounter}`;
}

export function createInitialPianoRoll(bars = 2): PianoRollState {
  return {
    clip: createEmptyClip(bars * STEPS_PER_BAR),
    selectedIds: [],
    defaultDuration: 2,
    instrument: createInstrument('instrument-1'),
    cursor: 0,
    snap: 1,
  };
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function clampPitch(pitch: number): number {
  return clamp(Math.round(pitch), LOWEST_PITCH, HIGHEST_PITCH);
}

export function clampVelocity(velocity: number): number {
  return clamp(Math.round(velocity), 1, MAX_VELOCITY);
}

/** Force a note to fit the clip: start on the grid, at least `shortest` long, no overhang. */
export function fitNote(note: Note, length: number, shortest = 1): Note {
  const duration = clamp(onGrid(note.duration), shortest, length);
  const start = onGrid(clamp(onGrid(note.start), 0, length - duration));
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

/** Apply `update` to each note named in `origins`; unchanged if nothing actually changed. */
function updateNotes(
  state: PianoRollState,
  origins: readonly Note[],
  update: (origin: Note, current: Note) => Note,
): PianoRollState {
  const byId = new Map(origins.map((o) => [o.id, o]));
  let changed = false;
  const notes = state.clip.notes.map((note) => {
    const origin = byId.get(note.id);
    if (!origin) return note;
    const next = update(origin, note);
    if (
      next.pitch === note.pitch &&
      next.start === note.start &&
      next.duration === note.duration &&
      next.velocity === note.velocity
    ) {
      return note;
    }
    changed = true;
    return next;
  });
  return changed ? { ...state, clip: { ...state.clip, notes } } : state;
}

function deleteNotes(state: PianoRollState, ids: readonly string[]): PianoRollState {
  const notes = state.clip.notes.filter((n) => !ids.includes(n.id));
  if (notes.length === state.clip.notes.length) return state;
  return {
    ...state,
    clip: { ...state.clip, notes },
    selectedIds: state.selectedIds.filter((id) => !ids.includes(id)),
  };
}

export function pianoRollReducer(state: PianoRollState, action: PianoRollAction): PianoRollState {
  const { length } = state.clip;
  /** A finer grid allows shorter notes. */
  const shortest = Math.max(MIN_DURATION, Math.min(1, onGrid(state.snap)));
  switch (action.type) {
    case 'addNote': {
      if (state.clip.notes.some((n) => n.id === action.note.id)) return state;
      const note = fitNote(action.note, length, shortest);
      return { ...state, clip: { ...state.clip, notes: [...state.clip.notes, note] }, selectedIds: [note.id] };
    }
    case 'moveNote':
      return updateNote(state, action.id, (note) => fitNote({ ...note, pitch: action.pitch, start: action.start }, length, shortest));
    case 'resizeNote': {
      const next = updateNote(state, action.id, (note) => {
        const duration = onGrid(clamp(onGrid(action.duration), shortest, length - note.start));
        return { ...note, duration };
      });
      const note = next.clip.notes.find((n) => n.id === action.id);
      return note && note.duration !== state.defaultDuration ? { ...next, defaultDuration: note.duration } : next;
    }
    case 'setVelocity':
      if (!Number.isFinite(action.velocity)) return state;
      return updateNote(state, action.id, (note) => ({ ...note, velocity: clampVelocity(action.velocity) }));
    case 'deleteNote':
      return deleteNotes(state, [action.id]);
    case 'deleteNotes':
      return deleteNotes(state, action.ids);
    case 'select': {
      if (action.id === null) return state.selectedIds.length === 0 ? state : { ...state, selectedIds: [] };
      if (!state.clip.notes.some((n) => n.id === action.id)) return state;
      if (state.selectedIds.length === 1 && state.selectedIds[0] === action.id) return state;
      return { ...state, selectedIds: [action.id] };
    }
    case 'toggleSelect': {
      if (!state.clip.notes.some((n) => n.id === action.id)) return state;
      const selectedIds = state.selectedIds.includes(action.id)
        ? state.selectedIds.filter((id) => id !== action.id)
        : [...state.selectedIds, action.id];
      return { ...state, selectedIds };
    }
    case 'selectMany':
      return { ...state, selectedIds: state.clip.notes.filter((n) => action.ids.includes(n.id)).map((n) => n.id) };
    case 'setCursor':
      return { ...state, cursor: clamp(action.step, 0, MAX_PASTE_BARS * STEPS_PER_BAR) };
    case 'pasteNotes': {
      const end = Math.max(...action.notes.map((n) => n.start + n.duration));
      const bars = [length / STEPS_PER_BAR, ...BAR_OPTIONS].find((b) => b * STEPS_PER_BAR >= Math.max(end, length));
      if (action.notes.length === 0 || bars === undefined) return state;
      const clip = { length: bars * STEPS_PER_BAR, notes: [...state.clip.notes, ...action.notes] };
      return { ...state, clip, selectedIds: action.notes.map((n) => n.id) };
    }
    case 'moveNotes': {
      const origins = action.origins.filter((o) => state.clip.notes.some((n) => n.id === o.id));
      if (origins.length === 0) return state;
      // Clamp the shared offset so the whole group stays inside the clip and keyboard,
      // keeping the notes' spacing instead of squashing them against an edge.
      const minStart = Math.min(...origins.map((o) => o.start));
      const maxEnd = Math.max(...origins.map((o) => o.start + o.duration));
      const minPitch = Math.min(...origins.map((o) => o.pitch));
      const maxPitch = Math.max(...origins.map((o) => o.pitch));
      const dStep = onGrid(clamp(onGrid(action.deltaStep), -minStart, length - maxEnd));
      const dPitch = clamp(Math.round(action.deltaPitch), LOWEST_PITCH - minPitch, HIGHEST_PITCH - maxPitch);
      return updateNotes(state, origins, (o, note) => ({ ...note, start: onGrid(o.start + dStep), pitch: o.pitch + dPitch }));
    }
    case 'resizeNotes': {
      const delta = onGrid(action.delta);
      const next = updateNotes(state, action.origins, (o, note) => ({
        ...note,
        // A note that is shorter already may stay so.
        duration: onGrid(clamp(o.duration + delta, Math.min(shortest, o.duration), length - note.start)),
      }));
      const lead = next.clip.notes.find((n) => n.id === action.origins[0]?.id);
      return lead && lead.duration !== next.defaultDuration ? { ...next, defaultDuration: lead.duration } : next;
    }
    case 'setVelocities': {
      if (!Number.isFinite(action.velocity)) return state;
      const velocity = clampVelocity(action.velocity);
      const origins = state.clip.notes.filter((n) => action.ids.includes(n.id));
      return updateNotes(state, origins, (_, note) => ({ ...note, velocity }));
    }
    case 'shiftVelocities':
      if (!Number.isFinite(action.delta)) return state;
      return updateNotes(state, action.origins, (o, note) => ({ ...note, velocity: clampVelocity(o.velocity + action.delta) }));
    case 'setMuted': {
      const { ids, muted } = action;
      if (!state.clip.notes.some((n) => ids.includes(n.id) && (n.muted ?? false) !== muted)) return state;
      const notes = state.clip.notes.map((n) => {
        if (!ids.includes(n.id)) return n;
        const { muted: _, ...audible } = n;
        return muted ? { ...audible, muted } : audible;
      });
      return { ...state, clip: { ...state.clip, notes } };
    }
    case 'sliceNotes': {
      const at = onGrid(action.at);
      const cuts = new Map(action.cuts.map((c) => [c.id, c.newId]));
      let sliced = false;
      const notes = state.clip.notes.flatMap((n) => {
        const newId = cuts.get(n.id);
        const first = onGrid(at - n.start);
        const second = onGrid(n.duration - first);
        if (!newId || first < MIN_DURATION || second < MIN_DURATION || state.clip.notes.some((o) => o.id === newId)) return [n];
        sliced = true;
        return [{ ...n, duration: first }, { ...n, id: newId, start: at, duration: second }];
      });
      return sliced ? { ...state, clip: { ...state.clip, notes } } : state;
    }
    case 'paintNotes': {
      const notes = [...state.clip.notes];
      for (const wanted of action.notes) {
        const note = { ...wanted, start: onGrid(wanted.start), duration: onGrid(wanted.duration) };
        const fits = note.start >= 0 && note.duration >= MIN_DURATION && onGrid(note.start + note.duration) <= length;
        const covers = (n: Note) => n.pitch === note.pitch && onGrid(n.start + n.duration) > note.start && n.start < onGrid(note.start + note.duration);
        if (fits && !notes.some((n) => n.id === note.id || covers(n))) notes.push(note);
      }
      return notes.length === state.clip.notes.length ? state : { ...state, clip: { ...state.clip, notes } };
    }
    case 'quantize': {
      const { ids, grid } = action;
      if (!(grid > 0)) return state;
      const lastLine = (Math.ceil(length / grid - 1e-6) - 1) * grid;
      return updateNotes(state, state.clip.notes.filter((n) => ids.includes(n.id)), (o, note) => {
        const start = onGrid(Math.min(Math.round(o.start / grid) * grid, lastLine));
        return { ...note, start, duration: onGrid(Math.min(o.duration, length - start)) };
      });
    }
    case 'legato': {
      const group = state.clip.notes.filter((n) => action.ids.includes(n.id));
      return updateNotes(state, group, (_, note) => {
        // Starts closer than the shortest note belong to the same, strummed chord.
        const later = group.map((n) => n.start).filter((start) => onGrid(start - note.start) >= MIN_DURATION);
        return later.length === 0 ? note : { ...note, duration: onGrid(Math.min(...later) - note.start) };
      });
    }
    case 'setSnap':
      return NOTE_SNAP_OPTIONS.some((o) => o.steps === action.snap) ? { ...state, snap: action.snap } : state;
    case 'clear':
      return { ...state, clip: { ...state.clip, notes: [] }, selectedIds: [] };
    case 'setBars': {
      if (!Number.isInteger(action.bars) || action.bars < 1) return state;
      const newLength = action.bars * STEPS_PER_BAR;
      // Shortening drops notes that start past the new end and trims the rest.
      const notes = state.clip.notes
        .filter((n) => n.start < newLength)
        .map((n) => ({ ...n, duration: Math.max(MIN_DURATION, onGrid(Math.min(n.duration, newLength - n.start))) }))
        .filter((n) => n.start + n.duration <= newLength + 1e-9);
      const selectedIds = state.selectedIds.filter((id) => notes.some((n) => n.id === id));
      return { ...state, clip: { length: newLength, notes }, selectedIds, cursor: Math.min(state.cursor, newLength) };
    }
    case 'setInstrument':
      return { ...state, instrument: { ...fitInstrument(action.instrument), id: state.instrument.id } };
  }
}
