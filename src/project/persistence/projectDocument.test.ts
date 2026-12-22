import { NOTE_SNAP_OPTIONS } from '../../pianoRoll/pianoRollState';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PRESET, EFFECT_TYPES, SYNTH_PRESETS } from '../../engine';
import { effectsOf } from '../../mixer/mixerState';
import { createInstrument, withSound } from '../../sounds/sound';
import { createInitialProject, projectReducer, type ProjectAction, type ProjectState } from '../projectState';
import { PROJECT_VERSION, contentOf, deserializeProject, serializeProject } from './projectDocument';

const run = (actions: ProjectAction[], from = createInitialProject()) => actions.reduce(projectReducer, from);
const sequencer = (action: Extract<ProjectAction, { type: 'sequencer' }>['action']): ProjectAction => ({ type: 'sequencer', action });
const pianoRoll = (action: Extract<ProjectAction, { type: 'pianoRoll' }>['action']): ProjectAction => ({ type: 'pianoRoll', action });
const arrangement = (action: Extract<ProjectAction, { type: 'arrangement' }>['action']): ProjectAction => ({ type: 'arrangement', action });
const mixer = (action: Extract<ProjectAction, { type: 'mixer' }>['action']): ProjectAction => ({ type: 'mixer', action });

/** Something changed from its default in every part of the project. */
const song = run([
  sequencer({ type: 'setBpm', bpm: 93 }),
  sequencer({ type: 'toggleStep', instrument: 'kick', step: 0 }),
  sequencer({ type: 'setVolume', instrument: 'snare', volume: 0.35 }),
  { type: 'addPattern', id: 'b2', source: 'drums', copy: true },
  sequencer({ type: 'toggleStep', instrument: 'hat', step: 7 }),
  pianoRoll({ type: 'setBars', bars: 4 }),
  pianoRoll({ type: 'addNote', note: { id: 'n1', pitch: 64, start: 3, duration: 5, velocity: 80 } }),
  pianoRoll({ type: 'setInstrument', instrument: { ...withSound(createInstrument('x'), { kind: 'sample', url: 'asset:abc', name: 'Vox' }), volume: 0.45 } }),
  { type: 'addPattern', id: 'm2', source: 'melody', copy: false },
  { type: 'openPattern', id: 'beat-1' },
  arrangement({ type: 'addClip', clip: { id: 'c1', trackId: 'drums', patternId: 'b2', start: 16, length: 40 } }),
  arrangement({ type: 'addClip', clip: { id: 'c2', trackId: 'melody', patternId: 'melody-1', start: 0, length: 64 } }),
  arrangement({ type: 'setTrackMuted', trackId: 'drums', muted: true }),
  mixer({ type: 'setChannel', id: 'channel-drums', change: { volume: 1.6, pan: -0.25, name: 'Kit', color: 'red' } }),
  mixer({ type: 'setChannel', id: 'channel-melody', change: { soloed: true, muted: true } }),
  mixer({ type: 'setMasterVolume', volume: 0.9 }),
  mixer({ type: 'addChannel', id: 'extra' }),
  mixer({ type: 'addEffect', channelId: 'channel-drums', id: 'fx1', effect: 'eq' }),
  mixer({ type: 'setEffect', channelId: 'channel-drums', id: 'fx1', settings: { lowGain: 4.5, highCut: 9000 } }),
  mixer({ type: 'addEffect', channelId: 'channel-drums', id: 'fx2', effect: 'distortion' }),
  mixer({ type: 'setEffect', channelId: 'channel-drums', id: 'fx2', settings: { shape: 'tape' } }),
  mixer({ type: 'moveEffect', channelId: 'channel-drums', id: 'fx2', to: 0 }),
  mixer({ type: 'addEffect', channelId: 'master', id: 'fx3', effect: 'eq' }),
  mixer({ type: 'setEffectEnabled', channelId: 'master', id: 'fx3', enabled: false }),
  mixer({ type: 'addSend', id: 's1', name: 'Reverb', effect: { id: 'fx4', type: 'reverb' } }),
  mixer({ type: 'addSend', id: 's2', name: 'Delay', effect: { id: 'fx5', type: 'delay' } }),
  mixer({ type: 'setChannel', id: 's2', change: { volume: 0.7, pan: 0.5, soloed: true } }),
  mixer({ type: 'setSendAmount', channelId: 'channel-drums', sendId: 's1', amount: 0.35 }),
  { type: 'route', source: { kind: 'drum', id: 'kick' }, channelId: 'extra' },
  { type: 'route', source: { kind: 'melody', id: 'melody-1' }, channelId: 'extra' },
  arrangement({ type: 'addTrack', id: 't3' }),
  arrangement({ type: 'addClip', clip: { id: 'c3', trackId: 't3', patternId: 'm2', start: 0, length: 64 } }),
  { type: 'addRecording', id: 'r1', name: 'Loop', content: { sample: 'asset:loop', seconds: 61.5 } },
  arrangement({ type: 'addClip', clip: { id: 'c4', trackId: 't3', patternId: 'r1', start: 64, length: 500 } }),
  arrangement({ type: 'setLoopRange', start: 8, end: 48 }),
  arrangement({ type: 'setCursor', step: 12 }),
  arrangement({ type: 'setSnap', snap: 4 }),
  arrangement({ type: 'setBarWidth', barWidth: 192 }),
]);

