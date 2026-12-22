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
    expect(state.selectedIds).toEqual([]);
  });

  it('adds a note and selects it', () => {
    const state = run(add('a', 62, 4, 2, 90));
    expect(state.clip.notes).toEqual([{ id: 'a', pitch: 62, start: 4, duration: 2, velocity: 90 }]);
    expect(state.selectedIds).toEqual(['a']);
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
    expect(state.selectedIds).toEqual([]);
  });

  it('selects only existing notes', () => {
    const state = run(add('a'), { type: 'select', id: null });
    expect(pianoRollReducer(state, { type: 'select', id: 'a' }).selectedIds).toEqual(['a']);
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

  it('keeps notes on a fine grid, with room for thirty-seconds and triplets', () => {
    const third = 4 / 3;
    let state = run({ type: 'setSnap', snap: 1 / 2 }, add('a', 60, third, 1 / 2), add('b', 60, 2.0001, 0.1));
    expect(note(state, 'a')).toMatchObject({ start: third, duration: 0.5 });
    expect(note(state, 'b')).toMatchObject({ start: 2, duration: 0.5 });
    for (let i = 0; i < 9; i += 1) state = pianoRollReducer(state, { type: 'moveNotes', origins: [note(state, 'a')], deltaStep: 2 / 3, deltaPitch: 0 });
    expect(note(state, 'a').start).toBe(Math.round((third + 6) * 24) / 24);
    expect(pianoRollReducer(state, { type: 'setSnap', snap: 0.3 })).toBe(state);
  });

  it('slices, keeping what each part had', () => {
    const state = run(add('a', 60, 2, 4, 80), add('b', 64, 8, 2));
    const cuts = [{ id: 'a', newId: 'a2' }, { id: 'b', newId: 'b2' }];
    const next = pianoRollReducer(state, { type: 'sliceNotes', cuts, at: 5 });
    expect(next.clip.notes.map((n) => [n.id, n.start, n.duration, n.velocity])).toEqual([['a', 2, 3, 80], ['a2', 5, 1, 80], ['b', 8, 2, 100]]);
    expect(pianoRollReducer(state, { type: 'sliceNotes', cuts, at: 2 })).toBe(state);
  });

  it('mutes and unmutes', () => {
    const state = run(add('a'), add('b', 64));
    const muted = pianoRollReducer(state, { type: 'setMuted', ids: ['a'], muted: true });
    expect(muted.clip.notes.map((n) => n.muted)).toEqual([true, undefined]);
    expect(pianoRollReducer(muted, { type: 'setMuted', ids: ['a'], muted: false }).clip).toEqual(state.clip);
  });

  it('paints beside notes, not over them', () => {
    const state = run(add('x', 60, 3, 2));
    const notes = [0, 2, 4, 6, 31].map((start) => ({ id: `p${start}`, pitch: 60, start, duration: 2, velocity: 100 }));
    expect(pianoRollReducer(state, { type: 'paintNotes', notes }).clip.notes.map((n) => n.id)).toEqual(['x', 'p0', 'p6']);
    expect(pianoRollReducer(state, { type: 'paintNotes', notes: notes.map((n) => ({ ...n, pitch: 61 })) }).clip.notes).toHaveLength(5);
  });

  it('quantizes starts to the nearest line, and keeps lengths', () => {
    const state = run({ type: 'setSnap', snap: 1 / 2 }, add('a', 60, 1.5, 3), add('b', 60, 5.5, 1), add('c', 60, 31, 1));
    const next = pianoRollReducer(state, { type: 'quantize', ids: ['a', 'b', 'c'], grid: 4 });
    expect(next.clip.notes.map((n) => [n.start, n.duration])).toEqual([[0, 3], [4, 1], [28, 1]]);
    expect(pianoRollReducer(next, { type: 'quantize', ids: ['a', 'b', 'c'], grid: 4 })).toBe(next);
  });

  it('connects notes: each ends where the next starts', () => {
    const state = run({ type: 'setSnap', snap: 1 / 2 }, add('a', 60, 0, 1), add('b', 64, 0, 2), add('c', 62, 4, 8), add('d', 65, 6, 1));
    const connect = (...ids: string[]) => pianoRollReducer(state, { type: 'legato', ids }).clip.notes.map((n) => n.duration);
    expect(connect('a', 'b', 'c', 'd')).toEqual([4, 4, 2, 1]); // the chord together, the overlap shortened, the last as it was
    expect(connect('a', 'd')).toEqual([6, 2, 8, 1]); // only what is given
    expect(connect('d')).toEqual([1, 2, 8, 1]);
  });

  it('makes a group louder together', () => {
    const state = run(add('a', 60, 0, 2, 50), add('b', 60, 4, 2, 120));
    const next = pianoRollReducer(state, { type: 'shiftVelocities', origins: state.clip.notes, delta: 20 });
    expect(next.clip.notes.map((n) => n.velocity)).toEqual([70, 127]);
    // From how they were, so going back down restores the difference.
    expect(pianoRollReducer(next, { type: 'shiftVelocities', origins: state.clip.notes, delta: 0 }).clip).toEqual(state.clip);
  });

  describe('multiple selection', () => {
    const three = () => run(add('a', 60, 0, 2), add('b', 64, 4, 2), add('c', 67, 8, 4));

    it('toggles notes in and out of the selection', () => {
      let state = three(); // 'c' was added last, so it is selected
      state = pianoRollReducer(state, { type: 'toggleSelect', id: 'a' });
      expect(state.selectedIds).toEqual(['c', 'a']);
      state = pianoRollReducer(state, { type: 'toggleSelect', id: 'c' });
      expect(state.selectedIds).toEqual(['a']);
      expect(pianoRollReducer(state, { type: 'toggleSelect', id: 'zzz' })).toBe(state);
      expect(pianoRollReducer(state, { type: 'select', id: 'b' }).selectedIds).toEqual(['b']);
    });

    it('extends every selected note by the same amount', () => {
      const state = three();
      const origins = [note(state, 'b'), note(state, 'a'), note(state, 'c')];
      const next = pianoRollReducer(state, { type: 'resizeNotes', origins, delta: 3 });
      expect(next.clip.notes.map((n) => n.duration)).toEqual([5, 5, 7]);
      expect(next.defaultDuration).toBe(5); // from the dragged note, 'b'
      const shrunk = pianoRollReducer(state, { type: 'resizeNotes', origins, delta: -3 });
      expect(shrunk.clip.notes.map((n) => n.duration)).toEqual([1, 1, 1]);
    });

    it('stops each note at the end of the clip when extending', () => {
      const state = run(add('a', 60, 0, 2), add('b', 60, 28, 2));
      const next = pianoRollReducer(state, { type: 'resizeNotes', origins: state.clip.notes, delta: 10 });
      expect(next.clip.notes.map((n) => n.duration)).toEqual([12, 4]);
    });

    it('moves a group together, keeping its shape at the edges', () => {
      const state = three();
      const origins = state.clip.notes;
      const moved = pianoRollReducer(state, { type: 'moveNotes', origins, deltaStep: 2, deltaPitch: 1 });
      expect(moved.clip.notes.map((n) => [n.start, n.pitch])).toEqual([
        [2, 61],
        [6, 65],
        [10, 68],
      ]);
      const pushed = pianoRollReducer(state, { type: 'moveNotes', origins, deltaStep: -5, deltaPitch: 100 });
      expect(pushed.clip.notes.map((n) => [n.start, n.pitch])).toEqual([
        [0, HIGHEST_PITCH - 7],
        [4, HIGHEST_PITCH - 3],
        [8, HIGHEST_PITCH],
      ]);
    });

    it('sets velocity and deletes across the selection', () => {
      let state = three();
      state = pianoRollReducer(state, { type: 'setVelocities', ids: ['a', 'c'], velocity: 30 });
      expect(state.clip.notes.map((n) => n.velocity)).toEqual([30, 100, 30]);
      state = pianoRollReducer(state, { type: 'deleteNotes', ids: ['a', 'c'] });
      expect(state.clip.notes.map((n) => n.id)).toEqual(['b']);
      expect(state.selectedIds).toEqual([]);
    });
  });
});
