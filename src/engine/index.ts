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
export { SampleLoadError, assetIdOf, assetUrl, type AssetReader } from './sampleLibrary';
export {
  DEFAULT_ROOT_PITCH,
  INSTRUMENT_LIMITS,
  SYNTH_SHAPE,
  WAVEFORMS,
  createSamplerSettings,
  fitInstrument,
  samplesOf,
  type InstrumentConfig,
  type SampleZone,
  type SamplerSettings,
  type SynthSettings,
} from './instrumentConfig';
export { DEFAULT_PRESET, PRESET_GROUPS, SYNTH_PRESETS, presetById, type SynthPreset } from './presets';
export { DEFAULT_BPM, MIN_BPM, MAX_BPM } from './timing';
export {
  MASTER_ID,
  MAX_CHANNEL_VOLUME,
  heardChannels,
  type ChannelConfig,
  type MixerConfig,
  type SendAmount,
  type SendConfig,
} from './mixer/mixerConfig';
export {
  EFFECTS,
  EFFECT_TYPES,
  createEffectConfig,
  isValidSetting,
  paramsOf,
  withSettings,
  type EffectConfig,
  type EffectSettings,
  type EffectType,
  type NumberParam,
} from './mixer/effects/effectConfig';
export { reductionFor, type CompressorCurve } from './mixer/effects/compressorCore';
export { eqFilters, responseOf } from './mixer/effects/filters';
export type { Levels } from './mixer/meter';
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
  songEventsAtStep,
  songLength,
  type AudioSongClip,
  type LoopRange,
  type MelodySongClip,
  type Song,
  type SongClip,
  type SongTrack,
  type TrackSource,
} from './song';
export { readShape } from './shape';
