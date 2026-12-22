import type { EffectConfig } from './effects/effectConfig';

/**
 * The mixer as the engine needs it: plain data and pure functions, no Web
 * Audio. Names and colours are the app's business and are ignored here.
 */

/** Stands for the Master wherever a channel id is expected. No channel may use it. */
export const MASTER_ID = 'master';

/** About +6 dB. */
export const MAX_CHANNEL_VOLUME = 2;

export interface ChannelConfig {
  id: string;
  /** Linear: 1 leaves the level alone, up to MAX_CHANNEL_VOLUME. */
  volume: number;
  /** -1 is left, 0 centre, 1 right. */
  pan: number;
  muted: boolean;
  soloed: boolean;
  /** In the order the sound passes them. An id never changes its type. */
  effects: readonly EffectConfig[];
}

export interface MixerConfig {
  master: { volume: number; effects: readonly EffectConfig[] };
  channels: readonly ChannelConfig[];
}

export const EMPTY_MIXER: MixerConfig = { master: { volume: 1, effects: [] }, channels: [] };

/** The channels that are heard. Mute wins over solo; a solo silences every channel that isn't soloed. */
export function audibleChannels(channels: readonly Pick<ChannelConfig, 'id' | 'muted' | 'soloed'>[]): ReadonlySet<string> {
  const anySolo = channels.some((c) => c.soloed);
  return new Set(channels.filter((c) => !c.muted && (!anySolo || c.soloed)).map((c) => c.id));
}
