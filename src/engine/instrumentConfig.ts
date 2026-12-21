import { MAX_VELOCITY } from './melody';
import { MAX_PITCH, MIN_PITCH } from './pitch';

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
  /** Relative to the other oscillators: they are balanced to one overall level. */
  level: number;
}

export interface SynthSettings {
  oscillators: readonly OscillatorSettings[];
  envelope: Envelope;
  /** Moves the low-pass filter up or down from its normal place, in octaves. */
  brightness: number;
  /** Q of the filter. */
  resonance: number;
}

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
  const { time, level, transpose, brightness, resonance, pitch, velocity } = INSTRUMENT_LIMITS;
  const volume = fit(instrument.volume, level);
  if (instrument.type === 'synth') {
    const { oscillators, envelope } = instrument.settings;
    const settings: SynthSettings = {
      oscillators: oscillators.map((o) => ({ ...o, transpose: fit(o.transpose, transpose), level: fit(o.level, level) })),
      envelope: {
        attack: fit(envelope.attack, time),
        decay: fit(envelope.decay, time),
        sustain: fit(envelope.sustain, level),
        release: fit(envelope.release, time),
      },
      brightness: fit(instrument.settings.brightness, brightness),
      resonance: fit(instrument.settings.resonance, resonance),
    };
    return { ...instrument, volume, settings };
  }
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
