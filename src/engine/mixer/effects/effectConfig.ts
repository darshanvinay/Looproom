/**
 * Every effect there is and the settings it has, as plain data. Checking saved
 * projects, keeping values in range and drawing knobs all read this table, so
 * a setting is described in one place. No Web Audio here.
 */

export interface NumberParam {
  min: number;
  max: number;
  initial: number;
  /** How it should feel on a knob. Pitch and time are even on a logarithmic scale. */
  scale: 'linear' | 'log';
}

export interface ChoiceParam {
  options: readonly string[];
  initial: string;
}

const linear = (min: number, max: number, initial: number) => ({ min, max, initial, scale: 'linear' }) as const;
const log = (min: number, max: number, initial: number) => ({ min, max, initial, scale: 'log' }) as const;

export const LOWEST_FREQUENCY = 20;
export const HIGHEST_FREQUENCY = 20000;
const frequency = (initial: number) => log(LOWEST_FREQUENCY, HIGHEST_FREQUENCY, initial);
const eqGain = linear(-18, 18, 0);
const eqWidth = log(0.3, 12, 1);

export const EFFECTS = {
  /** Gains are in dB. A cut at the end of its range is off. */
  eq: {
    lowCut: frequency(LOWEST_FREQUENCY),
    lowFrequency: frequency(100),
    lowGain: eqGain,
    mid1Frequency: frequency(300),
    mid1Gain: eqGain,
    mid1Q: eqWidth,
    mid2Frequency: frequency(1000),
    mid2Gain: eqGain,
    mid2Q: eqWidth,
    mid3Frequency: frequency(3500),
    mid3Gain: eqGain,
    mid3Q: eqWidth,
    highFrequency: frequency(10000),
    highGain: eqGain,
    highCut: frequency(HIGHEST_FREQUENCY),
  },
  /** Threshold, knee and output are in dB, times in seconds. */
  compressor: {
    threshold: linear(-60, 0, -18),
    ratio: log(1, 20, 3),
    output: linear(-12, 24, 0),
    attack: log(0.0005, 0.2, 0.01),
    release: log(0.02, 1.5, 0.15),
    knee: linear(0, 30, 6),
  },
  /** Drive and output are in dB. Tone at the top of its range is off. */
  distortion: {
    drive: linear(0, 36, 12),
    mix: linear(0, 1, 1),
    shape: { options: ['soft', 'tape', 'hard'], initial: 'soft' },
    tone: log(500, HIGHEST_FREQUENCY, HIGHEST_FREQUENCY),
    output: linear(-24, 12, 0),
  },
  /** `time` is a note length, or `free` to use `freeTime`, in seconds. */
  delay: {
    time: {
      options: ['1/32', '1/16', '1/8T', '1/16D', '1/8', '1/4T', '1/8D', '1/4', '1/4D', '1/2', 'free'],
      initial: '1/8D',
    },
    feedback: linear(0, 0.95, 0.4),
    mix: linear(0, 1, 0.25),
    freeTime: log(0.01, 2, 0.3),
    pingPong: { options: ['off', 'on'], initial: 'off' },
    lowCut: log(LOWEST_FREQUENCY, 2000, 150),
    highCut: log(500, HIGHEST_FREQUENCY, 6000),
  },
  /** Decay and pre-delay are in seconds. */
  reverb: {
    size: linear(0, 1, 0.5),
    decay: log(0.2, 6, 1.8),
    mix: linear(0, 1, 0.25),
    preDelay: linear(0, 0.2, 0.02),
    damping: linear(0, 1, 0.5),
    lowCut: log(LOWEST_FREQUENCY, 1000, 150),
  },
} as const satisfies Record<string, Record<string, NumberParam | ChoiceParam>>;

export type EffectType = keyof typeof EFFECTS;
export const EFFECT_TYPES = Object.keys(EFFECTS) as readonly EffectType[];

type SettingsFrom<Params> = {
  readonly [Name in keyof Params]: Params[Name] extends { options: readonly (infer Option)[] } ? Option : number;
};
export type EffectSettings<Type extends EffectType = EffectType> = SettingsFrom<(typeof EFFECTS)[Type]>;

export type EffectConfig = {
  [Type in EffectType]: { id: string; type: Type; enabled: boolean; settings: EffectSettings<Type> };
}[EffectType];

export const paramsOf = (type: EffectType) => EFFECTS[type] as Readonly<Record<string, NumberParam | ChoiceParam>>;

export function createEffectConfig(id: string, type: EffectType): EffectConfig {
  const settings = Object.fromEntries(Object.entries(paramsOf(type)).map(([name, param]) => [name, param.initial]));
  return { id, type, enabled: true, settings } as unknown as EffectConfig;
}

/** Whether a setting can have this value. */
export function isValidSetting(param: NumberParam | ChoiceParam, value: unknown): value is number | string {
  if ('options' in param) return typeof value === 'string' && param.options.includes(value);
  return typeof value === 'number' && value >= param.min && value <= param.max;
}

/** The effect with some settings changed. Numbers are kept in range; anything else that doesn't fit is ignored. */
export function withSettings(effect: EffectConfig, change: Readonly<Record<string, number | string>>): EffectConfig {
  const settings: Record<string, number | string> = { ...effect.settings };
  for (const [name, param] of Object.entries(paramsOf(effect.type))) {
    const value = change[name];
    const next = typeof value === 'number' && 'min' in param ? Math.min(param.max, Math.max(param.min, value)) : value;
    if (isValidSetting(param, next)) settings[name] = next;
  }
  return { ...effect, settings } as unknown as EffectConfig;
}
