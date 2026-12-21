import { createEmptyClip, createEmptyPattern, type InstrumentConfig, type MelodyClip, type Pattern, type TrackSource } from '../engine';
import {
  arrangementReducer,
  createInitialArrangement,
  type ArrangementAction,
  type ArrangementState,
} from '../arrangement/arrangementState';
import { createInitialPianoRoll, pianoRollReducer, type PianoRollAction, type PianoRollState } from '../pianoRoll/pianoRollState';
import { INSTRUMENTS, STEP_COUNT } from '../sequencer/instruments';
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
  | { id: string; name: string; source: 'melody'; content: MelodyClip; instrument: InstrumentConfig };

export interface ProjectState {
  patterns: readonly LibraryPattern[];
  /** The pattern open in each editor. New clips use it too. */
  openPatternIds: Readonly<Record<TrackSource, string>>;
  sequencer: SequencerState;
  pianoRoll: PianoRollState;
  arrangement: ArrangementState;
}

export type ProjectAction =
  | { type: 'sequencer'; action: SequencerAction }
  | { type: 'pianoRoll'; action: PianoRollAction }
  | { type: 'arrangement'; action: ArrangementAction }
  | { type: 'openPattern'; id: string }
  /** Add a pattern and open it: a copy of the open one, or an empty one of the same length. */
  | { type: 'addPattern'; id: string; source: TrackSource; copy: boolean }
  /** Swap in a whole project, e.g. one that was just loaded. */
  | { type: 'replaceProject'; project: ProjectState };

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
  return {
    patterns: [
      { id: 'beat-1', name: 'Beat 1', source: 'drums', content: sequencer.pattern },
      { id: 'melody-1', name: 'Melody 1', source: 'melody', content: pianoRoll.clip, instrument: pianoRoll.instrument },
    ],
    openPatternIds: { drums: 'beat-1', melody: 'melody-1' },
    sequencer,
    pianoRoll,
    arrangement: createInitialArrangement(),
  };
}

function openPattern(state: ProjectState, pattern: LibraryPattern): ProjectState {
  if (state.openPatternIds[pattern.source] === pattern.id) return state;
  const openPatternIds = { ...state.openPatternIds, [pattern.source]: pattern.id };
  return pattern.source === 'drums'
    ? { ...state, openPatternIds, sequencer: { ...state.sequencer, pattern: pattern.content } }
    : { ...state, openPatternIds, pianoRoll: { ...state.pianoRoll, clip: pattern.content, instrument: pattern.instrument, selectedIds: [] } };
}

export function projectReducer(state: ProjectState, action: ProjectAction): ProjectState {
  switch (action.type) {
    case 'replaceProject':
      return action.project;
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
      return arrangement === state.arrangement ? state : { ...state, arrangement };
    }
    case 'openPattern': {
      const pattern = state.patterns.find((p) => p.id === action.id);
      return pattern ? openPattern(state, pattern) : state;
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
        added = action.copy
          ? { ...base, source: 'melody', content: clip, instrument: { ...instrument, id } }
          : { ...base, source: 'melody', content: createEmptyClip(clip.length), instrument: createInstrument(id) };
      }
      return openPattern({ ...state, patterns: [...state.patterns, added] }, added);
    }
  }
}