function load(text: string): ProjectState {
  const result = deserializeProject(text);
  if (!result.ok) throw new Error(result.reason);
  return result.project;
}

/** What a reload doesn't bring back: selections and the length of the next drawn note. */
const withoutTransient = (p: ProjectState): ProjectState => ({
  ...p,
  pianoRoll: { ...p.pianoRoll, selectedIds: [], defaultDuration: 2, cursor: 0, snap: 1 },
  arrangement: { ...p.arrangement, selectedIds: [] },
});

/** The saved song as loose JSON with one thing changed. */
function edited(change: (doc: any) => void): string {
  const doc = JSON.parse(serializeProject(song));
  change(doc);
  return JSON.stringify(doc);
}

describe('round trip', () => {
  it('keeps a new project', () => {
    expect(load(serializeProject(createInitialProject()))).toEqual(createInitialProject());
  });

  it('keeps every part of a song', () => {
    expect(load(serializeProject(song))).toEqual(withoutTransient(song));
  });

  it('shares each open pattern between the library and its editor, so edits still reach clips', () => {
    const loaded = load(serializeProject(song));
    expect(loaded.sequencer.pattern).toBe(loaded.patterns.find((p) => p.id === 'beat-1')!.content);
    expect(loaded.pianoRoll.clip).toBe(loaded.patterns.find((p) => p.id === 'm2')!.content);
  });

  it('accepts whatever the editors can produce', () => {
    // Validation stricter than the reducers would lose real songs. Seeded, so a failure repeats.
    let seed = 3;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const between = (min: number, max: number) => min + random() * (max - min);
    const pick = <T,>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
    let state = createInitialProject();
    let mostClips = 0;
    let onExtraTracks = 0;
    let mostSent = 0;
    for (let i = 0; i < 3000; i++) {
      const { clip } = state.pianoRoll;
      const { clips } = state.arrangement;
      const someNotes = clip.notes.filter(() => random() < 0.3);
      const someClips = clips.filter(() => random() < 0.3);
      const track = pick(['drums', 'melody'] as const);
      const action = pick<() => ProjectAction>([
        () => sequencer({ type: 'toggleStep', instrument: pick(['kick', 'snare', 'hat', 'bass']), step: Math.floor(between(0, 16)) }),
        () => sequencer({ type: 'setBpm', bpm: between(-50, 1500) }),
        () => sequencer({ type: 'setVolume', instrument: 'hat', volume: between(-1, 2) }),
        () => pianoRoll({ type: 'addNote', note: { id: `n${i}`, pitch: between(0, 127), start: between(-5, 80), duration: between(-1, 90), velocity: between(-9, 200) } }),
        () => pianoRoll({ type: 'moveNotes', origins: someNotes, deltaStep: between(-30, 30), deltaPitch: between(-30, 30) }),
        () => pianoRoll({ type: 'resizeNotes', origins: someNotes, delta: between(-30, 30) }),
        () => pianoRoll({ type: 'deleteNotes', ids: someNotes.map((n) => n.id) }),
        () => pianoRoll({ type: 'setBars', bars: pick([1, 2, 4]) }),
        () => pianoRoll({ type: 'setInstrument', instrument: { ...state.pianoRoll.instrument, volume: between(-1, 2) } }),
        () => pianoRoll({ type: 'setInstrument', instrument: withSound(state.pianoRoll.instrument, { kind: 'preset', id: pick(SYNTH_PRESETS).id }) }),
        () => {
          const sampler = withSound(state.pianoRoll.instrument, { kind: 'sample', url: `asset:${i}`, name: 'Vox' });
          if (sampler.type !== 'sampler') throw new Error();
          const settings = { ...sampler.settings, attack: between(-1, 9), release: between(-1, 9), oneShot: random() < 0.5 };
          return pianoRoll({ type: 'setInstrument', instrument: { ...sampler, settings } });
        },
        () => ({ type: 'addPattern', id: `p${i}`, source: track, copy: random() < 0.5 }),
        () => ({ type: 'openPattern', id: pick(state.patterns).id }),
        () => arrangement({ type: 'addClip', clip: { id: `c${i}`, trackId: pick(state.arrangement.tracks.filter((t) => t.source === track)).id, patternId: state.openPatternIds[track], start: between(-9, 8100), length: between(-9, 200) } }),
        () => arrangement({ type: 'moveClips', origins: someClips, delta: between(-200, 200), rows: Math.floor(between(-3, 4)) }),
        () => arrangement({ type: 'addTrack', id: `t${i}` }),
        () => arrangement({ type: 'removeTrack', id: pick(state.arrangement.tracks).id }),
        () => arrangement({ type: 'resizeClips', origins: someClips, edge: pick(['start', 'end'] as const), delta: between(-300, 300) }),
        () => arrangement({ type: 'slipClips', origins: clips.filter((c) => state.patterns.some((p) => p.id === c.patternId && p.source === 'audio')), delta: between(-90, 90) }),
        () => arrangement({ type: 'slipClips', origins: someClips, delta: Math.round(between(-90, 90)) }),
        () => arrangement({ type: 'sliceClips', cuts: clips.map((c) => ({ id: c.id, newId: `${c.id}s${i}` })), at: between(0, 300) }),
        () => arrangement({ type: 'setClipsMuted', ids: someClips.map((c) => c.id), muted: random() < 0.6 }),
        () => arrangement({ type: 'drawClip', clip: { id: `d${i}`, trackId: track, patternId: state.openPatternIds[track], start: between(-9, 900), length: between(-9, 200) } }),
        () => arrangement({ type: 'paintClips', clips: [0, 16, 32].map((start) => ({ id: `b${i}-${start}`, trackId: track, patternId: state.openPatternIds[track], start, length: 16 })) }),
        () => pianoRoll({ type: 'setSnap', snap: pick(NOTE_SNAP_OPTIONS).steps }),
        () => pianoRoll({ type: 'legato', ids: someNotes.map((n) => n.id) }),
        () => pianoRoll({ type: 'quantize', ids: someNotes.map((n) => n.id), grid: pick(NOTE_SNAP_OPTIONS).steps }),
        () => pianoRoll({ type: 'setMuted', ids: someNotes.map((n) => n.id), muted: random() < 0.6 }),
        () => pianoRoll({ type: 'sliceNotes', cuts: someNotes.map((n) => ({ id: n.id, newId: `${n.id}s${i}` })), at: between(0, clip.length) }),
        () => pianoRoll({ type: 'paintNotes', notes: [0, 1, 2].map((k) => ({ id: `q${i}-${k}`, pitch: 60, start: k * (4 / 3), duration: 4 / 3, velocity: 90 })) }),
        () => pianoRoll({ type: 'shiftVelocities', origins: someNotes, delta: between(-90, 90) }),
        () => arrangement({ type: 'duplicateClips', ids: someClips.map((c) => c.id), newIds: someClips.map((c) => `${c.id}-${i}`) }),
        () => arrangement({ type: 'deleteClips', ids: someClips.map((c) => c.id) }),
        () => arrangement({ type: 'setTrackMuted', trackId: track, muted: random() < 0.5 }),
        () => mixer({ type: 'setChannel', id: pick([...state.mixer.channels, { id: 'gone' }]).id, change: { volume: between(-1, 4), pan: between(-2, 2), name: pick(['', ' ', 'x'.repeat(90), 'Lead']), muted: random() < 0.5, soloed: random() < 0.5 } }),
        () => mixer({ type: 'setMasterVolume', volume: between(-1, 4) }),
        () => {
          const channelId = pick([...state.mixer.channels.map((c) => c.id), ...state.mixer.sends.map((s) => s.id), 'master', 'gone']);
          const { id, settings } = pick([...effectsOf(state.mixer, channelId), { id: 'gone', settings: {} }]);
          const names = Object.keys(settings);
          return mixer(pick([
            { type: 'addEffect', channelId, id: `fx${i}`, effect: pick(EFFECT_TYPES) },
            { type: 'removeEffect', channelId, id },
            { type: 'moveEffect', channelId, id, to: between(-3, 12) },
            { type: 'setEffectEnabled', channelId, id, enabled: random() < 0.5 },
            { type: 'setEffect', channelId, id, settings: names.length ? { [pick(names)]: pick([between(-50, 30000), between(-1, 2), 'hard', NaN]) } : {} },
          ] as const));
        },
        () => mixer({ type: 'addSend', id: pick([`s${i}`, 'channel-drums']), name: 'Reverb', effect: { id: `sfx${i}`, type: pick(EFFECT_TYPES) } }),
        () => mixer({ type: 'removeSend', id: pick([...state.mixer.sends, { id: 'gone' }]).id }),
        () => mixer({ type: 'setChannel', id: pick([...state.mixer.sends, { id: 'gone' }]).id, change: { volume: between(-1, 4), soloed: random() < 0.5 } }),
        ...[1, 2].map(() => () =>
          mixer({ type: 'setSendAmount', channelId: pick([...state.mixer.channels, ...state.mixer.sends]).id, sendId: pick([...state.mixer.sends, { id: 'gone' }]).id, amount: pick([between(-1, 2), 0, NaN]) }),
        ),
        () => mixer({ type: 'addChannel', id: `ch${i}` }),
        () => mixer({ type: 'removeChannel', id: pick([...state.mixer.channels, { id: 'gone' }]).id }),
        () => ({
          type: 'route',
          source: pick([
            { kind: 'track', id: pick(state.arrangement.tracks).id },
            { kind: 'melody', id: pick(state.patterns).id },
            { kind: 'drum', id: pick(['kick', 'snare', 'hat', 'bass', 'gone']) },
          ] as const),
          channelId: pick([...state.mixer.channels.map((c) => c.id), 'master', 'gone', null]),
        }),
        () => arrangement({ type: 'setLoopRange', start: between(-50, 9000), end: between(-50, 9000) }),
        () => arrangement({ type: 'setCursor', step: between(-50, 9000) }),
      ])();
      state = projectReducer(state, action);
      mostClips = Math.max(mostClips, state.arrangement.clips.length);
      onExtraTracks += state.arrangement.clips.filter((c) => c.trackId.startsWith('t')).length;
      mostSent = Math.max(mostSent, state.mixer.channels.filter((c) => c.sends.length > 0).length);
      if (i % 20 === 0) {
        const loaded = load(serializeProject(state));
        expect(loaded).toEqual(withoutTransient(state));
        expect(contentOf(loaded)).toBe(contentOf(state));
      }
    }
    // The run did cover songs with clips, on added tracks too.
    expect(mostClips).toBeGreaterThan(3);
    expect(onExtraTracks).toBeGreaterThan(0);
    expect(mostSent).toBeGreaterThan(1);
  });
});

