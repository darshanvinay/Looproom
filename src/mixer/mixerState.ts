import { MASTER_ID, MAX_CHANNEL_VOLUME, type ChannelConfig, type InstrumentId, type MixerConfig, type TrackSource } from '../engine';

/**
 * Everything the mixer edits, as plain data. Pure reducer: no React, no Web
 * Audio. Tracks and melodies name the channel they play through; drum sounds
 * have no place of their own to keep that, so it is here.
 */

export const CHANNEL_COLORS = {
  orange: '#e8925c',
  yellow: '#f5ce55',
  green: '#86c26b',
  teal: '#5cc2b0',
  blue: '#6fb3d9',
  purple: '#a792e0',
  pink: '#e08cbb',
  red: '#e0706b',
  gray: '#9aa7af',
} as const;
export type ChannelColor = keyof typeof CHANNEL_COLORS;
export const COLOR_NAMES = Object.keys(CHANNEL_COLORS) as readonly ChannelColor[];

export interface MixerChannel extends ChannelConfig {
  name: string;
  color: ChannelColor;
}

export interface MixerState extends MixerConfig {
  channels: readonly MixerChannel[];
  /** Drum sounds with a channel of their own. The others go where the drum track goes. */
  drumRoutes: Readonly<Record<InstrumentId, string>>;
}

export type ChannelChange = Partial<Omit<MixerChannel, 'id'>>;

export type MixerAction =
  | { type: 'setMasterVolume'; volume: number }
  | { type: 'setChannel'; id: string; change: ChannelChange }
  | { type: 'addChannel'; id: string; name?: string; color?: ChannelColor }
  /** What played through it goes to the Master, or back to its track's channel. */
  | { type: 'removeChannel'; id: string };

/** One for every track there can be, and as many again. */
export const MAX_CHANNELS = 64;
export const MAX_NAME_LENGTH = 40;

/** The channel a track gets when it is added. */
export const channelIdOf = (trackId: string) => `channel-${trackId}`;
export const colorOf = (source: TrackSource): ChannelColor => (source === 'drums' ? 'orange' : 'green');

export function createChannel(id: string, name: string, color: ChannelColor): MixerChannel {
  return { id, name, color, volume: 1, pan: 0, muted: false, soloed: false };
}

export function createMixer(tracks: readonly { name: string; source: TrackSource; channelId: string }[]): MixerState {
  return {
    master: { volume: 1 },
    channels: tracks.map((t) => createChannel(t.channelId, t.name, colorOf(t.source))),
    drumRoutes: {},
  };
}

let idCounter = 0;
/** Fresh channel id. Generated outside the reducer so it stays pure. */
export function newChannelId(): string {
  idCounter += 1;
  return `channel-${Date.now().toString(36)}-${idCounter}`;
}

export const channelExists = ({ channels }: MixerState, id: string) => id === MASTER_ID || channels.some((c) => c.id === id);

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function mixerReducer(state: MixerState, action: MixerAction): MixerState {
  switch (action.type) {
    case 'setMasterVolume':
      if (!Number.isFinite(action.volume)) return state;
      return { ...state, master: { ...state.master, volume: clamp(action.volume, 0, MAX_CHANNEL_VOLUME) } };
    case 'setChannel': {
      const change = cleaned(action.change);
      return { ...state, channels: state.channels.map((c) => (c.id === action.id ? { ...c, ...change } : c)) };
    }
    case 'addChannel': {
      const { id, name = nextName(state), color = COLOR_NAMES[state.channels.length % COLOR_NAMES.length]! } = action;
      if (state.channels.length >= MAX_CHANNELS || channelExists(state, id)) return state;
      return { ...state, channels: [...state.channels, createChannel(id, name, color)] };
    }
    case 'removeChannel':
      if (!state.channels.some((c) => c.id === action.id)) return state;
      return {
        ...state,
        channels: state.channels.filter((c) => c.id !== action.id),
        drumRoutes: Object.fromEntries(Object.entries(state.drumRoutes).filter(([, id]) => id !== action.id)),
      };
  }
}

/** Only values a channel can have. */
function cleaned({ name, volume, pan, ...rest }: ChannelChange): ChannelChange {
  const change: ChannelChange = { ...rest };
  const trimmed = name?.trim().slice(0, MAX_NAME_LENGTH);
  if (trimmed) change.name = trimmed;
  if (volume !== undefined && Number.isFinite(volume)) change.volume = clamp(volume, 0, MAX_CHANNEL_VOLUME);
  if (pan !== undefined && Number.isFinite(pan)) change.pan = clamp(pan, -1, 1);
  return change;
}

function nextName({ channels }: MixerState): string {
  const names = new Set(channels.map((c) => c.name));
  let n = 1;
  while (names.has(`Channel ${n}`)) n += 1;
  return `Channel ${n}`;
}
