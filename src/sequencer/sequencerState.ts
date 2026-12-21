import { MAX_BPM, MIN_BPM, createEmptyPattern, type InstrumentId, type Pattern } from '../engine';

/**
 * Everything the sequencer UI edits, as plain data. Components render it and
 * dispatch actions; useEngineSync forwards it to the audio engine. Nothing
 * here touches Web Audio or React.
 */
export interface SequencerState {
  pattern: Pattern;
  bpm: number;
  /** Linear volume per instrument, 0..1. */
  volumes: Readonly<Record<InstrumentId, number>>;
}

export type SequencerAction =
  | { type: 'toggleStep'; instrument: InstrumentId; step: number }
  | { type: 'clearPattern' }
  | { type: 'setBpm'; bpm: number }
  | { type: 'setVolume'; instrument: InstrumentId; volume: number };

export const DEFAULT_BPM = 120;
export const DEFAULT_VOLUME = 0.8;

export function createInitialState(instrumentIds: InstrumentId[], stepCount: number): SequencerState {
  return {
    pattern: createEmptyPattern(stepCount, instrumentIds),
    bpm: DEFAULT_BPM,
    volumes: Object.fromEntries(instrumentIds.map((id) => [id, DEFAULT_VOLUME])),
  };
}

/** Returns a new pattern with one step flipped. The input is not modified. */
export function toggleStep(pattern: Pattern, instrument: InstrumentId, step: number): Pattern {
  const row = pattern.tracks[instrument];
  if (!row || !Number.isInteger(step) || step < 0 || step >= pattern.length) return pattern;
  const nextRow = row.slice();
  nextRow[step] = !nextRow[step];
  return { ...pattern, tracks: { ...pattern.tracks, [instrument]: nextRow } };
}

export function clampBpmInput(bpm: number): number {
  return Math.round(Math.min(MAX_BPM, Math.max(MIN_BPM, bpm)));
}

export function sequencerReducer(state: SequencerState, action: SequencerAction): SequencerState {
  switch (action.type) {
    case 'toggleStep': {
      const pattern = toggleStep(state.pattern, action.instrument, action.step);
      return pattern === state.pattern ? state : { ...state, pattern };
    }
    case 'clearPattern':
      return { ...state, pattern: createEmptyPattern(state.pattern.length, Object.keys(state.pattern.tracks)) };
    case 'setBpm':
      if (!Number.isFinite(action.bpm)) return state;
      return { ...state, bpm: clampBpmInput(action.bpm) };
    case 'setVolume': {
      if (!(action.instrument in state.volumes) || !Number.isFinite(action.volume)) return state;
      const volume = Math.min(1, Math.max(0, action.volume));
      return { ...state, volumes: { ...state.volumes, [action.instrument]: volume } };
    }
  }
}
