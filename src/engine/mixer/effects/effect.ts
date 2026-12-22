import type { EffectSettings, EffectType } from './effectConfig';

/** The running side of an effect: takes sound at `input`, gives it back changed at `output`. */
export interface Effect<Type extends EffectType = EffectType> {
  readonly input: AudioNode;
  readonly output: AudioNode;
  update(settings: EffectSettings<Type>): void;
  /** Disconnect everything inside. The connections to and from it belong to its slot. */
  dispose(): void;
}

export const decibelsToGain = (decibels: number) => 10 ** (decibels / 20);