describe('instruments', () => {
  it('refers to imported sounds by address and stores no audio', () => {
    const saved = JSON.parse(serializeProject(song)).patterns.find((p: { id: string }) => p.id === 'melody-1');
    expect(saved.instrument).toMatchObject({ type: 'sampler', name: 'Vox', volume: 0.45, settings: { zones: [{ sample: 'asset:abc', rootPitch: 60 }] } });
  });

  it('opens a version 1 project with the sound and volume it had', () => {
    const loaded = load(edited((d) => {
      toVersion3(d);
      d.version = 1;
      d.melodyVolume = 0.45;
      for (const p of d.patterns) delete p.instrument;
    }));
    const instruments = loaded.patterns.flatMap((p) => (p.source === 'melody' ? [p.instrument] : []));
    expect(instruments).toMatchObject([
      { id: 'instrument-melody-1', type: 'synth', presetId: 'basic', volume: 0.45 },
      { id: 'instrument-m2', type: 'synth', presetId: 'basic', volume: 0.45 },
    ]);
    expect(loaded.pianoRoll.instrument).toBe(instruments[1]);
  });
});

/** Turn a saved document into what version 3 of the format would have held. */
function toVersion3(doc: any) {
  doc.version = 3;
  for (const track of doc.arrangement.tracks) {
    const channel = doc.mixer.channels.find((c: { id: string }) => c.id === track.channelId);
    Object.assign(track, { volume: Math.min(1, channel.volume), soloed: channel.soloed });
    delete track.channelId;
  }
  for (const p of doc.patterns) delete p.channelId;
  delete doc.mixer;
}

