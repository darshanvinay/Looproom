import { MAX_VELOCITY } from './melody';
import { MAX_PITCH, MIN_PITCH } from './pitch';
import { between, fields, fitShape, flag, listOf, oneOf, optional } from './shape';
import { TONE_IDS, type ToneId } from './tones/tones';

/**
 * An instrument as plain data: what a project saves. The engine builds a
 * `NotePlayer` from it, and audio nodes and buffers live only there.
 */

export type Waveform = 'sine' | 'triangle' | 'sawtooth' | 'square';
export const WAVEFORMS: readonly Waveform[] = ['sine', 'triangle', 'sawtooth', 'square'];

/** Times in seconds; `sustain` is a level from 0 to 1. */
export interface Envelope {
  attack: number;
  decay: number;
  sustain: number;
  release: number;
}

export interface OscillatorSettings {
  waveform: Waveform;
  /** Relative to the note played, in semitones. Fractions detune it. */
  transpose: number;
  /** Relative to the other oscillators and tones: they are balanced to one overall level. */
  level: number;
  /** Copies playing together, spread across the stereo field and `spread` semitones around the note. One if left out. */
  unison?: number;
  spread?: number;
  /** Seconds in which it dies away by itself, while the rest carries on. */
  decay?: number;
  /** Another oscillator bends this one so fast that it is heard as metal, glass or growl. */
  fm?: {
    /** The other one's frequency, as a multiple of this one's. */
    ratio: number;
    /** How far it bends it. 0 is not at all, 1 mild, 5 harsh. Soft notes get less. */
    depth: number;
    /** Seconds for the bending to fall to `sustain`, a share of `depth`. */
    decay: number;
    sustain: number;
  };
}

/** A sound worked out ahead of time, such as a piano string. See tones/. */
export interface ToneLayer {
  id: ToneId;
  transpose: number;
  level: number;
  decay?: number;
}

/** Everything after `resonance` is left out where it isn't used. */
export interface SynthSettings {
  oscillators: readonly OscillatorSettings[];
  envelope: Envelope;
  /** Moves the filter up or down from its normal place, in octaves. */
  brightness: number;
  /** Q of the filter. */
  resonance: number;
  tones?: readonly ToneLayer[];
  /** Air or a click, on top of the rest. */
  noise?: { level: number; cutoff: number; decay?: number };
  filter?: FilterKind;
  /** Two filters in a row, which cut twice as steeply. */
  steep?: boolean;
  /** The filter opens and closes with each note. */
  sweep?: { octaves: number; attack: number; decay: number; sustain: number };
  /** The note starts this far away and slides into place. */
  bend?: { semitones: number; seconds: number };
  /** A slow wave that moves the sound: vibrato in cents, brightness in octaves, volume from 0 to 1. */
  lfo?: { rate: number; delay: number; pitch: number; brightness: number; volume: number };
  /** One note at a time: a new one ends the last, and slides from it in `glide` seconds if they touch. */
  mono?: { glide: number };
  /** 0..1 each. */
  drive?: number;
  chorus?: number;
  reverb?: number;
  /** Seconds the reverb lasts. */
  room?: number;
  /** Makes instruments equally loud. Measured, not chosen: see instruments.audio.test.ts. */
  gain?: number;
}

export type FilterKind = 'lowpass' | 'bandpass' | 'highpass';

/** A sample and the notes that play it. Bounds are inclusive. */
export interface SampleZone {
  /** Any address SampleLibrary can load: a URL, or `asset:<id>` for an imported sound. */
  sample: string;
  /** The MIDI note at which the sample plays at its original pitch. */
  rootPitch: number;
  lowPitch: number;
  highPitch: number;
  lowVelocity: number;
  highVelocity: number;
}

export interface SamplerSettings {
  /**
   * The first zone that covers a note plays it. The app makes one zone for
   * the whole keyboard today; key ranges and velocity layers are more zones.
   */
  zones: readonly SampleZone[];
  attack: number;
  release: number;
  /** Always play the sample to its end, however short the note is. */
  oneShot: boolean;
}

export type InstrumentConfig = {
  id: string;
  name: string;
  /** Linear, 0..1. */
  volume: number;
} & (
  | { type: 'synth'; /** The preset it started from. */ presetId: string; settings: SynthSettings }
  | { type: 'sampler'; settings: SamplerSettings }
);

