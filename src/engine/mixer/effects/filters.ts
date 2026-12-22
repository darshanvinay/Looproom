import { HIGHEST_FREQUENCY, LOWEST_FREQUENCY, type EffectSettings } from './effectConfig';

/**
 * What filters do to each frequency, as pure functions. The audio itself is
 * filtered by the browser; this is the same maths, for drawing the EQ's curve.
 */

export interface FilterSettings {
  type: 'highpass' | 'lowpass' | 'lowshelf' | 'highshelf' | 'peaking';
  frequency: number;
  /** In dB. Cuts have none. */
  gain: number;
  /** Width of a bell. Shelves have none; for cuts the browser wants dB. */
  Q: number;
}

/** As flat as a cut can be up to its frequency: 1/√2, in dB. */
const FLAT_CUT_Q = 20 * Math.log10(Math.SQRT1_2);

/** Lets everything through untouched. Used for a cut that is off, so the chain of nodes never has to change. */
const THROUGH: FilterSettings = { type: 'peaking', frequency: 1000, gain: 0, Q: 1 };

export const lowCut = (frequency: number): FilterSettings =>
  frequency <= LOWEST_FREQUENCY ? THROUGH : { type: 'highpass', frequency, gain: 0, Q: FLAT_CUT_Q };
export const highCut = (frequency: number): FilterSettings =>
  frequency >= HIGHEST_FREQUENCY ? THROUGH : { type: 'lowpass', frequency, gain: 0, Q: FLAT_CUT_Q };

/** The EQ's filters, in the order the sound passes them. Always the same number. */
export function eqFilters(s: EffectSettings<'eq'>): readonly FilterSettings[] {
  return [
    lowCut(s.lowCut),
    { type: 'lowshelf', frequency: s.lowFrequency, gain: s.lowGain, Q: 1 },
    { type: 'peaking', frequency: s.mid1Frequency, gain: s.mid1Gain, Q: s.mid1Q },
    { type: 'peaking', frequency: s.mid2Frequency, gain: s.mid2Gain, Q: s.mid2Q },
    { type: 'peaking', frequency: s.mid3Frequency, gain: s.mid3Gain, Q: s.mid3Q },
    { type: 'highshelf', frequency: s.highFrequency, gain: s.highGain, Q: 1 },
    highCut(s.highCut),
  ];
}

/** Change in level at `frequency`, in dB, after all the filters. */
export function responseOf(filters: readonly FilterSettings[], frequency: number, sampleRate = 48000): number {
  return filters.reduce((total, filter) => total + filterResponse(filter, frequency, sampleRate), 0);
}

/** From the Web Audio specification's filter formulas. */
function filterResponse({ type, frequency, gain, Q }: FilterSettings, at: number, sampleRate: number): number {
  const w0 = (2 * Math.PI * frequency) / sampleRate;
  const [cos, sin] = [Math.cos(w0), Math.sin(w0)];
  const A = 10 ** (gain / 40);
  const bell = sin / (2 * Q);
  const cut = sin / (2 * 10 ** (Q / 20));
  const shelf = Math.sqrt(A) * sin * Math.SQRT2; // 2·√A·α, with the slope of 1 that shelves always have
  let b: readonly [number, number, number];
  let a: readonly [number, number, number];
  switch (type) {
    case 'peaking':
      b = [1 + bell * A, -2 * cos, 1 - bell * A];
      a = [1 + bell / A, -2 * cos, 1 - bell / A];
      break;
    case 'highpass':
      b = [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2];
      a = [1 + cut, -2 * cos, 1 - cut];
      break;
    case 'lowpass':
      b = [(1 - cos) / 2, 1 - cos, (1 - cos) / 2];
      a = [1 + cut, -2 * cos, 1 - cut];
      break;
    case 'lowshelf':
      b = [A * (A + 1 - (A - 1) * cos + shelf), 2 * A * (A - 1 - (A + 1) * cos), A * (A + 1 - (A - 1) * cos - shelf)];
      a = [A + 1 + (A - 1) * cos + shelf, -2 * (A - 1 + (A + 1) * cos), A + 1 + (A - 1) * cos - shelf];
      break;
    case 'highshelf':
      b = [A * (A + 1 + (A - 1) * cos + shelf), -2 * A * (A - 1 + (A + 1) * cos), A * (A + 1 + (A - 1) * cos - shelf)];
      a = [A + 1 - (A - 1) * cos + shelf, 2 * (A - 1 - (A + 1) * cos), A + 1 - (A - 1) * cos - shelf];
      break;
  }
  const w = (2 * Math.PI * at) / sampleRate;
  const power = ([c0, c1, c2]: readonly [number, number, number]) =>
    (c0 + c1 * Math.cos(w) + c2 * Math.cos(2 * w)) ** 2 + (c1 * Math.sin(w) + c2 * Math.sin(2 * w)) ** 2;
  return 10 * Math.log10(power(b) / power(a));
}
