import { describe, expect, it } from 'vitest';
import { copyClips, pasteClipsActions } from '../clipboard/clipboard';
import { createHistory, historyReducer } from '../history/history';
import { createInitialProject, projectReducer, type ProjectAction, type ProjectState } from '../project/projectState';
import { UNITY_POSITION, formatDecibels, formatPan, meterFill, positionToVolume, volumeToPosition } from './decibels';
import { EFFECT_TYPES, paramsOf } from '../engine';
import { fromPosition, toPosition } from './effectControls';
import { MAX_CHANNELS, MAX_EFFECTS, MAX_SENDS, effectsOf, type MixerAction } from './mixerState';
import { openMelodyChannel, routedSources } from './routing';

const mixer = (action: MixerAction): ProjectAction => ({ type: 'mixer', action });
const addTrack = (id: string): ProjectAction => ({ type: 'arrangement', action: { type: 'addTrack', id } });
const removeTrack = (id: string): ProjectAction => ({ type: 'arrangement', action: { type: 'removeTrack', id } });
const route = (kind: 'track' | 'melody' | 'drum', id: string, channelId: string | null): ProjectAction => ({ type: 'route', source: { kind, id }, channelId });
const place = (trackId: string, patternId: string): ProjectAction => ({
  type: 'arrangement',
  action: { type: 'addClip', clip: { id: `${trackId}-${patternId}`, trackId, patternId, start: 0, length: 16 } },
});
const run = (actions: ProjectAction[], from = createInitialProject()): ProjectState => actions.reduce(projectReducer, from);
const channelIds = (p: ProjectState) => p.mixer.channels.map((c) => c.id);
const trackChannel = (p: ProjectState, id: string) => p.arrangement.tracks.find((t) => t.id === id)!.channelId;

describe('channels of tracks', () => {
  it('come and go with their track', () => {
    const added = run([addTrack('t')]);
    expect(added.mixer.channels.at(-1)).toMatchObject({ id: 'channel-t', name: 'Track 3', color: 'green', volume: 1 });
    expect(trackChannel(added, 't')).toBe('channel-t');
    expect(channelIds(run([removeTrack('t')], added))).toEqual(['channel-drums', 'channel-melody']);
  });

  it('stay when something else plays through them', () => {
    for (const other of [route('melody', 'melody-1', 'channel-t'), route('drum', 'kick', 'channel-t'), route('track', 'melody', 'channel-t')]) {
      expect(channelIds(run([addTrack('t'), other, removeTrack('t')]))).toContain('channel-t');
    }
  });

  it('are left out when the mixer is full, and the track goes to the Master', () => {
    const full = run(Array.from({ length: MAX_CHANNELS }, (_, i) => mixer({ type: 'addChannel', id: `c${i}` })));
    expect(channelIds(full)).toHaveLength(MAX_CHANNELS);
    expect(trackChannel(run([addTrack('t')], full), 't')).toBe('master');
  });
});

describe('routing', () => {
  it('sends tracks, melodies and drum sounds to a channel, and back', () => {
    const own = run([mixer({ type: 'addChannel', id: 'x' }), route('track', 'melody', 'x'), route('melody', 'melody-1', 'x'), route('drum', 'kick', 'x')]);
    expect(routedSources(own).filter((s) => s.channelId === 'x').map((s) => s.name)).toEqual(['Melody', 'Kick', 'Melody 1']);
    const back = run([route('track', 'melody', null), route('melody', 'melody-1', null), route('drum', 'kick', null)], own);
    expect(routedSources(back).filter((s) => s.channelId !== null).map((s) => s.channelId)).toEqual(['channel-drums', 'master']);
    expect(back.patterns[1]).not.toHaveProperty('channelId');
  });

  it('ignores channels and sounds that do not exist', () => {
    const project = createInitialProject();
    expect(run([route('track', 'melody', 'gone'), route('drum', 'cowbell', 'master')], project)).toBe(project);
  });

  it('leaves nothing pointing at a deleted channel', () => {
    const state = run([
      mixer({ type: 'addChannel', id: 'x' }),
      route('track', 'melody', 'x'),
      route('melody', 'melody-1', 'x'),
      route('drum', 'kick', 'x'),
      mixer({ type: 'removeChannel', id: 'x' }),
    ]);
    expect(trackChannel(state, 'melody')).toBe('master');
    expect(state.mixer.drumRoutes).toEqual({});
    expect(JSON.stringify(state)).not.toContain('"x"');
  });

  it('finds a channel for the open melody', () => {
    const state = run([addTrack('t')]);
    expect(openMelodyChannel(state)).toBe('channel-melody');
    const placed = run([place('t', 'melody-1')], state);
    expect(openMelodyChannel(placed)).toBe('channel-t');
    expect(openMelodyChannel(run([route('melody', 'melody-1', 'channel-drums')], placed))).toBe('channel-drums');
  });

  it('copies the channel of a duplicated melody, but not into another project', () => {
    const state = run([route('melody', 'melody-1', 'channel-drums'), place('melody', 'melody-1')]);
    const copy = run([{ type: 'addPattern', id: 'm2', source: 'melody', copy: true }], state);
    expect(copy.patterns.at(-1)).toMatchObject({ id: 'm2', channelId: 'channel-drums' });
    const drawn = run(
      [
        { type: 'pianoRoll', action: { type: 'addNote', note: { id: 'n', pitch: 60, start: 0, duration: 1, velocity: 90 } } },
        { type: 'arrangement', action: { type: 'select', id: 'melody-melody-1' } },
      ],
      state,
    );
    const pasted = run(pasteClipsActions(copyClips(drawn, 'here')!, createInitialProject(), 'elsewhere', 0)!);
    expect(pasted.patterns).toHaveLength(3);
    expect(pasted.patterns.at(-1)).not.toHaveProperty('channelId');
  });
});

