import type { SynthSettings } from './instrumentConfig';

export interface SynthPreset {
  id: string;
  name: string;
  settings: SynthSettings;
}

/** The sound every melody starts with. */
export const DEFAULT_PRESET: SynthPreset = {
  id: 'basic',
  name: 'Synth',
  settings: {
    oscillators: [{ waveform: 'sawtooth', transpose: 0, level: 1 }],
    envelope: { attack: 0.005, decay: 0.15, sustain: 0.6, release: 0.12 },
    brightness: 0,
    resonance: 0.7,
  },
};

/** Synthesized sounds; none of them is a recording of a real instrument. */
export const SYNTH_PRESETS: readonly SynthPreset[] = [
  DEFAULT_PRESET,
  {
    id: 'piano',
    name: 'Basic Piano-like Synth',
    settings: {
      // A soft tone with a little of the next octaves, that rings and dies away while held.
      oscillators: [
        { waveform: 'triangle', transpose: 0, level: 1 },
        { waveform: 'sine', transpose: 12, level: 0.35 },
        { waveform: 'sine', transpose: 24, level: 0.12 },
      ],
      envelope: { attack: 0.002, decay: 2.2, sustain: 0, release: 0.25 },
      brightness: 0,
      resonance: 0.5,
    },
  },
  {
    id: 'pad',
    name: 'Warm Pad',
    settings: {
      // Two slightly detuned saws drift against each other; the sub gives body.
      oscillators: [
        { waveform: 'sawtooth', transpose: -0.07, level: 1 },
        { waveform: 'sawtooth', transpose: 0.07, level: 1 },
        { waveform: 'sine', transpose: -12, level: 0.6 },
      ],
      envelope: { attack: 0.5, decay: 0.8, sustain: 0.8, release: 1.2 },
      brightness: -1.5,
      resonance: 0.5,
    },
  },
  {
    id: 'lead',
    name: 'Analog Lead',
    settings: {
      oscillators: [
        { waveform: 'square', transpose: 0, level: 0.8 },
        { waveform: 'sawtooth', transpose: 0.06, level: 1 },
      ],
      envelope: { attack: 0.01, decay: 0.2, sustain: 0.75, release: 0.15 },
      brightness: 0.3,
      resonance: 4,
    },
  },
  {
    id: 'sub-bass',
    name: 'Sub Bass',
    settings: {
      // The quiet triangle keeps it audible on speakers that can't play the sub.
      oscillators: [
        { waveform: 'sine', transpose: -12, level: 1 },
        { waveform: 'triangle', transpose: 0, level: 0.3 },
      ],
      envelope: { attack: 0.008, decay: 0.2, sustain: 0.9, release: 0.1 },
      brightness: -1,
      resonance: 0.5,
    },
  },
  {
    id: 'pluck',
    name: 'Pluck',
    settings: {
      oscillators: [
        { waveform: 'sawtooth', transpose: 0, level: 1 },
        { waveform: 'square', transpose: 12, level: 0.3 },
      ],
      envelope: { attack: 0.002, decay: 0.35, sustain: 0, release: 0.2 },
      brightness: 0.5,
      resonance: 2,
    },
  },
];
