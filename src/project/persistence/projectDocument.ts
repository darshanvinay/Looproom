import {
  EFFECT_TYPES,
  INSTRUMENT_LIMITS,
  MASTER_ID,
  MAX_CHANNEL_VOLUME,
  MAX_BPM,
  MAX_VELOCITY,
  MIN_BPM,
  WAVEFORMS,
  isValidSetting,
  paramsOf,
  type EffectConfig,
  type InstrumentConfig,
  type MelodyClip,
  type Note,
  type Pattern,
  type SamplerSettings,
  type SynthSettings,
  type TrackSource,
} from '../../engine';
import {
  MAX_STEPS,
  MAX_TRACKS,
  SNAP_OPTIONS,
  ZOOM_LEVELS,
  createInitialArrangement,
  type ArrangementClip,
  type ArrangementState,
  type ArrangementTrack,
} from '../../arrangement/arrangementState';
import {
  COLOR_NAMES,
  MAX_CHANNELS,
  MAX_EFFECTS,
  MAX_NAME_LENGTH,
  channelExists,
  channelIdOf,
  colorOf,
  createChannel,
  type MixerChannel,
  type MixerState,
} from '../../mixer/mixerState';
import { HIGHEST_PITCH, LOWEST_PITCH, MIN_DURATION, createInitialPianoRoll, onGrid } from '../../pianoRoll/pianoRollState';
import { INSTRUMENTS } from '../../sequencer/instruments';
import { DEFAULT_VOLUME } from '../../sequencer/sequencerState';
import { createInstrument } from '../../sounds/sound';
import { trackSourceOf, type LibraryPattern, type ProjectState } from '../projectState';

/**
 * The saved form of a project, separate from the in-memory `ProjectState` so
 * either can change without breaking the other. Pure functions: no storage,
 * no React.
 *
 * Each pattern is stored once, in the library. What the editors show is
 * derived from it on load. Selections aren't saved.
 */
export const PROJECT_FORMAT = 'looproom-project';
export const PROJECT_VERSION = 4;

export interface ProjectDocument {
  format: typeof PROJECT_FORMAT;
  version: typeof PROJECT_VERSION;
  bpm: number;
  /** Linear volume per drum instrument, 0..1. */
  instrumentVolumes: Readonly<Record<string, number>>;
  /** Imported sounds are referred to by `asset:` address. Their audio is not in here. */
  patterns: readonly LibraryPattern[];
  arrangement: Pick<ArrangementState, 'tracks' | 'clips' | 'loop'>;
  /**
   * The empty lists are places kept for send channels, and must be empty: a
   * project from a later version of the app is refused rather than opened
   * without its sends, which the next autosave would then lose. An effect this
   * version doesn't know is refused for the same reason.
   */
  mixer: {
    master: MixerState['master'];
    channels: readonly (MixerChannel & { sends: readonly [] })[];
    sends: readonly [];
    drumRoutes: MixerState['drumRoutes'];
  };
  /** Where the user was. Not part of the music, so bad values here fall back to defaults. */
  view: Pick<ArrangementState, 'cursor' | 'snap' | 'barWidth'> & Pick<ProjectState, 'openPatternIds'>;
}

export type ParseResult = { ok: true; project: ProjectState } | { ok: false; reason: string };

export function toDocument(project: ProjectState): ProjectDocument {
  const { tracks, clips, loop, cursor, snap, barWidth } = project.arrangement;
  const { master, channels, drumRoutes } = project.mixer;
  return {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    bpm: project.sequencer.bpm,
    instrumentVolumes: project.sequencer.volumes,
    patterns: project.patterns,
    arrangement: { tracks, clips, loop },
    mixer: {
      master,
      channels: channels.map((c) => ({ ...c, sends: [] })),
      sends: [],
      drumRoutes,
    },
    view: { openPatternIds: project.openPatternIds, cursor, snap, barWidth },
  };
}

export function serializeProject(project: ProjectState): string {
  return JSON.stringify(toDocument(project));
}

/** The music alone as text, without view settings such as zoom. Equal texts mean the same music. */
export function contentOf(project: ProjectState): string {
  // Reading a project back puts its fields in a fixed order, which makes the text comparable.
  const result = deserializeProject(serializeProject(project));
  return JSON.stringify({ ...toDocument(result.ok ? result.project : project), view: null });
}

/** Never throws: anything that isn't a complete, valid project comes back as `ok: false`. */
export function deserializeProject(text: string): ParseResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'not valid JSON' };
  }
  try {
    return { ok: true, project: readDocument(data) };
  } catch (error) {
    if (error instanceof InvalidDocument) return { ok: false, reason: error.message };
    throw error;
  }
}