describe('settings', () => {
  it('are kept in range, and a blank name is ignored', () => {
    const change = (change: object) => run([mixer({ type: 'setChannel', id: 'channel-drums', change })]).mixer.channels[0]!;
    expect(change({ volume: 9, pan: -4, name: `  ${'x'.repeat(99)}` })).toMatchObject({ volume: 2, pan: -1, name: 'x'.repeat(40) });
    expect(change({ volume: NaN, pan: NaN, name: '  ' })).toMatchObject({ volume: 1, pan: 0, name: 'Drums' });
  });

  it('can be undone, one step per drag, along with deleted channels', () => {
    let state = createHistory(createInitialProject());
    const edit = (...actions: ProjectAction[]) => (state = historyReducer(state, { type: 'edit', actions, at: 0 }));
    state = historyReducer(state, { type: 'beginGesture' });
    for (const volume of [0.9, 0.7, 0.5]) edit(mixer({ type: 'setChannel', id: 'channel-drums', change: { volume } }));
    state = historyReducer(state, { type: 'endGesture' });
    edit(mixer({ type: 'removeChannel', id: 'channel-drums' }));
    expect(state.past.map((s) => s.label)).toEqual(['channel volume', 'delete channel']);
    state = historyReducer(state, { type: 'undo' });
    expect(state.project.mixer.channels[0]).toMatchObject({ id: 'channel-drums', volume: 0.5 });
    expect(trackChannel(state.project, 'drums')).toBe('channel-drums');
    state = historyReducer(state, { type: 'undo' });
    expect(state.project).toEqual(createInitialProject());
  });
});

describe('effects', () => {
  const on = (channelId: string) => ({ channelId });
  const add = (id: string, channelId = 'channel-drums'): ProjectAction => mixer({ type: 'addEffect', ...on(channelId), id, effect: 'eq' });
  const ids = (p: ProjectState, channelId = 'channel-drums') => effectsOf(p.mixer, channelId).map((e) => e.id);

  it('are added at the end, moved, turned off and removed, on channels and the Master', () => {
    for (const channelId of ['channel-drums', 'master']) {
      const state = run([add('a', channelId), add('b', channelId), add('c', channelId)]);
      expect(ids(state, channelId)).toEqual(['a', 'b', 'c']);
      expect(ids(run([mixer({ type: 'moveEffect', channelId, id: 'a', to: 1 })], state), channelId)).toEqual(['b', 'a', 'c']);
      expect(ids(run([mixer({ type: 'moveEffect', channelId, id: 'c', to: -5 })], state), channelId)).toEqual(['c', 'a', 'b']);
      expect(ids(run([mixer({ type: 'removeEffect', channelId, id: 'b' })], state), channelId)).toEqual(['a', 'c']);
      const off = run([mixer({ type: 'setEffectEnabled', channelId, id: 'a', enabled: false })], state);
      expect(effectsOf(off.mixer, channelId).map((e) => e.enabled)).toEqual([false, true, true]);
    }
  });

  it('are limited, and nothing happens for one that is not there', () => {
    const full = run(Array.from({ length: MAX_EFFECTS + 2 }, (_, i) => add(`e${i}`)));
    expect(ids(full)).toHaveLength(MAX_EFFECTS);
    const nothing = [add('x', 'gone'), mixer({ type: 'moveEffect', ...on('channel-drums'), id: 'gone', to: 0 }), mixer({ type: 'removeEffect', ...on('master'), id: 'gone' })];
    expect(run(nothing, full)).toBe(full);
  });

  it('leave the other channels as they were, so the engine skips them', () => {
    const before = run([add('a')]);
    const after = run([mixer({ type: 'setEffect', ...on('channel-drums'), id: 'a', settings: { lowGain: 3 } })], before);
    expect(after.mixer.channels[1]).toBe(before.mixer.channels[1]);
    expect(after.mixer.master).toBe(before.mixer.master);
    expect(effectsOf(after.mixer, 'channel-drums')[0]).toMatchObject({ settings: { lowGain: 3, highGain: 0 } });
  });

  it('put every setting on a knob and back', () => {
    for (const type of EFFECT_TYPES) {
      for (const param of Object.values(paramsOf(type))) {
        if ('options' in param) continue;
        for (const value of [param.min, param.initial, param.max]) expect(fromPosition(param, toPosition(param, value))).toBeCloseTo(value, 6);
      }
    }
  });
});

