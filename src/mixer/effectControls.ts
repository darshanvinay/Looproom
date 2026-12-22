import { EFFECTS, type EffectType, type NumberParam } from '../engine';

/** How effect settings are named, written and put on a knob. Pure functions. */

export const EFFECT_NAMES: Record<EffectType, string> = {
  eq: 'EQ',
  compressor: 'Compressor',
  distortion: 'Distortion',
  delay: 'Delay',
  reverb: 'Reverb',
};

export function toPosition({ min, max, scale }: NumberParam, value: number): number {
  return scale === 'log' ? Math.log(value / min) / Math.log(max / min) : (value - min) / (max - min);
}

export function fromPosition({ min, max, scale }: NumberParam, position: number): number {
  const value = scale === 'log' ? min * (max / min) ** position : min + position * (max - min);
  return Math.min(max, Math.max(min, value));
}

export const formatFrequency = (hz: number) => (hz < 1000 ? `${Math.round(hz)} Hz` : `${(hz / 1000).toFixed(hz < 10000 ? 1 : 0)} kHz`);
export const formatGain = (db: number) => {
  const rounded = Math.round(db * 10) / 10 || 0; // never "-0"
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)} dB`;
};
export const formatPercent = (part: number) => `${Math.round(part * 100)}%`;
export const formatTime = (seconds: number) => (seconds < 1 ? `${+(seconds * 1000).toFixed(seconds < 0.01 ? 1 : 0)} ms` : `${seconds.toFixed(1)} s`);
export const formatRatio = (ratio: number) => `${ratio.toFixed(1)}:1`;
export const formatWidth = (q: number) => `Q ${q.toFixed(1)}`;

type EqName = keyof (typeof EFFECTS)['eq'];
export interface EqBand {
  label: string;
  frequency: EqName & `${string}Frequency`;
  gain: EqName & `${string}Gain`;
  /** Shelves have no width. */
  q?: EqName & `${string}Q`;
}
export const EQ_BANDS: readonly EqBand[] = [
  { label: 'Low', frequency: 'lowFrequency', gain: 'lowGain' },
  { label: 'Mid 1', frequency: 'mid1Frequency', gain: 'mid1Gain', q: 'mid1Q' },
  { label: 'Mid 2', frequency: 'mid2Frequency', gain: 'mid2Gain', q: 'mid2Q' },
  { label: 'Mid 3', frequency: 'mid3Frequency', gain: 'mid3Gain', q: 'mid3Q' },
  { label: 'High', frequency: 'highFrequency', gain: 'highGain' },
];
