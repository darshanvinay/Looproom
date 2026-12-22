import type { EffectSettings, EffectType } from './effectConfig';

/** The running side of an effect: takes sound at `input`, gives it back changed at `output`. */
export interface Effect<Type extends EffectType = EffectType> {
  readonly input: AudioNode;
  readonly output: AudioNode;
  /** `bpm` is for effects that keep time. */
  update(settings: EffectSettings<Type>, bpm: number): void;
  /** Forget the sound it still holds, such as echoes. Effects that hold none leave this out. */
  silence?(): void;
  /** How much it turns the sound down now, in dB. Only compressors have it. */
  readonly reduction?: number;
  /** Disconnect everything inside. The connections to and from it belong to its slot. */
  dispose(): void;
}

export const decibelsToGain = (decibels: number) => 10 ** (decibels / 20);

/**
 * Levels of the untouched sound and the effect for a mix from 0 to 1. Both are
 * full in the middle, so adding some echo or reverb doesn't turn the sound
 * itself down; at 1 only the effect is left.
 */
export function mixLevels(mix: number): { dry: number; wet: number } {
  return { dry: Math.min(1, 2 * (1 - mix)), wet: Math.min(1, 2 * mix) };
}
