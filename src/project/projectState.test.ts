import { describe, expect, it } from 'vitest';
import { buildSong } from './buildSong';
import { createInitialProject, projectReducer, type ProjectAction, type ProjectState } from './projectState';

const run = (...actions: ProjectAction[]) => actions.reduce<ProjectState>(projectReducer, createInitialProject());
const toggleKick: ProjectAction = { type: 'sequencer', action: { type: 'toggleStep', instrument: 'kick', step: 0 } };
const drawNote: ProjectAction = {
  type: 'pianoRoll',
  action: { type: 'addNote', note: { id: 'n', pitch: 60, start: 0, duration: 4, velocity: 100 } },
};
const place = (id: string, trackId: string, patternId: string, start: number, length = 16): ProjectAction => ({
  type: 'arrangement',
  action: { type: 'addClip', clip: { id, trackId, patternId, start, length } },
});
const songOf = (state: ProjectState) => buildSong(state.patterns, state.arrangement, state.mixer.drumRoutes);

describe('projectReducer', () => {
  it('writes editor changes back to the open pattern', () => {
    const state = run(toggleKick, drawNote);
    expect(state.patterns[0]!.content).toBe(state.sequencer.pattern);
    expect(state.patterns[1]!.content).toBe(state.pianoRoll.clip);
    expect(state.sequencer.pattern.tracks.kick![0]).toBe(true);
  });

  it('leaves the library alone for changes that are not pattern edits', () => {
    const before = createInitialProject();
    const after = projectReducer(before, { type: 'sequencer', action: { type: 'setBpm', bpm: 90 } });
    expect(after.sequencer.bpm).toBe(90);
    expect(after.patterns).toBe(before.patterns);
  });

  it('adds an empty pattern or a copy, opens it, and edits it independently', () => {
    const state = run(
      toggleKick,
      { type: 'addPattern', id: 'b2', source: 'drums', copy: true },
      { type: 'sequencer', action: { type: 'toggleStep', instrument: 'kick', step: 4 } },
      { type: 'addPattern', id: 'b3', source: 'drums', copy: false },
    );
    const drums = state.patterns.flatMap((p) => (p.source === 'drums' ? [p] : []));
    expect(drums.map((p) => p.name)).toEqual(['Beat 1', 'Beat 2', 'Beat 3']);
    const hits = drums.map((p) => p.content.tracks.kick!.filter(Boolean).length);
    expect(hits).toEqual([1, 2, 0]);
    expect(state.openPatternIds.drums).toBe('b3');
  });

  it('opens a pattern in its editor, keeping tempo and volumes', () => {
    const state = run(
      drawNote,
      { type: 'sequencer', action: { type: 'setBpm', bpm: 90 } },
      { type: 'addPattern', id: 'm2', source: 'melody', copy: false },
      { type: 'openPattern', id: 'melody-1' },
    );
    expect(state.pianoRoll.clip.notes).toHaveLength(1);
    expect(state.pianoRoll.selectedIds).toEqual([]);
    expect(state.sequencer.bpm).toBe(90);
  });
});

describe('buildSong', () => {
  it('passes patterns by reference, so an edit reaches every clip', () => {
    let state = run(place('a', 'drums', 'beat-1', 0), place('b', 'drums', 'beat-1', 32), place('m', 'melody', 'melody-1', 16, 32));
    state = projectReducer(state, toggleKick);
    const [drums, melody] = songOf(state).tracks;
    expect(drums!.clips.map((c) => c.start)).toEqual([0, 32]);
    expect(drums!.clips[0]!.content).toBe(state.sequencer.pattern);
    expect(drums!.clips[1]!.content).toBe(state.sequencer.pattern);
    expect(melody!.clips[0]).toMatchObject({ start: 16, length: 32 });
  });

  it('leaves out clips whose pattern does not fit the track', () => {
    expect(songOf(run(place('x', 'drums', 'melody-1', 0), place('y', 'drums', 'gone', 32))).tracks[0]!.clips).toEqual([]);
  });
});
