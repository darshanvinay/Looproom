import { MASTER_ID, createEmptyClip, createEmptyPattern, samplesOf, type InstrumentConfig, type MelodyClip, type Pattern, type TrackSource } from '../engine';
import {
  MAX_STEPS,
  arrangementReducer,
  createInitialArrangement,
  type ArrangementAction,
  type ArrangementState,
} from '../arrangement/arrangementState';
import { channelExists, channelIdOf, colorOf, createMixer, mixerReducer, type MixerAction, type MixerState } from '../mixer/mixerState';
import type { RouteSource } from '../mixer/routing';
import { createInitialPianoRoll, pianoRollReducer, type PianoRollAction, type PianoRollState } from '../pianoRoll/pianoRollState';
import { INSTRUMENTS, STEPS_PER_BEAT, STEP_COUNT } from '../sequencer/instruments';
import { createInstrument } from '../sounds/sound';
import { createInitialState, sequencerReducer, type SequencerAction, type SequencerState } from '../sequencer/sequencerState';

/**
 * The whole project as plain data: the pattern library, the two editors and
 * the arrangement.
 *
 * The sequencer and piano roll reducers are used as they are, each editing
 * one open pattern. This reducer is the only place their edits are written
 * back to the library, so `library entry === what its editor shows` always
 * holds, and every clip that refers to the pattern follows the edit.
 */

export type LibraryPattern =
  | { id: string; name: string; source: 'drums'; content: Pattern }
  | {
      id: string;
      name: string;
      source: 'melody';
      content: MelodyClip;
      instrument: InstrumentConfig;
      /** A mixer channel of its own. Left out, it goes where its track goes. */
      channelId?: string;
    }
  | { id: string; name: string; source: 'audio'; content: Recording };

/** A sample placed on the playlist as it is, rather than played as notes. */
export interface Recording {
  /** Any address the engine can load a sample from. */
  sample: string;
  seconds: number;
}

/** Every sample address the pattern needs. */
export function samplesUsed(pattern: LibraryPattern): string[] {
  if (pattern.source === 'audio') return [pattern.content.sample];
  return pattern.source === 'melody' ? samplesOf(pattern.instrument) : [];
}

/** Recordings go on the melody tracks; a drum track plays only beats. */
export function trackSourceOf(pattern: Pick<LibraryPattern, 'source'>): TrackSource {
  return pattern.source === 'drums' ? 'drums' : 'melody';
}

/** How long a new clip of the pattern is. A recording covers more steps at a faster tempo. */
export function lengthInSteps(pattern: Pick<LibraryPattern, 'source' | 'content'>, bpm: number): number {
  const { content } = pattern;
  if ('length' in content) return content.length;
  return Math.min(MAX_STEPS, Math.max(1, Math.ceil((content.seconds * bpm * STEPS_PER_BEAT) / 60)));
}

export interface ProjectState {
  patterns: readonly LibraryPattern[];
  /** The pattern open in each editor. New clips use it too. */
  openPatternIds: Readonly<Record<TrackSource, string>>;
  sequencer: SequencerState;
  pianoRoll: PianoRollState;
  arrangement: ArrangementState;
  mixer: MixerState;
}

export type ProjectAction =
  | { type: 'sequencer'; action: SequencerAction }
  | { type: 'pianoRoll'; action: PianoRollAction }
  | { type: 'arrangement'; action: ArrangementAction }
  | { type: 'mixer'; action: MixerAction }
  /** Send something to a channel, or with null back to where its track goes (for a track, the Master). */
  | { type: 'route'; source: RouteSource; channelId: string | null }
  | { type: 'openPattern'; id: string }
  /** Add a pattern and open it: a copy of the open one, or an empty one of the same length. */
  | { type: 'addPattern'; id: string; source: TrackSource; copy: boolean }
  | { type: 'addRecording'; id: string; name: string; content: Recording }
  /** A pattern copied from another project. It isn't opened. */
  | { type: 'addCopiedPattern'; pattern: LibraryPattern };

const BASE_NAMES: Record<TrackSource, string> = { drums: 'Beat', melody: 'Melody' };