describe('version 4', () => {
  it('opens as it was, since version 5 only adds settings', () => {
    expect(load(edited((d) => (d.version = 4)))).toEqual(load(serializeProject(song)));
  });
});

it('keeps every built-in instrument exactly', () => {
  for (const { id } of SYNTH_PRESETS) {
    const project = run([pianoRoll({ type: 'setInstrument', instrument: withSound(createInstrument('x'), { kind: 'preset', id }) })]);
    // The limits didn't have to correct anything in it either.
    expect(project.pianoRoll.instrument).toMatchObject({ settings: SYNTH_PRESETS.find((p) => p.id === id)!.settings });
    expect(load(serializeProject(project)).pianoRoll.instrument).toEqual(project.pianoRoll.instrument);
  }
});

describe('version 3', () => {
  it('gives each track a channel with its volume and solo, and keeps its mute', () => {
    const { mixer: loaded, arrangement: a, patterns } = load(edited((d) => {
      toVersion3(d);
      d.arrangement.tracks[1].volume = 0.4;
    }));
    expect(a.tracks.map((t) => [t.muted, t.channelId])).toEqual([[true, 'channel-drums'], [false, 'channel-melody'], [false, 'channel-t3']]);
    expect(loaded.channels).toMatchObject([
      { id: 'channel-drums', name: 'Drums', color: 'orange', volume: 1, soloed: false, muted: false, pan: 0 },
      { id: 'channel-melody', name: 'Melody', color: 'green', volume: 0.4, soloed: true, muted: false },
      { id: 'channel-t3', volume: 1 },
    ]);
    expect(loaded).toMatchObject({ master: { volume: 1 }, drumRoutes: {} });
    expect(patterns).toHaveLength(song.patterns.length);
  });

  it('refuses a track volume it could not have had', () => {
    expect(deserializeProject(edited((d) => {
      toVersion3(d);
      d.arrangement.tracks[0].volume = 'loud';
    })).ok).toBe(false);
  });
});