// ── Reading ──────────────────────────────────────────────────────────

class InvalidDocument extends Error {}

function fail(message: string): never {
  throw new InvalidDocument(message);
}

type Fields = Readonly<Record<string, unknown>>;

function object(value: unknown, path: string): Fields {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(`${path} is not an object`);
  return value as Fields;
}

function list(value: unknown, path: string): readonly unknown[] {
  return Array.isArray(value) ? value : fail(`${path} is not a list`);
}

function text(value: unknown, path: string): string {
  return typeof value === 'string' && value !== '' ? value : fail(`${path} is not text`);
}

function bool(value: unknown, path: string): boolean {
  return typeof value === 'boolean' ? value : fail(`${path} is not true or false`);
}

function number(value: unknown, path: string, min: number, max: number): number {
  return typeof value === 'number' && value >= min && value <= max ? value : fail(`${path} is not from ${min} to ${max}`);
}

function whole(value: unknown, path: string, min: number, max: number): number {
  return Number.isInteger(value) ? number(value, path, min, max) : fail(`${path} is not a whole number`);
}

function source(value: unknown, path: string): TrackSource {
  return value === 'drums' || value === 'melody' ? value : fail(`${path} is not a known kind`);
}

function uniqueIds(items: readonly { id: string }[], path: string): void {
  if (new Set(items.map((i) => i.id)).size !== items.length) fail(`${path} has duplicate ids`);
}

function readDocument(data: unknown): ProjectState {
  let doc = object(data, 'project');
  if (doc.format !== PROJECT_FORMAT) fail('not a Looproom project');
  // When the format changes: bump PROJECT_VERSION and upgrade older documents here, before reading them.
  if (doc.version === 1) doc = upgradeFromVersion1(doc);
  // Version 3 added what older projects simply don't have: clip offsets, mutes, and notes between the sixteenths.
  if (doc.version === 2) doc = { ...doc, version: 3 };
  if (doc.version === 3) doc = upgradeFromVersion3(doc);
  if (doc.version !== PROJECT_VERSION) fail(`unsupported version ${String(doc.version)}`);

  const bpm = whole(doc.bpm, 'bpm', MIN_BPM, MAX_BPM);
  const savedVolumes = object(doc.instrumentVolumes, 'instrumentVolumes');
  const volumes = Object.fromEntries(
    // An instrument added after the project was saved starts at its default.
    INSTRUMENTS.map(({ id }) => [
      id,
      savedVolumes[id] === undefined ? DEFAULT_VOLUME : number(savedVolumes[id], `instrumentVolumes.${id}`, 0, 1),
    ]),
  );

  const mixer = readMixer(doc.mixer);
  const patterns = list(doc.patterns, 'patterns').map((p, i) => readPattern(p, `patterns[${i}]`, mixer));
  uniqueIds(patterns, 'patterns');
  uniqueIds(patterns.flatMap((p) => (p.source === 'melody' ? [p.instrument] : [])), 'instruments');

  const saved = object(doc.arrangement, 'arrangement');
  const tracks = readTracks(saved.tracks, mixer);
  const clips = readClips(saved.clips, tracks, patterns);
  const loop = readLoop(saved.loop);

  // Bad view settings are not worth losing a song over.
  const view = isObject(doc.view) ? doc.view : {};
  const openIds = isObject(view.openPatternIds) ? view.openPatternIds : {};
  const drums = patterns.filter((p) => p.source === 'drums');
  const melodies = patterns.filter((p) => p.source === 'melody');
  const openDrums = drums.find((p) => p.id === openIds.drums) ?? drums[0] ?? fail('there is no drum pattern');
  const openMelody = melodies.find((p) => p.id === openIds.melody) ?? melodies[0] ?? fail('there is no melody');
  const defaults = createInitialArrangement();

  return {
    patterns,
    openPatternIds: { drums: openDrums.id, melody: openMelody.id },
    // The editors share their pattern object with the library, as projectReducer expects.
    sequencer: { pattern: openDrums.content, bpm, volumes },
    pianoRoll: { ...createInitialPianoRoll(), clip: openMelody.content, instrument: openMelody.instrument },
    arrangement: {
      ...defaults,
      tracks,
      clips,
      loop,
      cursor: Number.isInteger(view.cursor) ? inRange(view.cursor, 0, MAX_STEPS, defaults.cursor) : defaults.cursor,
      snap: SNAP_OPTIONS.find((o) => o.steps === view.snap)?.steps ?? defaults.snap,
      barWidth: inRange(view.barWidth, ZOOM_LEVELS[0], ZOOM_LEVELS.at(-1)!, defaults.barWidth),
    },
    mixer,
  };
}