describe('sends', () => {
  const addSend = (id: string, type: 'reverb' | 'delay' = 'reverb'): ProjectAction =>
    mixer({ type: 'addSend', id, name: 'Reverb', effect: { id: `${id}-fx`, type } });
  const amount = (sendId: string, value: number, channelId = 'channel-drums'): ProjectAction =>
    mixer({ type: 'setSendAmount', channelId, sendId, amount: value });

  it('start with only the effect in them, and get a name of their own', () => {
    const { sends } = run([addSend('a'), addSend('b', 'delay')]).mixer;
    expect(sends.map((s) => [s.name, s.effects[0]!.type])).toEqual([['Reverb', 'reverb'], ['Reverb 2', 'delay']]);
    expect(sends.map((s) => s.effects[0]!.settings)).toEqual([expect.objectContaining({ mix: 1 }), expect.objectContaining({ mix: 1 })]);
    const more = run([addSend('a'), mixer({ type: 'addEffect', channelId: 'a', id: 'x', effect: 'delay' }), mixer({ type: 'addEffect', channelId: 'channel-drums', id: 'y', effect: 'delay' })]);
    expect(effectsOf(more.mixer, 'a')[1]!.settings).toMatchObject({ mix: 1 });
    expect(effectsOf(more.mixer, 'channel-drums')[0]!.settings).toMatchObject({ mix: 0.25 });
  });

  it('take an amount from each channel, which is gone at zero', () => {
    const sent = run([addSend('a'), amount('a', 0.4), amount('a', 7, 'channel-melody')]);
    expect(sent.mixer.channels.map((c) => c.sends)).toEqual([[{ id: 'a', amount: 0.4 }], [{ id: 'a', amount: 1 }]]);
    expect(run([amount('a', 0)], sent).mixer.channels[0]!.sends).toEqual([]);
    expect(run([amount('gone', 0.5), amount('a', NaN)], sent)).toBe(sent);
  });

  it('cannot be fed by the playlist or by each other, so there are no loops', () => {
    const state = run([addSend('a'), addSend('b')]);
    const tried = run([route('track', 'drums', 'a'), route('drum', 'kick', 'a'), amount('a', 0.5, 'b'), amount('a', 0.5, 'master')], state);
    expect(tried.arrangement).toEqual(state.arrangement);
    expect(tried.mixer).toEqual(state.mixer);
  });

  it('leave nothing behind when deleted, and can be undone', () => {
    let state = createHistory(run([addSend('a'), amount('a', 0.4)]));
    const before = state.project;
    state = historyReducer(state, { type: 'edit', actions: [mixer({ type: 'removeSend', id: 'a' })], at: 0 });
    expect(JSON.stringify(state.project.mixer)).not.toContain('"a"');
    state = historyReducer(state, { type: 'undo' });
    expect(state.project).toEqual(before);
  });

  it('are limited', () => {
    const full = run(Array.from({ length: MAX_SENDS + 2 }, (_, i) => addSend(`s${i}`)));
    expect(full.mixer.sends).toHaveLength(MAX_SENDS);
  });
});

describe('decibels', () => {
  it('puts 0 dB on the fader exactly, and goes both ways', () => {
    expect(positionToVolume(UNITY_POSITION)).toBe(1);
    expect(volumeToPosition(1)).toBeCloseTo(UNITY_POSITION, 12);
    for (const volume of [0, 0.01, 0.4, 0.8, 1.5, 2]) expect(positionToVolume(volumeToPosition(volume))).toBeCloseTo(volume, 9);
  });

  it('writes levels and pan in words', () => {
    expect([0, 0.5, 1, 2].map(formatDecibels)).toEqual(['-∞ dB', '-6.0 dB', '0.0 dB', '+6.0 dB']);
    expect([-1, 0, 0.5].map(formatPan)).toEqual(['100% left', 'Centre', '50% right']);
    expect([0, 0.001, 1, 9].map(meterFill)).toEqual([0, 0, expect.closeTo(0.909, 3), 1]);
  });
});