it('opens a version 2 project, and leaves out offsets and mutes that are not used', () => {
  const v2 = edited((d) => {
    toVersion3(d);
    d.version = 2;
  });
  expect(load(v2).arrangement.clips).toEqual(song.arrangement.clips);
  expect(serializeProject(song)).not.toMatch(/offset|"muted":(true|false),?"?patternId/);
  const loose = edited((d) => Object.assign(d.arrangement.clips[0], { offset: 0, muted: false }));
  expect(load(loose)).toEqual(withoutTransient(song));
  expect(deserializeProject(edited((d) => (d.arrangement.clips[0].offset = 0.5))).ok).toBe(false); // only recordings
});

describe('contentOf', () => {
  it('ignores view settings but not music', () => {
    expect(contentOf(run([arrangement({ type: 'setBarWidth', barWidth: 24 })], song))).toBe(contentOf(song));
    expect(contentOf(run([sequencer({ type: 'setBpm', bpm: 94 })], song))).not.toBe(contentOf(song));
  });
});

describe('invalid data', () => {
  it.each(['', '{', 'null', '[]', '42', '"song"', '{}'])('rejects %j without throwing', (text) => {
    expect(deserializeProject(text).ok).toBe(false);
  });

  it('rejects a project from a newer version', () => {
    const result = deserializeProject(edited((d) => (d.version = PROJECT_VERSION + 1)));
    expect(result).toEqual({ ok: false, reason: `unsupported version ${PROJECT_VERSION + 1}` });
  });

  it.each<[string, (doc: any) => void]>([
    ['a missing tempo', (d) => delete d.bpm],
    ['a tempo out of range', (d) => (d.bpm = 5000)],
    ['a volume that is text', (d) => (d.instrumentVolumes.kick = '1')],
    ['no patterns', (d) => (d.patterns = [])],
    ['two patterns with one id', (d) => (d.patterns[1].id = d.patterns[0].id)],
    ['a row of the wrong length', (d) => d.patterns[0].content.tracks.kick.pop()],
    ['an endless pattern', (d) => (d.patterns[0].content.length = 1e12)],
    ['a note past the end of its melody', (d) => (d.patterns[1].content.notes[0].duration = 999)],
    ['a note off the keyboard', (d) => (d.patterns[1].content.notes[0].pitch = 127)],
    ['a melody without an instrument', (d) => delete d.patterns[1].instrument],
    ['an instrument with a tone this version does not know', (d) => (d.patterns[1].instrument = { ...withSound(createInstrument('x'), { kind: 'preset', id: 'grand-piano' }), settings: { ...DEFAULT_PRESET.settings, tones: [{ id: 'theremin', transpose: 0, level: 1 }] } })],
    ['an unknown kind of instrument', (d) => (d.patterns[1].instrument.type = 'soundfont')],
    ['a root note off the MIDI range', (d) => (d.patterns[1].instrument.settings.zones[0].rootPitch = 128)],
    ['an attack of zero', (d) => (d.patterns[1].instrument.settings.attack = 0)],
    ['two melodies sharing one instrument id', (d) => (d.patterns[3].instrument.id = d.patterns[1].instrument.id)],
    ['no mixer', (d) => delete d.mixer],
    ['a pan too far left', (d) => (d.mixer.channels[0].pan = -1.1)],
    ['an unknown channel colour', (d) => (d.mixer.channels[0].color = '#fff')],
    ['a channel that calls itself the Master', (d) => (d.mixer.channels[3].id = 'master')],
    ['a track on a missing channel', (d) => (d.arrangement.tracks[0].channelId = 'gone')],
    ['a melody on a missing channel', (d) => (d.patterns[1].channelId = 'gone')],
    ['a drum on a missing channel', (d) => (d.mixer.drumRoutes.snare = 'gone')],
    ['an effect from a later version, which would be lost', (d) => (d.mixer.channels[0].effects[0].type = 'vocoder')],
    ['an incomplete send', (d) => d.mixer.sends.push({ id: 's' })],
    ['an amount for a missing send', (d) => (d.mixer.channels[0].sends[0].id = 'gone')],
    ['an amount over all of it', (d) => (d.mixer.channels[0].sends[0].amount = 1.2)],
    ['two amounts for one send', (d) => d.mixer.channels[0].sends.push(d.mixer.channels[0].sends[0])],
    ['a send with the id of a channel', (d) => (d.mixer.sends[1].id = 'channel-drums')],
    ['a track that plays through a send', (d) => (d.arrangement.tracks[0].channelId = 's1')],
    ['no list of sends', (d) => delete d.mixer.sends],
    ['an effect setting out of range', (d) => (d.mixer.channels[0].effects[1].settings.lowGain = 40)],
    ['a missing effect setting', (d) => delete d.mixer.master.effects[0].settings.lowCut],
    ['an unknown distortion shape', (d) => (d.mixer.channels[0].effects[0].settings.shape = 'square')],
    ['two effects with one id', (d) => (d.mixer.channels[0].effects[0].id = 'fx1')],
    ['a missing track', (d) => (d.arrangement.tracks.length = 1)],
    ['two drum tracks', (d) => (d.arrangement.tracks[1].source = 'drums')],
    ['a clip of a missing pattern', (d) => (d.arrangement.clips[0].patternId = 'gone')],
    ['a drum pattern on the melody track', (d) => (d.arrangement.clips[1].patternId = 'b2')],
    ['a recording on the drum track', (d) => (d.arrangement.clips[0].patternId = 'r1')],
    ['a recording without a sample', (d) => delete d.patterns.at(-1).content.sample],
    ['a clip before the start', (d) => (d.arrangement.clips[0].start = -1)],
    ['overlapping clips', (d) => d.arrangement.clips.push({ ...d.arrangement.clips[0], id: 'c3', start: 20 })],
    ['a loop that ends before it starts', (d) => (d.arrangement.loop.end = 2)],
  ])('rejects %s', (_, change) => {
    expect(deserializeProject(edited(change)).ok).toBe(false);
  });

  it('falls back to defaults for bad view settings', () => {
    const { arrangement: a, openPatternIds } = load(edited((d) => (d.view = { openPatternIds: { drums: 'gone' }, snap: 3, cursor: -1, barWidth: 'wide' })));
    expect(a).toMatchObject({ snap: 16, cursor: 0, barWidth: 96 });
    expect(openPatternIds).toEqual({ drums: 'beat-1', melody: 'melody-1' });
    expect(load(edited((d) => delete d.view)).sequencer.bpm).toBe(93);
  });

  it('gives an instrument the project does not know yet an empty row', () => {
    const loaded = load(edited((d) => {
      delete d.instrumentVolumes.bass;
      for (const p of d.patterns) if (p.source === 'drums') delete p.content.tracks.bass;
    }));
    expect(loaded.sequencer.pattern.tracks.bass).toEqual(Array(16).fill(false));
    expect(loaded.sequencer.volumes.bass).toBe(0.8);
  });
});
