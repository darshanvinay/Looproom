// Public API of the audio engine. UI code should import from here only.
export { AudioEngine, START_DELAY_SECONDS, type AudioEngineOptions, type PlaybackMode } from './audioEngine';
export type { ContextState } from './audioContextManager';
export {
  createEmptyPattern,
  instrumentsAtStep,
  stepsFromString,
  type InstrumentId,
  type Pattern,
} from './pattern';
export { SampleLoadError, assetUrl, type AssetReader } from './sampleLibrary';
export { MIN_BPM, MAX_BPM } from './timing';
export {
  MAX_VELOCITY,
  createEmptyClip,
  notesAtStep,
  type MelodyClip,
  type Note,
  type NoteEvent,
} from './melody';
export { MAX_PITCH, MIN_PITCH, isBlackKey, midiToFrequency, noteName } from './pitch';
export {
  advancePosition,
  effectiveGain,
  songEventsAtStep,
  songLength,
  type LoopRange,
  type Song,
  type SongClip,
  type SongTrack,
  type TrackMix,
  type TrackSource,
} from './song';
