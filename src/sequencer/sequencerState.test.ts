import { DEFAULT_BPM } from '../engine';
import { describe, expect, it } from 'vitest';
import { MAX_BPM, MIN_BPM } from '../engine';
import {
  DEFAULT_VOLUME,
  createInitialState,
  sequencerReducer,
  toggleStep,
  type SequencerState,
} from './sequencerState';

const initial = (): SequencerState => createInitialState(['kick', 'snare', 'hat', 'bass'], 16);
const row = (state: SequencerState, id: string) => state.pattern.tracks[id]!;

describe('createInitialState', () => {
  it('starts with an empty 16-step pattern for each instrument, 120 BPM and default volumes', () => {
    const state = initial();
    expect(state.pattern.length).toBe(16);
    expect(Object.keys(state.pattern.tracks)).toEqual(['kick', 'snare', 'hat', 'bass']);
    expect(Object.values(state.pattern.tracks).every((r) => r.length === 16 && r.every((on) => !on))).toBe(true);
    expect(state.bpm).toBe(DEFAULT_BPM);
    expect(DEFAULT_BPM).toBe(120);
    expect(state.volumes).toEqual({ kick: DEFAULT_VOLUME, snare: DEFAULT_VOLUME, hat: DEFAULT_VOLUME, bass: DEFAULT_VOLUME });
  });
});

describe('toggleStep', () => {
  it('turns a step on and back off without touching other steps or rows', () => {
    const pattern = initial().pattern;
    const on = toggleStep(pattern, 'snare', 4);
    expect(on.tracks.snare![4]).toBe(true);
    expect(on.tracks.snare!.filter(Boolean)).toHaveLength(1);
    expect(on.tracks.kick).toBe(pattern.tracks.kick); // untouched rows are shared
    const off = toggleStep(on, 'snare', 4);
    expect(off.tracks.snare![4]).toBe(false);
  });

  it('never mutates the input pattern', () => {
    const pattern = initial().pattern;
    const before = JSON.stringify(pattern);
    toggleStep(pattern, 'kick', 0);
    expect(JSON.stringify(pattern)).toBe(before);
  });

  it('ignores unknown instruments and out-of-range steps', () => {
    const pattern = initial().pattern;
    expect(toggleStep(pattern, 'cowbell', 0)).toBe(pattern);
    expect(toggleStep(pattern, 'kick', 16)).toBe(pattern);
    expect(toggleStep(pattern, 'kick', -1)).toBe(pattern);
  });
});

describe('sequencerReducer', () => {
  it('toggles steps', () => {
    const state = sequencerReducer(initial(), { type: 'toggleStep', instrument: 'kick', step: 0 });
    expect(row(state, 'kick')[0]).toBe(true);
  });

  it('clears every step but keeps tempo and volumes', () => {
    let state = sequencerReducer(initial(), { type: 'toggleStep', instrument: 'kick', step: 0 });
    state = sequencerReducer(state, { type: 'setBpm', bpm: 90 });
    state = sequencerReducer(state, { type: 'clearPattern' });
    expect(Object.values(state.pattern.tracks).flat().some(Boolean)).toBe(false);
    expect(Object.keys(state.pattern.tracks)).toEqual(['kick', 'snare', 'hat', 'bass']);
    expect(state.bpm).toBe(90);
  });

  it('sets BPM, rounding and clamping to the engine range', () => {
    expect(sequencerReducer(initial(), { type: 'setBpm', bpm: 140 }).bpm).toBe(140);
    expect(sequencerReducer(initial(), { type: 'setBpm', bpm: 97.6 }).bpm).toBe(98);
    expect(sequencerReducer(initial(), { type: 'setBpm', bpm: 0 }).bpm).toBe(MIN_BPM);
    expect(sequencerReducer(initial(), { type: 'setBpm', bpm: 10_000 }).bpm).toBe(MAX_BPM);
    const state = initial();
    expect(sequencerReducer(state, { type: 'setBpm', bpm: Number.NaN })).toBe(state);
  });

  it('sets one instrument volume, clamped to 0..1', () => {
    let state = sequencerReducer(initial(), { type: 'setVolume', instrument: 'hat', volume: 0.3 });
    expect(state.volumes.hat).toBe(0.3);
    expect(state.volumes.kick).toBe(DEFAULT_VOLUME);
    state = sequencerReducer(state, { type: 'setVolume', instrument: 'hat', volume: 2 });
    expect(state.volumes.hat).toBe(1);
    state = sequencerReducer(state, { type: 'setVolume', instrument: 'hat', volume: -1 });
    expect(state.volumes.hat).toBe(0);
  });

  it('ignores volume for unknown instruments', () => {
    const state = initial();
    expect(sequencerReducer(state, { type: 'setVolume', instrument: 'cowbell', volume: 0.5 })).toBe(state);
  });
});
