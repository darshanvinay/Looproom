import type { InstrumentId } from '../engine';

export interface InstrumentDefinition {
  id: InstrumentId;
  label: string;
  sampleUrl: string;
}

/** The sequencer's fixed rows, top to bottom. */
export const INSTRUMENTS: readonly InstrumentDefinition[] = [
  { id: 'kick', label: 'Kick', sampleUrl: '/samples/kick.wav' },
  { id: 'snare', label: 'Snare', sampleUrl: '/samples/snare.wav' },
  { id: 'hat', label: 'Hi-hat', sampleUrl: '/samples/hat.wav' },
  { id: 'bass', label: '808', sampleUrl: '/samples/808.wav' },
];

export const STEP_COUNT = 16;
export const STEPS_PER_BEAT = 4;
