import { describe, expect, it } from 'vitest';
import { SYNTH_PRESETS } from '../../engine';
import { createInstrument, withSound } from '../../sounds/sound';
import { createInitialProject, projectReducer, type ProjectAction, type ProjectState } from '../projectState';
import { PROJECT_VERSION, deserializeProject, hasSameContent, serializeProject } from './projectDocument';

const run = (actions: ProjectAction[], from = createInitialProject()) => actions.reduce(projectReducer, from);
const sequencer = (action: Extract<ProjectAction, { type: 'sequencer' }>['action']): ProjectAction => ({ type: 'sequencer', action });
const pianoRoll = (action: Extract<ProjectAction, { type: 'pianoRoll' }>['action']): ProjectAction => ({ type: 'pianoRoll', action });
const arrangement = (action: Extract<ProjectAction, { type: 'arrangement' }>['action']): ProjectAction => ({ type: 'arrangement', action });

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
  arrangement({ type: 'setTrackMix', trackId: 'drums', mix: { muted: true, volume: 0.6 } }),
  arrangement({ type: 'setTrackMix', trackId: 'melody', mix: { soloed: true } }),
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
  pianoRoll: { ...p.pianoRoll, selectedIds: [], defaultDuration: 2 },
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
    let seed = 1;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const between = (min: number, max: number) => min + random() * (max - min);
    const pick = <T,>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
    let state = createInitialProject();
    let mostClips = 0;
    let onExtraTracks = 0;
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
        () => arrangement({ type: 'addClip', clip: { id: `c${i}`, trackId: track, patternId: state.openPatternIds[track], start: between(-9, 8100), length: between(-9, 200) } }),
        () => arrangement({ type: 'moveClips', origins: someClips, delta: between(-200, 200), rows: Math.floor(between(-3, 4)) }),
        () => arrangement({ type: 'addTrack', id: `t${i}` }),
        () => arrangement({ type: 'removeTrack', id: pick(state.arrangement.tracks).id }),
        () => arrangement({ type: 'resizeClip', id: pick(clips)?.id ?? '', length: between(-10, 9000) }),
        () => arrangement({ type: 'duplicateClips', ids: someClips.map((c) => c.id), newIds: someClips.map((c) => `${c.id}-${i}`) }),
        () => arrangement({ type: 'deleteClips', ids: someClips.map((c) => c.id) }),
        () => arrangement({ type: 'setTrackMix', trackId: track, mix: { muted: random() < 0.5, volume: between(-1, 2) } }),
        () => arrangement({ type: 'setLoopRange', start: between(-50, 9000), end: between(-50, 9000) }),
        () => arrangement({ type: 'setCursor', step: between(-50, 9000) }),
      ])();
      state = projectReducer(state, action);
      mostClips = Math.max(mostClips, state.arrangement.clips.length);
      onExtraTracks += state.arrangement.clips.filter((c) => c.trackId.startsWith('t')).length;
      if (i % 20 === 0) {
        const loaded = load(serializeProject(state));
        expect(loaded).toEqual(withoutTransient(state));
        expect(hasSameContent(loaded, state)).toBe(true);
      }
    }
    // The run did cover songs with clips, on added tracks too.
    expect(mostClips).toBeGreaterThan(3);
    expect(onExtraTracks).toBeGreaterThan(0);
  });
});

describe('instruments', () => {
  it('refers to imported sounds by address and stores no audio', () => {
    const saved = JSON.parse(serializeProject(song)).patterns.find((p: { id: string }) => p.id === 'melody-1');
    expect(saved.instrument).toMatchObject({ type: 'sampler', name: 'Vox', volume: 0.45, settings: { zones: [{ sample: 'asset:abc', rootPitch: 60 }] } });
  });

  it('opens a version 1 project with the sound and volume it had', () => {
    const loaded = load(edited((d) => {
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

describe('hasSameContent', () => {
  it('ignores view settings but not music', () => {
    expect(hasSameContent(song, run([arrangement({ type: 'setBarWidth', barWidth: 24 })], song))).toBe(true);
    expect(hasSameContent(song, run([sequencer({ type: 'setBpm', bpm: 94 })], song))).toBe(false);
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
    ['an unknown kind of instrument', (d) => (d.patterns[1].instrument.type = 'soundfont')],
    ['a root note off the MIDI range', (d) => (d.patterns[1].instrument.settings.zones[0].rootPitch = 128)],
    ['an attack of zero', (d) => (d.patterns[1].instrument.settings.attack = 0)],
    ['two melodies sharing one instrument id', (d) => (d.patterns[3].instrument.id = d.patterns[1].instrument.id)],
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
