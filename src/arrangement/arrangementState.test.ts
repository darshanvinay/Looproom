import { describe, expect, it } from 'vitest';
import {
  arrangementReducer,
  createInitialArrangement,
  freeTrackAt,
  type ArrangementAction,
  type ArrangementClip,
  type ArrangementState,
} from './arrangementState';

const clip = (id: string, start: number, length = 16, trackId = 'drums'): ArrangementClip => ({
  id,
  trackId,
  patternId: trackId === 'drums' ? 'beat-1' : 'melody-1',
  start,
  length,
});
const apply = (state: ArrangementState, ...actions: ArrangementAction[]) => actions.reduce(arrangementReducer, state);
const withClips = (...clips: ArrangementClip[]): ArrangementState => ({ ...createInitialArrangement(), clips });
const starts = (state: ArrangementState) => Object.fromEntries(state.clips.map((c) => [c.id, c.start]));

describe('arrangementReducer', () => {
  it('starts with a Drums and a Melody track and no clips', () => {
    const state = createInitialArrangement();
    expect(state.tracks.map((t) => t.name)).toEqual(['Drums', 'Melody']);
    expect(state.clips).toEqual([]);
  });

  it('adds a clip at the wanted place, or the next free one, and selects it', () => {
    let state = apply(withClips(), { type: 'addClip', clip: clip('a', 0) }, { type: 'addClip', clip: clip('b', 24) });
    state = apply(state, { type: 'addClip', clip: clip('c', 0) });
    expect(starts(state)).toEqual({ a: 0, b: 24, c: 40 }); // 16..24 is too small for c
    expect(state.selectedIds).toEqual(['c']);
    // Another track is free at the same time.
    expect(starts(apply(state, { type: 'addClip', clip: clip('m', 0, 32, 'melody') })).m).toBe(0);
  });

  it('ignores a clip for an unknown track or with a used id', () => {
    const state = withClips(clip('a', 0));
    expect(apply(state, { type: 'addClip', clip: clip('b', 0, 16, 'nope') })).toBe(state);
    expect(apply(state, { type: 'addClip', clip: clip('a', 32) })).toBe(state);
  });

  it('moves clips from where the drag began, stopping at the timeline start', () => {
    const state = withClips(clip('a', 16), clip('m', 32, 16, 'melody'));
    const origins = state.clips;
    expect(starts(apply(state, { type: 'moveClips', origins, delta: 16 }))).toEqual({ a: 32, m: 48 });
    expect(starts(apply(state, { type: 'moveClips', origins, delta: -100 }))).toEqual({ a: 0, m: 16 });
  });

  it('will not move a clip onto another, but can pass over it', () => {
    const state = withClips(clip('a', 0), clip('b', 16));
    const origins = [state.clips[0]!];
    expect(apply(state, { type: 'moveClips', origins, delta: 8 })).toBe(state);
    expect(starts(apply(state, { type: 'moveClips', origins, delta: 32 }))).toEqual({ a: 32, b: 16 });
  });

  it('resizes up to the next clip and down to one step', () => {
    const state = withClips(clip('a', 0), clip('b', 32));
    const length = (n: number) => apply(state, { type: 'resizeClip', id: 'a', length: n }).clips[0]!.length;
    expect(length(24)).toBe(24);
    expect(length(100)).toBe(32);
    expect(length(-4)).toBe(1);
  });

  it('duplicates right after the original, sharing the pattern, and selects the copy', () => {
    const state = apply(withClips(clip('a', 0)), { type: 'duplicateClips', ids: ['a'], newIds: ['a2'] });
    expect(state.clips[1]).toEqual({ ...clip('a', 16), id: 'a2' });
    expect(state.selectedIds).toEqual(['a2']);
  });

  it('duplicates a group with its spacing, past anything in the way', () => {
    const state = apply(withClips(clip('a', 0), clip('m', 16, 16, 'melody'), clip('b', 32)), {
      type: 'duplicateClips',
      ids: ['a', 'm'],
      newIds: ['a2', 'm2'],
    });
    expect(starts(state)).toMatchObject({ a2: 48, m2: 64 });
  });

  it('deletes clips and drops them from the selection', () => {
    const state = apply(withClips(clip('a', 0), clip('b', 16)), { type: 'select', id: 'a' }, { type: 'toggleSelect', id: 'b' });
    expect(state.selectedIds).toEqual(['a', 'b']);
    const next = apply(state, { type: 'deleteClips', ids: ['a'] });
    expect(next.clips.map((c) => c.id)).toEqual(['b']);
    expect(next.selectedIds).toEqual(['b']);
  });

  it('sets mute, solo and volume per track', () => {
    const state = apply(
      withClips(),
      { type: 'setTrackMix', trackId: 'drums', mix: { muted: true } },
      { type: 'setTrackMix', trackId: 'melody', mix: { volume: 3 } },
    );
    expect(state.tracks[0]).toMatchObject({ muted: true, volume: 1 });
    expect(state.tracks[1]).toMatchObject({ muted: false, volume: 1 });
  });

  it('setting a loop range turns the loop on and keeps it at least a step long', () => {
    expect(apply(withClips(), { type: 'setLoopRange', start: 32, end: 16 }).loop).toEqual({ enabled: true, start: 16, end: 32 });
    expect(apply(withClips(), { type: 'setLoopRange', start: 8, end: 8 }).loop).toMatchObject({ start: 8, end: 9 });
    expect(apply(withClips(), { type: 'setLoopEnabled', enabled: true }).loop).toEqual({ enabled: true, start: 0, end: 64 });
  });

  describe('several melody tracks', () => {
    const melody = (id: string, start: number, trackId = 'melody') => clip(id, start, 32, trackId);
    const tracksOf = (state: ArrangementState) => Object.fromEntries(state.clips.map((c) => [c.id, c.trackId]));
    const add: ArrangementAction = { type: 'addTrack', id: 't3' };

    it('moves a clip under another so both start together', () => {
      const state = withClips(melody('a', 0), melody('b', 32));
      const move = { type: 'moveClips', origins: [state.clips[1]!], delta: -32 } as const;
      expect(apply(state, move)).toBe(state); // no room on the same track
      const moved = apply(state, add, { ...move, rows: 1 });
      expect(moved.tracks.map((t) => t.name)).toEqual(['Drums', 'Melody', 'Track 3']);
      expect(starts(moved)).toEqual({ a: 0, b: 0 });
      expect(tracksOf(moved)).toEqual({ a: 'melody', b: 't3' });
    });

    it('keeps clips on tracks of their kind, and a group in shape at the edges', () => {
      const clips = [clip('d', 0), melody('a', 0), melody('b', 0, 't3')];
      const state = { ...apply(withClips(), add), clips };
      expect(apply(state, { type: 'moveClips', origins: clips, delta: 0, rows: 5 })).toBe(state);
      const up = apply(state, { type: 'moveClips', origins: [clips[2]!], delta: 32, rows: -9 });
      expect(tracksOf(up)).toEqual({ d: 'drums', a: 'melody', b: 'melody' });
    });

    it('finds a free track, and removes only an empty extra one', () => {
      const state = { ...apply(withClips(), add), clips: [melody('a', 0)] };
      expect(freeTrackAt(state, 'melody', 16, 32)!.id).toBe('t3');
      expect(freeTrackAt(state, 'melody', 32, 32)!.id).toBe('melody');
      expect(apply(state, { type: 'removeTrack', id: 'melody' })).toBe(state);
      expect(apply(state, { type: 'removeTrack', id: 'drums' })).toBe(state);
      const removed = apply(state, { type: 'removeTrack', id: 't3' });
      expect(removed.tracks).toHaveLength(2);
      expect(apply(withClips(), { type: 'removeTrack', id: 'melody' }).tracks).toHaveLength(2); // the last one stays
    });
  });
});