let idCounter = 0;
/** Fresh pattern id. Generated outside the reducer so it stays pure. */
export function newPatternId(): string {
  idCounter += 1;
  return `pattern-${Date.now().toString(36)}-${idCounter}`;
}

export function createInitialProject(): ProjectState {
  const sequencer = createInitialState(INSTRUMENTS.map((i) => i.id), STEP_COUNT);
  const pianoRoll = createInitialPianoRoll();
  const arrangement = createInitialArrangement();
  return {
    patterns: [
      { id: 'beat-1', name: 'Beat 1', source: 'drums', content: sequencer.pattern },
      { id: 'melody-1', name: 'Melody 1', source: 'melody', content: pianoRoll.clip, instrument: pianoRoll.instrument },
    ],
    openPatternIds: { drums: 'beat-1', melody: 'melody-1' },
    sequencer,
    pianoRoll,
    arrangement,
    mixer: createMixer(arrangement.tracks),
  };
}

function openPattern(state: ProjectState, pattern: LibraryPattern): ProjectState {
  if (pattern.source === 'audio' || state.openPatternIds[pattern.source] === pattern.id) return state;
  const openPatternIds = { ...state.openPatternIds, [pattern.source]: pattern.id };
  return pattern.source === 'drums'
    ? { ...state, openPatternIds, sequencer: { ...state.sequencer, pattern: pattern.content } }
    : { ...state, openPatternIds, pianoRoll: { ...state.pianoRoll, clip: pattern.content, instrument: pattern.instrument, selectedIds: [], cursor: 0 } };
}

/** Give a new track a channel, and take away that of a removed one unless something else uses it. */
function withTrackChannels(state: ProjectState, arrangement: ArrangementState): ProjectState {
  const { tracks: before } = state.arrangement;
  const next = { ...state, arrangement };
  if (arrangement.tracks === before || arrangement.tracks.length === before.length) return next;
  const added = arrangement.tracks.find((t) => !before.some((b) => b.id === t.id));
  if (added) {
    const mixer = mixerReducer(state.mixer, { type: 'addChannel', id: added.channelId, name: added.name, color: colorOf(added.source) });
    if (channelExists(mixer, added.channelId)) return { ...next, mixer };
    // The mixer is full.
    return { ...next, arrangement: arrangementReducer(arrangement, { type: 'setTrackChannel', trackId: added.id, channelId: MASTER_ID }) };
  }
  const removed = before.find((b) => !arrangement.tracks.some((t) => t.id === b.id))!;
  const id = channelIdOf(removed.id);
  const used =
    removed.channelId !== id ||
    arrangement.tracks.some((t) => t.channelId === id) ||
    state.patterns.some((p) => p.source === 'melody' && p.channelId === id) ||
    Object.values(state.mixer.drumRoutes).includes(id);
  return used ? next : { ...next, mixer: mixerReducer(state.mixer, { type: 'removeChannel', id }) };
}

function setMelodyChannels(patterns: readonly LibraryPattern[], applies: (p: LibraryPattern & { source: 'melody' }) => boolean, channelId: string | null) {
  if (!patterns.some((p) => p.source === 'melody' && applies(p))) return patterns;
  return patterns.map((p) => {
    if (p.source !== 'melody' || !applies(p)) return p;
    const { channelId: _, ...rest } = p;
    return channelId === null ? rest : { ...rest, channelId };
  });
}

function route(state: ProjectState, { kind, id }: RouteSource, channelId: string | null): ProjectState {
  const { arrangement, mixer, patterns } = state;
  if (channelId !== null && !channelExists(mixer, channelId)) return state;
  switch (kind) {
    case 'track':
      return { ...state, arrangement: arrangementReducer(arrangement, { type: 'setTrackChannel', trackId: id, channelId: channelId ?? MASTER_ID }) };
    case 'melody':
      return { ...state, patterns: setMelodyChannels(patterns, (p) => p.id === id, channelId) };
    case 'drum': {
      if (!INSTRUMENTS.some((i) => i.id === id)) return state;
      const { [id]: _, ...others } = mixer.drumRoutes;
      return { ...state, mixer: { ...mixer, drumRoutes: channelId === null ? others : { ...others, [id]: channelId } } };
    }
  }
}