/** Before version 4 volume and solo were the track's own. Now they are its channel's; mute stays on the track. */
function upgradeFromVersion3(doc: Fields): Fields {
  const arrangement = object(doc.arrangement, 'arrangement');
  const channels: unknown[] = [];
  const tracks = list(arrangement.tracks, 'tracks').map((value, i) => {
    const path = `tracks[${i}]`;
    const { volume, soloed, ...track } = object(value, path);
    const channelId = channelIdOf(text(track.id, `${path}.id`));
    const name = text(track.name, `${path}.name`).slice(0, MAX_NAME_LENGTH);
    channels.push({ ...createChannel(channelId, name, colorOf(source(track.source, path))), volume, soloed, sends: [] });
    return { ...track, channelId };
  });
  const mixer = { master: { volume: 1, effects: [] }, channels, sends: [], drumRoutes: {} };
  return { ...doc, version: 4, arrangement: { ...arrangement, tracks }, mixer };
}

/** In version 1 every melody played the same synth, at one volume for all of them. */
function upgradeFromVersion1({ melodyVolume, ...doc }: Fields): Fields {
  const volume = number(melodyVolume, 'melodyVolume', 0, 1);
  const patterns = list(doc.patterns, 'patterns').map((value, i) => {
    const pattern = object(value, `patterns[${i}]`);
    if (pattern.source !== 'melody') return pattern;
    return { ...pattern, instrument: { ...createInstrument(`instrument-${String(pattern.id)}`), volume } };
  });
  return { ...doc, version: 2, patterns };
}

function isObject(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null;
}

function inRange(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && value >= min && value <= max ? value : fallback;
}

function empty(value: unknown, path: string): void {
  if (list(value, path).length > 0) fail(`${path} needs a newer version of Looproom`);
}

function readEffects(value: unknown, path: string): EffectConfig[] {
  const effects = list(value, path).map((item, i): EffectConfig => {
    const at = `${path}[${i}]`;
    const effect = object(item, at);
    const type = EFFECT_TYPES.find((t) => t === effect.type) ?? fail(`${at} is not a known effect`);
    const saved = object(effect.settings, `${at}.settings`);
    const settings = Object.fromEntries(
      Object.entries(paramsOf(type)).map(([name, param]) => {
        const setting = saved[name];
        return [name, isValidSetting(param, setting) ? setting : fail(`${at}.${name} is out of range`)];
      }),
    );
    return { id: text(effect.id, `${at}.id`), type, enabled: bool(effect.enabled, `${at}.enabled`), settings } as unknown as EffectConfig;
  });
  uniqueIds(effects, path);
  if (effects.length > MAX_EFFECTS) fail(`${path} has too many effects`);
  return effects;
}

function readMixer(value: unknown): MixerState {
  const saved = object(value, 'mixer');
  const master = object(saved.master, 'mixer.master');
  empty(saved.sends, 'mixer.sends');
  const channels = list(saved.channels, 'mixer.channels').map((item, i): MixerChannel => {
    const path = `mixer.channels[${i}]`;
    const channel = object(item, path);
    empty(channel.sends, `${path}.sends`);
    const name = text(channel.name, `${path}.name`);
    if (name.length > MAX_NAME_LENGTH) fail(`${path}.name is too long`);
    return {
      id: text(channel.id, `${path}.id`),
      name,
      color: COLOR_NAMES.find((c) => c === channel.color) ?? fail(`${path} has an unknown colour`),
      volume: number(channel.volume, `${path}.volume`, 0, MAX_CHANNEL_VOLUME),
      pan: number(channel.pan, `${path}.pan`, -1, 1),
      muted: bool(channel.muted, `${path}.muted`),
      soloed: bool(channel.soloed, `${path}.soloed`),
      effects: readEffects(channel.effects, `${path}.effects`),
    };
  });
  uniqueIds([{ id: MASTER_ID }, ...channels], 'mixer.channels');
  if (channels.length > MAX_CHANNELS) fail('there are too many mixer channels');
  const mixer: MixerState = {
    master: {
      volume: number(master.volume, 'mixer.master.volume', 0, MAX_CHANNEL_VOLUME),
      effects: readEffects(master.effects, 'mixer.master.effects'),
    },
    channels,
    drumRoutes: {},
  };
  const routes = object(saved.drumRoutes, 'mixer.drumRoutes');
  const drumRoutes = Object.fromEntries(
    INSTRUMENTS.flatMap(({ id }) => (routes[id] === undefined ? [] : [[id, readChannelId(routes[id], `mixer.drumRoutes.${id}`, mixer)]])),
  );
  return { ...mixer, drumRoutes };
}

