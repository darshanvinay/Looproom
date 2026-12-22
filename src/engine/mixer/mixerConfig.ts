import type { EffectConfig } from './effects/effectConfig';

/**
 * The mixer as the engine needs it: plain data and pure functions, no Web
 * Audio. Names and colours are the app's business and are ignored here.
 */

/** Stands for the Master wherever a channel id is expected. No channel may use it. */
export const MASTER_ID = 'master';

/** About +6 dB. */
export const MAX_CHANNEL_VOLUME = 2;

/** A channel that others can send some of their sound to, for effects they share. It feeds only the Master. */
export interface SendConfig {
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

export interface SendAmount {
  /** Of the send channel. */
  id: string;
  /** Linear, above 0 up to 1. */
  amount: number;
}

export interface ChannelConfig extends SendConfig {
  /** The send channels it feeds, besides the Master. */
  sends: readonly SendAmount[];
}

/**
 * Channels feed sends and the Master, and sends feed only the Master, so there
 * is no way to describe a loop.
 */
export interface MixerConfig {
  master: { volume: number; effects: readonly EffectConfig[] };
  channels: readonly ChannelConfig[];
  /** Ids are unique among channels and sends together. */
  sends: readonly SendConfig[];
}

export const EMPTY_MIXER: MixerConfig = { master: { volume: 1, effects: [] }, channels: [], sends: [] };

export interface OpenPaths {
  /** Channels and sends whose sound goes on to the Master. */
  toMaster: ReadonlySet<string>;
  /** Whether what a channel sends to a send channel goes through. */
  toSend: (channelId: string, sendId: string) => boolean;
}

/**
 * Which connections carry sound. Mute wins over solo, and closes everything a
 * channel feeds. With a solo somewhere:
 *
 * - A soloed channel is heard, along with what it sends, but not what others
 *   send to the same place.
 * - A soloed send is heard with everything that is sent to it, but not the
 *   channels themselves.
 */
export function openPaths({ channels, sends }: Pick<MixerConfig, 'channels' | 'sends'>): OpenPaths {
  const anySolo = [...channels, ...sends].some((c) => c.soloed);
  const channelById = new Map(channels.map((c) => [c.id, c]));
  const soloedSends = new Set(sends.filter((s) => s.soloed).map((s) => s.id));
  const fedBySolo = new Set(channels.filter((c) => c.soloed && !c.muted).flatMap((c) => c.sends.map((s) => s.id)));
  return {
    toMaster: new Set([
      ...channels.filter((c) => !c.muted && (!anySolo || c.soloed)).map((c) => c.id),
      ...sends.filter((s) => !s.muted && (!anySolo || s.soloed || fedBySolo.has(s.id))).map((s) => s.id),
    ]),
    toSend: (channelId, sendId) => {
      const channel = channelById.get(channelId);
      return channel !== undefined && !channel.muted && (!anySolo || channel.soloed || soloedSends.has(sendId));
    },
  };
}

/** The channels that can be heard in some way, if only through a send. */
export function heardChannels(mixer: Pick<MixerConfig, 'channels' | 'sends'>): ReadonlySet<string> {
  const { toMaster, toSend } = openPaths(mixer);
  const heard = mixer.channels.filter(({ id, sends }) => toMaster.has(id) || sends.some((s) => toMaster.has(s.id) && toSend(id, s.id)));
  return new Set(heard.map((c) => c.id));
}
