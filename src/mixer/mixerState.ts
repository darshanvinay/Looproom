import {
  MASTER_ID,
  MAX_CHANNEL_VOLUME,
  createEffectConfig,
  withSettings,
  type EffectConfig,
  type EffectType,
  type ChannelConfig,
  type InstrumentId,
  type MixerConfig,
  type SendAmount,
  type SendConfig,
  type TrackSource,
} from '../engine';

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

interface Labels {
  name: string;
  color: ChannelColor;
}
export type MixerChannel = ChannelConfig & Labels;
/** A channel others send sound to. */
export type MixerSend = SendConfig & Labels;

export interface MixerState extends MixerConfig {
  channels: readonly MixerChannel[];
  sends: readonly MixerSend[];
  /** Drum sounds with a channel of their own. The others go where the drum track goes. */
  drumRoutes: Readonly<Record<InstrumentId, string>>;
}

export type ChannelChange = Partial<Omit<MixerSend, 'id' | 'effects'>>;

export type MixerAction =
  | { type: 'setMasterVolume'; volume: number }
  /** Of a channel or a send. */
  | { type: 'setChannel'; id: string; change: ChannelChange }
  | { type: 'addChannel'; id: string; name?: string; color?: ChannelColor }
  /** What played through it goes to the Master, or back to its track's channel. */
  | { type: 'removeChannel'; id: string }
  /** Starts with an effect, since a send without one only makes its channels louder. */
  | { type: 'addSend'; id: string; name: string; color?: ChannelColor; effect: { id: string; type: EffectType } }
  | { type: 'removeSend'; id: string }
  /** How much of a channel goes to a send, 0 to 1. */
  | { type: 'setSendAmount'; channelId: string; sendId: string; amount: number }
  /** `channelId` can also be a send or MASTER_ID in all of these. */
  | { type: 'addEffect'; channelId: string; id: string; effect: EffectType }
  | { type: 'removeEffect'; channelId: string; id: string }
  /** `to` is its place among the others, from 0. */
  | { type: 'moveEffect'; channelId: string; id: string; to: number }
  | { type: 'setEffectEnabled'; channelId: string; id: string; enabled: boolean }
  | { type: 'setEffect'; channelId: string; id: string; settings: Readonly<Record<string, number | string>> };

/** One for every track there can be, and as many again. */
export const MAX_CHANNELS = 64;
export const MAX_SENDS = 4;
export const MAX_EFFECTS = 8;
export const MAX_NAME_LENGTH = 40;

/** The channel a track gets when it is added. */
export const channelIdOf = (trackId: string) => `channel-${trackId}`;
export const colorOf = (source: TrackSource): ChannelColor => (source === 'drums' ? 'orange' : 'green');

export function createChannel(id: string, name: string, color: ChannelColor): MixerChannel {
  return { id, name, color, volume: 1, pan: 0, muted: false, soloed: false, effects: [], sends: [] };
}

export function createMixer(tracks: readonly { name: string; source: TrackSource; channelId: string }[]): MixerState {
  return {
    master: { volume: 1, effects: [] },
    channels: tracks.map((t) => createChannel(t.channelId, t.name, colorOf(t.source))),
    sends: [],
    drumRoutes: {},
  };
}

let idCounter = 0;
/** Fresh channel id. Generated outside the reducer so it stays pure. */
export function newChannelId(): string {
  idCounter += 1;
  return `channel-${Date.now().toString(36)}-${idCounter}`;
}

let sendCounter = 0;
/** Fresh send id. */
export function newSendId(): string {
  sendCounter += 1;
  return `send-${Date.now().toString(36)}-${sendCounter}`;
}

let effectCounter = 0;
/** Fresh effect id. */
export function newEffectId(): string {
  effectCounter += 1;
  return `effect-${Date.now().toString(36)}-${effectCounter}`;
}

/** The effects of a channel, a send or the Master. */
export const effectsOf = ({ master, channels, sends }: MixerState, channelId: string): readonly EffectConfig[] =>
  (channelId === MASTER_ID ? master : [...channels, ...sends].find((c) => c.id === channelId))?.effects ?? [];

const idTaken = ({ channels, sends }: MixerState, id: string) => id === MASTER_ID || [...channels, ...sends].some((c) => c.id === id);