function readChannelId(value: unknown, path: string, mixer: MixerState): string {
  const id = text(value, path);
  return channelExists(mixer, id) ? id : fail(`${path} is a missing channel`);
}

function readPattern(value: unknown, path: string, mixer: MixerState): LibraryPattern {
  const saved = object(value, path);
  const base = { id: text(saved.id, `${path}.id`), name: text(saved.name, `${path}.name`) };
  const content = object(saved.content, `${path}.content`);
  if (saved.source === 'audio') {
    const seconds = number(content.seconds, `${path}.seconds`, 0, Number.MAX_VALUE);
    return { ...base, source: 'audio', content: { sample: text(content.sample, `${path}.sample`), seconds } };
  }
  return source(saved.source, `${path}.source`) === 'drums'
    ? { ...base, source: 'drums', content: readDrums(content, path) }
    : {
        ...base,
        source: 'melody',
        content: readMelody(content, path),
        instrument: readInstrument(saved.instrument, `${path}.instrument`),
        ...(saved.channelId === undefined ? {} : { channelId: readChannelId(saved.channelId, `${path}.channelId`, mixer) }),
      };
}

/** Only there when it's true. */
function mutedIf(value: unknown, path: string): { muted?: true } {
  return value !== undefined && bool(value, path) ? { muted: true } : {};
}

function readDrums(content: Fields, path: string): Pattern {
  const length = whole(content.length, `${path}.length`, 1, MAX_STEPS);
  const saved = object(content.tracks, `${path}.tracks`);
  const tracks: Record<string, boolean[]> = {};
  for (const { id } of INSTRUMENTS) {
    const row = saved[id];
    if (row === undefined) {
      tracks[id] = Array.from({ length }, () => false); // instrument added since
      continue;
    }
    tracks[id] = list(row, `${path}.${id}`).map((step, i) => bool(step, `${path}.${id}[${i}]`));
    if (tracks[id].length !== length) fail(`${path}.${id} does not have ${length} steps`);
  }
  return { length, tracks };
}

function readMelody(content: Fields, path: string): MelodyClip {
  const length = whole(content.length, `${path}.length`, 1, MAX_STEPS);
  const notes = list(content.notes, `${path}.notes`).map((value, i): Note => {
    const at = `${path}.notes[${i}]`;
    const note = object(value, at);
    const start = onGrid(number(note.start, `${at}.start`, 0, length - MIN_DURATION));
    return {
      id: text(note.id, `${at}.id`),
      pitch: whole(note.pitch, `${at}.pitch`, LOWEST_PITCH, HIGHEST_PITCH),
      start,
      duration: onGrid(number(note.duration, `${at}.duration`, MIN_DURATION, onGrid(length - start))),
      velocity: whole(note.velocity, `${at}.velocity`, 1, MAX_VELOCITY),
      ...mutedIf(note.muted, `${at}.muted`),
    };
  });
  uniqueIds(notes, `${path}.notes`);
  return { length, notes };
}

const MAX_INSTRUMENT_PARTS = 128;

function parts(value: unknown, path: string): readonly unknown[] {
  const items = list(value, path);
  return items.length <= MAX_INSTRUMENT_PARTS ? items : fail(`${path} is too long`);
}

function readInstrument(value: unknown, path: string): InstrumentConfig {
  const saved = object(value, path);
  const base = {
    id: text(saved.id, `${path}.id`),
    name: text(saved.name, `${path}.name`),
    volume: within(saved.volume, `${path}.volume`, 'level'),
  };
  const settings = object(saved.settings, `${path}.settings`);
  switch (saved.type) {
    case 'synth':
      return { ...base, type: 'synth', presetId: text(saved.presetId, `${path}.presetId`), settings: readSynth(settings, path) };
    case 'sampler':
      return { ...base, type: 'sampler', settings: readSampler(settings, path) };
    default:
      return fail(`${path} is not a known type`);
  }
}

function within(value: unknown, path: string, limit: keyof typeof INSTRUMENT_LIMITS): number {
  const [min, max] = INSTRUMENT_LIMITS[limit];
  return number(value, path, min, max);
}

