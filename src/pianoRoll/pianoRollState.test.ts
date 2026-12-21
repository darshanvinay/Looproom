import { describe, expect, it } from 'vitest';
import {
  HIGHEST_PITCH,
  LOWEST_PITCH,
  createInitialPianoRoll,
  pianoRollReducer,
  type PianoRollAction,
  type PianoRollState,
} from './pianoRollState';

const add = (id: string, pitch = 60, start = 0, duration = 2, velocity = 100): PianoRollAction => ({
  type: 'addNote',
  note: { id, pitch, start, duration, velocity },
});
const run = (...actions: PianoRollAction[]) =>
  actions.reduce<PianoRollState>(pianoRollReducer, createInitialPianoRoll(2));
const note = (state: PianoRollState, id: string) => state.clip.notes.find((n) => n.id === id)!;

describe('pianoRollReducer', () => {
  it('starts with an empty 2-bar clip', () => {
    const state = createInitialPianoRoll();
    expect(state.clip).toEqual({ length: 32, notes: [] });
    expect(state.selectedId).toBeNull();
  });

  it('adds a note and selects it', () => {
    const state = run(add('a', 62, 4, 2, 90));
    expect(state.clip.notes).toEqual([{ id: 'a', pitch: 62, start: 4, duration: 2, velocity: 90 }]);
    expect(state.selectedId).toBe('a');
  });

  it('fits new notes into the clip and keyboard range', () => {
    const state = run(add('a', 200, 31, 4, 300), add('b', 0, -3, 0.2, 0));
    expect(note(state, 'a')).toMatchObject({ pitch: HIGHEST_PITCH, start: 28, duration: 4, velocity: 127 });
    expect(note(state, 'b')).toMatchObject({ pitch: LOWEST_PITCH, start: 0, duration: 1, velocity: 1 });
  });

  it('ignores a duplicate id', () => {
    const state = run(add('a'));
    expect(pianoRollReducer(state, add('a', 70))).toBe(state);
  });

  it('moves a note in pitch and time, keeping it inside the clip', () => {
    let state = run(add('a', 60, 0, 4));
    state = pianoRollReducer(state, { type: 'moveNote', id: 'a', pitch: 67, start: 8 });
    expect(note(state, 'a')).toMatchObject({ pitch: 67, start: 8, duration: 4 });
    state = pianoRollReducer(state, { type: 'moveNote', id: 'a', pitch: 67, start: 40 });
    expect(note(state, 'a').start).toBe(28);
  });

  it('returns the same state for a move that changes nothing', () => {
    const state = run(add('a', 60, 0));
    expect(pianoRollReducer(state, { type: 'moveNote', id: 'a', pitch: 60, start: 0 })).toBe(state);
  });

  it('resizes a note, at least one step and never past the end, and remembers the length', () => {
    let state = run(add('a', 60, 28, 2));
    state = pianoRollReducer(state, { type: 'resizeNote', id: 'a', duration: 3 });
    expect(note(state, 'a').duration).toBe(3);
    expect(state.defaultDuration).toBe(3);
    state = pianoRollReducer(state, { type: 'resizeNote', id: 'a', duration: 10 });
    expect(note(state, 'a').duration).toBe(4);
    state = pianoRollReducer(state, { type: 'resizeNote', id: 'a', duration: -2 });
    expect(note(state, 'a').duration).toBe(1);
  });

  it('sets velocity within 1..127', () => {
    let state = run(add('a'));
    state = pianoRollReducer(state, { type: 'setVelocity', id: 'a', velocity: 42.4 });
    expect(note(state, 'a').velocity).toBe(42);
    state = pianoRollReducer(state, { type: 'setVelocity', id: 'a', velocity: 0 });
    expect(note(state, 'a').velocity).toBe(1);
  });

  it('deletes one note and clears the selection if it was selected', () => {
    let state = run(add('a'), add('b', 64));
    state = pianoRollReducer(state, { type: 'deleteNote', id: 'b' });
    expect(state.clip.notes.map((n) => n.id)).toEqual(['a']);
    expect(state.selectedId).toBeNull();
  });

  it('selects only existing notes', () => {
    const state = run(add('a'), { type: 'select', id: null });
    expect(pianoRollReducer(state, { type: 'select', id: 'a' }).selectedId).toBe('a');
    expect(pianoRollReducer(state, { type: 'select', id: 'zzz' })).toBe(state);
  });

  it('clears all notes', () => {
    const state = run(add('a'), add('b'), { type: 'clear' });
    expect(state.clip.notes).toEqual([]);
    expect(state.clip.length).toBe(32);
  });

  it('changes length, dropping and trimming notes that no longer fit', () => {
    let state = run(add('a', 60, 0, 2), add('b', 60, 14, 4), add('c', 60, 20, 2));
    state = pianoRollReducer(state, { type: 'setBars', bars: 1 });
    expect(state.clip.length).toBe(16);
    expect(state.clip.notes.map((n) => [n.id, n.duration])).toEqual([
      ['a', 2],
      ['b', 2],
    ]);
    expect(pianoRollReducer(state, { type: 'setBars', bars: 4 }).clip.length).toBe(64);
  });

  it('never mutates its input', () => {
    const state = run(add('a'));
    const before = JSON.stringify(state);
    pianoRollReducer(state, { type: 'moveNote', id: 'a', pitch: 70, start: 3 });
    pianoRollReducer(state, { type: 'deleteNote', id: 'a' });
    expect(JSON.stringify(state)).toBe(before);
  });
});