/** Whether something can play through it. Send channels only get sound from other channels. */
export const channelExists = ({ channels }: MixerState, id: string) => id === MASTER_ID || channels.some((c) => c.id === id);

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function mixerReducer(state: MixerState, action: MixerAction): MixerState {
  switch (action.type) {
    case 'setMasterVolume':
      if (!Number.isFinite(action.volume)) return state;
      return { ...state, master: { ...state.master, volume: clamp(action.volume, 0, MAX_CHANNEL_VOLUME) } };
    case 'setChannel': {
      const change = cleaned(action.change);
      return editById(state, action.id, (c) => ({ ...c, ...change }));
    }
    case 'addChannel': {
      const { id, name = nextName(state), color = COLOR_NAMES[state.channels.length % COLOR_NAMES.length]! } = action;
      if (state.channels.length >= MAX_CHANNELS || idTaken(state, id)) return state;
      return { ...state, channels: [...state.channels, createChannel(id, name, color)] };
    }
    case 'removeChannel':
      if (!state.channels.some((c) => c.id === action.id)) return state;
      return {
        ...state,
        channels: state.channels.filter((c) => c.id !== action.id),
        drumRoutes: Object.fromEntries(Object.entries(state.drumRoutes).filter(([, id]) => id !== action.id)),
      };
    case 'addSend': {
      const { id, name, color = COLOR_NAMES[(state.sends.length + 4) % COLOR_NAMES.length]!, effect } = action;
      if (state.sends.length >= MAX_SENDS || idTaken(state, id)) return state;
      const { sends: _, ...channel } = createChannel(id, freeName(state, name), color);
      return { ...state, sends: [...state.sends, { ...channel, effects: [onlyEffect(createEffectConfig(effect.id, effect.type))] }] };
    }
    case 'removeSend':
      if (!state.sends.some((s) => s.id === action.id)) return state;
      return {
        ...state,
        sends: state.sends.filter((s) => s.id !== action.id),
        channels: state.channels.map((c) => (c.sends.some((s) => s.id === action.id) ? { ...c, sends: c.sends.filter((s) => s.id !== action.id) } : c)),
      };
    case 'setSendAmount': {
      const { channelId, sendId } = action;
      if (!Number.isFinite(action.amount) || !state.sends.some((s) => s.id === sendId)) return state;
      const amount = clamp(action.amount, 0, 1);
      return { ...state, channels: state.channels.map((c) => (c.id === channelId ? { ...c, sends: withAmount(c.sends, sendId, amount) } : c)) };
    }
    case 'addEffect': {
      const effect = createEffectConfig(action.id, action.effect);
      const onSend = state.sends.some((s) => s.id === action.channelId);
      return editEffects(state, action.channelId, (effects) =>
        effects.length >= MAX_EFFECTS || effects.some((e) => e.id === action.id) ? effects : [...effects, onSend ? onlyEffect(effect) : effect],
      );
    }
    case 'removeEffect':
      return editEffects(state, action.channelId, (effects) => effects.filter((e) => e.id !== action.id));
    case 'moveEffect':
      return editEffects(state, action.channelId, (effects) => {
        const moved = effects.find((e) => e.id === action.id);
        if (!moved) return effects;
        const others = effects.filter((e) => e !== moved);
        const to = clamp(Math.round(action.to), 0, others.length);
        return [...others.slice(0, to), moved, ...others.slice(to)];
      });
    case 'setEffectEnabled':
      return editEffects(state, action.channelId, (effects) =>
        effects.map((e) => (e.id === action.id ? { ...e, enabled: action.enabled } : e)),
      );
    case 'setEffect':
      return editEffects(state, action.channelId, (effects) =>
        effects.map((e) => (e.id === action.id ? withSettings(e, action.settings) : e)),
      );
  }
}

function editEffects(state: MixerState, channelId: string, edit: (effects: readonly EffectConfig[]) => readonly EffectConfig[]): MixerState {
  if (!idTaken(state, channelId)) return state;
  const before = effectsOf(state, channelId);
  const effects = edit(before);
  // Same effects in the same places: nothing to undo, and nothing for the engine to do.
  if (effects.length === before.length && effects.every((e, i) => e === before[i])) return state;
  if (channelId === MASTER_ID) return { ...state, master: { ...state.master, effects } };
  return editById(state, channelId, (c) => ({ ...c, effects }));
}

/** Change a channel or a send, whichever has the id. */
function editById(state: MixerState, id: string, edit: <C extends MixerSend>(channel: C) => C): MixerState {
  const apply = <C extends MixerSend>(items: readonly C[]) => (items.some((c) => c.id === id) ? items.map((c) => (c.id === id ? edit(c) : c)) : items);
  return { ...state, channels: apply(state.channels), sends: apply(state.sends) };
}

/** On a send, the sound itself is left out: it already goes from its channel to the Master. */
function onlyEffect(effect: EffectConfig): EffectConfig {
  return effect.type === 'delay' || effect.type === 'reverb' ? withSettings(effect, { mix: 1 }) : effect;
}

/** Nothing sent is the same as not being connected. */
function withAmount(sends: readonly SendAmount[], id: string, amount: number): readonly SendAmount[] {
  if (amount === 0) return sends.filter((s) => s.id !== id);
  return sends.some((s) => s.id === id) ? sends.map((s) => (s.id === id ? { id, amount } : s)) : [...sends, { id, amount }];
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

/** `name`, with a number if a send has it already. */
function freeName({ sends }: MixerState, name: string): string {
  const names = new Set(sends.map((s) => s.name));
  let free = name;
  for (let n = 2; names.has(free); n += 1) free = `${name} ${n}`;
  return free;
}

function nextName({ channels }: MixerState): string {
  const names = new Set(channels.map((c) => c.name));
  let n = 1;
  while (names.has(`Channel ${n}`)) n += 1;
  return `Channel ${n}`;
}