function readSynth(settings: Fields, path: string): SynthSettings {
  const envelope = object(settings.envelope, `${path}.envelope`);
  return {
    oscillators: parts(settings.oscillators, `${path}.oscillators`).map((item, i) => {
      const at = `${path}.oscillators[${i}]`;
      const oscillator = object(item, at);
      return {
        waveform: WAVEFORMS.find((w) => w === oscillator.waveform) ?? fail(`${at} has an unknown waveform`),
        transpose: within(oscillator.transpose, `${at}.transpose`, 'transpose'),
        level: within(oscillator.level, `${at}.level`, 'level'),
      };
    }),
    envelope: {
      attack: within(envelope.attack, `${path}.attack`, 'time'),
      decay: within(envelope.decay, `${path}.decay`, 'time'),
      sustain: within(envelope.sustain, `${path}.sustain`, 'level'),
      release: within(envelope.release, `${path}.release`, 'time'),
    },
    brightness: within(settings.brightness, `${path}.brightness`, 'brightness'),
    resonance: within(settings.resonance, `${path}.resonance`, 'resonance'),
  };
}

function readSampler(settings: Fields, path: string): SamplerSettings {
  return {
    zones: parts(settings.zones, `${path}.zones`).map((item, i) => {
      const at = `${path}.zones[${i}]`;
      const zone = object(item, at);
      return {
        sample: text(zone.sample, `${at}.sample`),
        rootPitch: within(zone.rootPitch, `${at}.rootPitch`, 'pitch'),
        lowPitch: within(zone.lowPitch, `${at}.lowPitch`, 'pitch'),
        highPitch: within(zone.highPitch, `${at}.highPitch`, 'pitch'),
        lowVelocity: within(zone.lowVelocity, `${at}.lowVelocity`, 'velocity'),
        highVelocity: within(zone.highVelocity, `${at}.highVelocity`, 'velocity'),
      };
    }),
    attack: within(settings.attack, `${path}.attack`, 'time'),
    release: within(settings.release, `${path}.release`, 'time'),
    oneShot: bool(settings.oneShot, `${path}.oneShot`),
  };
}

function readTracks(value: unknown, mixer: MixerState): ArrangementTrack[] {
  const tracks = list(value, 'tracks').map((item, i): ArrangementTrack => {
    const path = `tracks[${i}]`;
    const track = object(item, path);
    return {
      id: text(track.id, `${path}.id`),
      name: text(track.name, `${path}.name`),
      source: source(track.source, `${path}.source`),
      muted: bool(track.muted, `${path}.muted`),
      channelId: readChannelId(track.channelId, `${path}.channelId`, mixer),
    };
  });
  uniqueIds(tracks, 'tracks');
  // The drum sounds exist once; each melody track has instruments of its own.
  if (tracks.filter((t) => t.source === 'drums').length !== 1) fail('there is not exactly one drum track');
  if (tracks.length < 2) fail('there is no melody track');
  if (tracks.length > MAX_TRACKS) fail('there are too many tracks');
  return tracks;
}

function readClips(
  value: unknown,
  tracks: readonly ArrangementTrack[],
  patterns: readonly LibraryPattern[],
): ArrangementClip[] {
  const clips = list(value, 'clips').map((item, i): ArrangementClip => {
    const path = `clips[${i}]`;
    const clip = object(item, path);
    const track = tracks.find((t) => t.id === clip.trackId) ?? fail(`${path} is on a missing track`);
    const pattern = patterns.find((p) => p.id === clip.patternId) ?? fail(`${path} uses a missing pattern`);
    if (trackSourceOf(pattern) !== track.source) fail(`${path} does not fit its track`);
    const start = whole(clip.start, `${path}.start`, 0, MAX_STEPS - 1);
    const readOffset = pattern.source === 'audio' ? number : whole;
    const offset = clip.offset === undefined ? 0 : readOffset(clip.offset, `${path}.offset`, -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
    return {
      id: text(clip.id, `${path}.id`),
      trackId: track.id,
      patternId: pattern.id,
      start,
      length: whole(clip.length, `${path}.length`, 1, MAX_STEPS - start),
      ...(offset === 0 ? {} : { offset }),
      ...mutedIf(clip.muted, `${path}.muted`),
    };
  });
  uniqueIds(clips, 'clips');
  for (const track of tracks) {
    const ordered = clips.filter((c) => c.trackId === track.id).sort((a, b) => a.start - b.start);
    ordered.forEach((clip, i) => {
      const next = ordered[i + 1];
      if (next && next.start < clip.start + clip.length) fail(`clips overlap on ${track.id}`);
    });
  }
  return clips;
}

function readLoop(value: unknown): ArrangementState['loop'] {
  const loop = object(value, 'loop');
  const start = whole(loop.start, 'loop.start', 0, MAX_STEPS - 1);
  return {
    enabled: bool(loop.enabled, 'loop.enabled'),
    start,
    end: whole(loop.end, 'loop.end', start + 1, MAX_STEPS),
  };
}