export const INSTRUMENT_LIMITS = {
  /** For attack, decay and release. Never 0, which would click. */
  time: [0.001, 4],
  level: [0, 1],
  transpose: [-48, 48],
  brightness: [-4, 4],
  resonance: [0.1, 20],
  pitch: [MIN_PITCH, MAX_PITCH],
  velocity: [1, MAX_VELOCITY],
} as const satisfies Record<string, readonly [min: number, max: number]>;

const { time, level, transpose, brightness, resonance, pitch, velocity } = INSTRUMENT_LIMITS;
const part = between([0, 1]);

export const SYNTH_SHAPE = fields({
  oscillators: listOf(
    fields({
      waveform: oneOf(WAVEFORMS),
      transpose: between(transpose),
      level: between(level),
      unison: optional(between([1, 7])),
      spread: optional(between([0, 2])),
      decay: optional(between(time)),
      fm: optional(fields({ ratio: between([0.1, 20]), depth: between([0, 20]), decay: between([0.001, 20]), sustain: part })),
    }),
    8,
  ),
  envelope: fields({ attack: between(time), decay: between(time), sustain: between(level), release: between(time) }),
  brightness: between(brightness),
  resonance: between(resonance),
  tones: optional(listOf(fields({ id: oneOf(TONE_IDS), transpose: between(transpose), level: between(level), decay: optional(between(time)) }), 4)),
  noise: optional(fields({ level: part, cutoff: between([50, 18000]), decay: optional(between(time)) })),
  filter: optional(oneOf(['lowpass', 'bandpass', 'highpass'])),
  steep: optional(flag),
  sweep: optional(fields({ octaves: between([-6, 6]), attack: between(time), decay: between(time), sustain: part })),
  bend: optional(fields({ semitones: between([-48, 48]), seconds: between(time) })),
  lfo: optional(
    fields({ rate: between([0.05, 20]), delay: between([0, 4]), pitch: between([0, 200]), brightness: between([0, 4]), volume: part }),
  ),
  mono: optional(fields({ glide: between([0, 1]) })),
  drive: optional(part),
  chorus: optional(part),
  reverb: optional(part),
  room: optional(between([0.2, 6])),
  gain: optional(between([0, 8])),
});

/** Middle C: where a sample plays unchanged unless its root note is set. */
export const DEFAULT_ROOT_PITCH = 60;

/** One sample across the whole keyboard. */
export function createSamplerSettings(sample: string): SamplerSettings {
  const [lowPitch, highPitch] = INSTRUMENT_LIMITS.pitch;
  const [lowVelocity, highVelocity] = INSTRUMENT_LIMITS.velocity;
  return {
    zones: [{ sample, rootPitch: DEFAULT_ROOT_PITCH, lowPitch, highPitch, lowVelocity, highVelocity }],
    attack: INSTRUMENT_LIMITS.time[0],
    release: 0.05,
    oneShot: false,
  };
}

/** The same instrument with every number inside its limits, so what the project holds can always be saved and played. */
export function fitInstrument(instrument: InstrumentConfig): InstrumentConfig {
  const volume = fit(instrument.volume, level);
  if (instrument.type === 'synth') return { ...instrument, volume, settings: fitShape(SYNTH_SHAPE, instrument.settings) };
  const { zones, attack, release, oneShot } = instrument.settings;
  const settings: SamplerSettings = {
    zones: zones.map((z) => ({
      sample: z.sample,
      rootPitch: fit(z.rootPitch, pitch),
      lowPitch: fit(z.lowPitch, pitch),
      highPitch: fit(z.highPitch, pitch),
      lowVelocity: fit(z.lowVelocity, velocity),
      highVelocity: fit(z.highVelocity, velocity),
    })),
    attack: fit(attack, time),
    release: fit(release, time),
    oneShot,
  };
  return { ...instrument, volume, settings };
}

function fit(value: number, [min, max]: readonly [number, number]): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;
}

/** Every sample address an instrument needs. */
export function samplesOf(instrument: InstrumentConfig): string[] {
  return instrument.type === 'sampler' ? instrument.settings.zones.map((z) => z.sample) : [];
}

export function zoneFor(zones: readonly SampleZone[], pitch: number, velocity: number): SampleZone | undefined {
  return zones.find(
    (z) => pitch >= z.lowPitch && pitch <= z.highPitch && velocity >= z.lowVelocity && velocity <= z.highVelocity,
  );
}

/** How much faster a sample plays to sound at `pitch`: an octave up is twice as fast. */
export function playbackRate(pitch: number, rootPitch: number): number {
  return 2 ** ((pitch - rootPitch) / 12);
}