export function projectReducer(state: ProjectState, action: ProjectAction): ProjectState {
  switch (action.type) {
    case 'sequencer': {
      const sequencer = sequencerReducer(state.sequencer, action.action);
      if (sequencer === state.sequencer) return state;
      if (sequencer.pattern === state.sequencer.pattern) return { ...state, sequencer };
      const patterns = state.patterns.map((p) =>
        p.source === 'drums' && p.id === state.openPatternIds.drums ? { ...p, content: sequencer.pattern } : p,
      );
      return { ...state, sequencer, patterns };
    }
    case 'pianoRoll': {
      const pianoRoll = pianoRollReducer(state.pianoRoll, action.action);
      if (pianoRoll === state.pianoRoll) return state;
      const { clip: content, instrument } = pianoRoll;
      if (content === state.pianoRoll.clip && instrument === state.pianoRoll.instrument) return { ...state, pianoRoll };
      const patterns = state.patterns.map((p) =>
        p.source === 'melody' && p.id === state.openPatternIds.melody ? { ...p, content, instrument } : p,
      );
      return { ...state, pianoRoll, patterns };
    }
    case 'arrangement': {
      const arrangement = arrangementReducer(state.arrangement, action.action);
      return arrangement === state.arrangement ? state : withTrackChannels(state, arrangement);
    }
    case 'mixer': {
      const mixer = mixerReducer(state.mixer, action.action);
      if (mixer === state.mixer) return state;
      if (action.action.type !== 'removeChannel') return { ...state, mixer };
      const { id } = action.action;
      const { arrangement } = state;
      const tracks = arrangement.tracks.map((t) => (t.channelId === id ? { ...t, channelId: MASTER_ID } : t));
      return { ...state, mixer, arrangement: { ...arrangement, tracks }, patterns: setMelodyChannels(state.patterns, (p) => p.channelId === id, null) };
    }
    case 'route':
      return route(state, action.source, action.channelId);
    case 'openPattern': {
      const pattern = state.patterns.find((p) => p.id === action.id);
      return pattern ? openPattern(state, pattern) : state;
    }
    case 'addRecording': {
      const { id, name, content } = action;
      if (state.patterns.some((p) => p.id === id)) return state;
      return { ...state, patterns: [...state.patterns, { id, name, source: 'audio', content }] };
    }
    case 'addCopiedPattern': {
      const { pattern } = action;
      if (state.patterns.some((p) => p.id === pattern.id)) return state;
      if (pattern.source !== 'melody') return { ...state, patterns: [...state.patterns, pattern] };
      // Its mixer channel stays behind in the other project.
      const { channelId: _, ...melody } = pattern;
      const instrument = { ...melody.instrument, id: `instrument-${melody.id}` };
      return { ...state, patterns: [...state.patterns, { ...melody, instrument }] };
    }
    case 'addPattern': {
      if (state.patterns.some((p) => p.id === action.id)) return state;
      const count = state.patterns.filter((p) => p.source === action.source).length;
      const base = { id: action.id, name: `${BASE_NAMES[action.source]} ${count + 1}` };
      let added: LibraryPattern;
      if (action.source === 'drums') {
        const { pattern } = state.sequencer;
        const content = action.copy ? pattern : createEmptyPattern(pattern.length, Object.keys(pattern.tracks));
        added = { ...base, source: 'drums', content };
      } else {
        const { clip, instrument } = state.pianoRoll;
        // Every melody has an instrument of its own, so changing one's sound leaves the others alone.
        const id = `instrument-${action.id}`;
        const open = state.patterns.find((p) => p.id === state.openPatternIds.melody);
        const channel = open?.source === 'melody' && open.channelId !== undefined ? { channelId: open.channelId } : {};
        added = action.copy
          ? { ...base, source: 'melody', content: clip, instrument: { ...instrument, id }, ...channel }
          : { ...base, source: 'melody', content: createEmptyClip(clip.length), instrument: createInstrument(id) };
      }
      return openPattern({ ...state, patterns: [...state.patterns, added] }, added);
    }
  }
}
