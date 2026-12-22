import { holdNote, type EnsembleSettings } from './ensemble';
import { pluckString, type StringSettings } from './string';
import { strike, strikePiano, type PianoSettings, type StruckSettings } from './struck';

/**
 * Tones worked out ahead of time by imitating how the real thing makes sound:
 * a string that is plucked, a bar that is hit, singers holding a vowel. None of
 * them is a recording.
 *
 * Projects refer to a tone by its id. Changing one changes every project that
 * uses it, so add a new one instead.
 */

type Model =
  | ({ model: 'string' } & StringSettings)
  | ({ model: 'struck' } & StruckSettings)
  | ({ model: 'piano' } & PianoSettings)
  | ({ model: 'held' } & EnsembleSettings);

const SOFT_KNOCK = { level: 0.12, cutoff: 900, seconds: 0.008 };
const HARD_KNOCK = { level: 0.16, cutoff: 5000, seconds: 0.004 };

const TONES = {
  // ── Pianos ──
  grand: { model: 'piano', brightness: 0.6, detune: 0.9, thump: 0.35, decay: 14 },
  soft: { model: 'piano', brightness: 0.12, detune: 0.7, thump: 0.7, decay: 11 },
  bright: { model: 'piano', brightness: 1, detune: 0.8, thump: 0.3, decay: 12 },
  upright: { model: 'piano', brightness: 0.5, detune: 9, thump: 0.6, decay: 8 },

  // ── Strings that are plucked ──
  nylon: { model: 'string', brightness: 0.42, decay: 5, pick: 0.27, body: 0.9 },
  steel: { model: 'string', brightness: 0.8, decay: 8, pick: 0.16, body: 0.6 },
  clean: { model: 'string', brightness: 0.68, decay: 9, pick: 0.22, body: 0 },
  muted: { model: 'string', brightness: 0.35, decay: 0.6, pick: 0.12, body: 0.25 },
  harp: { model: 'string', brightness: 0.5, decay: 7, pick: 0.42, body: 0.35 },
  bass: { model: 'string', brightness: 0.45, decay: 4.5, pick: 0.2, body: 0.15 },
  pickedBass: { model: 'string', brightness: 0.85, decay: 4.5, pick: 0.09, body: 0 },
  doubleBass: { model: 'string', brightness: 0.22, decay: 1.7, pick: 0.33, body: 1 },
  pizzicato: { model: 'string', brightness: 0.36, decay: 0.55, pick: 0.3, body: 1 },
  koto: { model: 'string', brightness: 0.78, decay: 4, pick: 0.07, body: 0.45 },
  sitar: { model: 'string', brightness: 0.9, decay: 7, pick: 0.06, body: 0.3, buzz: 0.85 },
  harpsichord: { model: 'string', brightness: 0.97, decay: 5, pick: 0.11, body: 0.3 },
  banjo: { model: 'string', brightness: 0.88, decay: 1.4, pick: 0.08, body: 0.2 },

  // ── Bars, bells and other things that are hit ──
  marimba: { model: 'struck', partials: [[1, 1, 1.6], [3.93, 0.28, 0.35], [9.6, 0.09, 0.12]], knock: SOFT_KNOCK },
  xylophone: { model: 'struck', partials: [[1, 1, 0.6], [3, 0.5, 0.35], [6.1, 0.25, 0.18], [10.2, 0.1, 0.08]], knock: HARD_KNOCK },
  vibraphone: { model: 'struck', partials: [[1, 1, 6], [4, 0.22, 2], [10, 0.06, 0.7]], knock: SOFT_KNOCK },
  glockenspiel: { model: 'struck', partials: [[1, 1, 6], [2.76, 0.45, 2], [5.4, 0.25, 1], [8.93, 0.1, 0.5]], knock: HARD_KNOCK },
  tubularBells: {
    model: 'struck',
    // The note that is heard is an octave below the second of these.
    partials: [[0.5, 0.25, 6], [1, 0.8, 7], [1.51, 0.7, 6], [2.01, 0.9, 5], [2.74, 0.5, 3.5], [3.76, 0.35, 2.5], [4.9, 0.2, 1.6], [6.3, 0.12, 1]],
    knock: HARD_KNOCK,
    beating: 0.5,
  },
  celesta: { model: 'struck', partials: [[1, 1, 4.5], [2, 0.1, 1.5], [3.98, 0.24, 1], [9.2, 0.05, 0.3]], knock: { ...SOFT_KNOCK, level: 0.08 } },
  musicBox: { model: 'struck', partials: [[1, 1, 4.2], [2.01, 0.2, 2], [5.95, 0.32, 1.1], [6.3, 0.1, 0.5], [14.1, 0.06, 0.2]], knock: { ...HARD_KNOCK, level: 0.1 }, beating: 0.7 },
  kalimba: { model: 'struck', partials: [[1, 1, 1.8], [2, 0.12, 0.7], [5.4, 0.3, 0.25], [6.2, 0.12, 0.2], [12.3, 0.05, 0.08]], knock: { level: 0.2, cutoff: 1600, seconds: 0.005 } },
  steelDrum: { model: 'struck', partials: [[1, 1, 1.5], [2, 0.75, 1.1], [3.01, 0.32, 0.7], [4.03, 0.28, 0.5], [5.9, 0.12, 0.3], [8.1, 0.07, 0.2]], knock: { ...SOFT_KNOCK, level: 0.18 }, beating: 1.6 },
  glass: { model: 'struck', partials: [[1, 1, 5], [2.32, 0.5, 3], [4.25, 0.3, 1.8], [6.63, 0.16, 1], [9.38, 0.1, 0.6]], knock: { level: 0.05, cutoff: 7000, seconds: 0.003 }, beating: 0.9 },
  bowl: { model: 'struck', partials: [[1, 1, 7], [2.71, 0.55, 6], [5.12, 0.3, 4], [8.1, 0.12, 2]], knock: SOFT_KNOCK, beating: 1.3 },
  gong: { model: 'struck', partials: [[1, 1, 4], [1.52, 0.55, 3], [2.03, 0.6, 3], [2.58, 0.45, 2.2], [3.44, 0.35, 1.8], [4.62, 0.25, 1.2], [5.87, 0.15, 0.8]], knock: SOFT_KNOCK, beating: 2.1 },

  // ── Held notes: groups ──
  strings: { model: 'held', players: 9, spread: 9, vibrato: 7, tilt: 0.95, floor: 0.35, formants: [[320, 0.7, 180], [750, 0.6, 300], [1400, 0.4, 500], [3000, 0.35, 900]] },
  warmStrings: { model: 'held', players: 9, spread: 8, vibrato: 6, tilt: 1.35, floor: 0.35, formants: [[260, 0.9, 200], [600, 0.6, 300]] },
  choirAh: { model: 'held', players: 9, spread: 11, vibrato: 13, tilt: 0.75, floor: 0.02, formants: [[760, 1, 120], [1180, 0.55, 130], [2750, 0.22, 200], [3500, 0.12, 250]], breath: [0.02, 2600] },
  choirOoh: { model: 'held', players: 9, spread: 10, vibrato: 11, tilt: 1, floor: 0.015, formants: [[340, 1, 110], [720, 0.35, 120], [2600, 0.04, 200]], breath: [0.012, 1800] },
  brass: { model: 'held', players: 5, spread: 7, vibrato: 4, tilt: 0.55, floor: 0.12, formants: [[600, 1, 450], [1300, 0.8, 600], [2400, 0.35, 900]] },

  // ── Held notes: one player ──
  violin: { model: 'held', players: 1, spread: 5, vibrato: 16, tilt: 0.85, floor: 0.2, formants: [[290, 0.6, 120], [480, 0.7, 150], [1100, 0.45, 300], [2700, 0.55, 700]], breath: [0.02, 4200] },
  cello: { model: 'held', players: 1, spread: 5, vibrato: 12, tilt: 0.95, floor: 0.25, formants: [[180, 0.8, 90], [400, 0.7, 150], [900, 0.4, 300], [2100, 0.3, 600]], breath: [0.02, 2600] },
  flute: { model: 'held', players: 1, spread: 3, vibrato: 7, tilt: 1.9, floor: 0.4, formants: [[700, 0.7, 500]], breath: [0.09, 3200] },
  panFlute: { model: 'held', players: 1, spread: 3, vibrato: 5, tilt: 2.2, odd: 0.7, floor: 0.4, formants: [[800, 0.6, 500]], breath: [0.3, 1900] },
  clarinet: { model: 'held', players: 1, spread: 2, vibrato: 2, tilt: 0.95, odd: 0.88, floor: 0.35, formants: [[1500, 0.5, 700]], breath: [0.012, 3000] },
  oboe: { model: 'held', players: 1, spread: 2, vibrato: 8, tilt: 0.5, floor: 0.06, formants: [[1050, 1, 300], [2900, 0.45, 500]], breath: [0.012, 4000] },
  sax: { model: 'held', players: 1, spread: 4, vibrato: 10, tilt: 0.7, floor: 0.15, formants: [[520, 1, 220], [1150, 0.6, 350], [2500, 0.35, 700]], breath: [0.05, 3000] },
  trumpet: { model: 'held', players: 1, spread: 3, vibrato: 6, tilt: 0.35, floor: 0.08, formants: [[1200, 1, 700], [2500, 0.4, 800]], breath: [0.01, 5000] },
  accordion: { model: 'held', players: 3, spread: 9, vibrato: 0, tilt: 0.7, floor: 0.2, formants: [[900, 0.7, 500], [2200, 0.5, 700]] },
  harmonica: { model: 'held', players: 2, spread: 5, vibrato: 9, tilt: 0.6, floor: 0.12, formants: [[1600, 0.9, 500], [3200, 0.5, 700]], breath: [0.05, 3500] },
  voice: { model: 'held', players: 1, spread: 5, vibrato: 18, tilt: 0.8, floor: 0.015, formants: [[620, 1, 90], [1150, 0.5, 110], [2700, 0.25, 180], [3400, 0.15, 220]], breath: [0.03, 3000] },
} as const satisfies Record<string, Model>;

export type ToneId = keyof typeof TONES;

export const TONE_IDS = Object.keys(TONES) as ToneId[];

export interface RenderedTone {
  /** One, or left and right. */
  channels: readonly Float32Array<ArrayBuffer>[];
  /** It can be held for as long as wanted. */
  loops: boolean;
}

export function renderTone(id: ToneId, frequency: number, sampleRate: number): RenderedTone {
  const tone: Model = TONES[id];
  if (tone.model === 'held') {
    const sides = holdNote(tone, frequency, sampleRate);
    return { channels: tone.players === 1 ? [sides[0]] : sides, loops: true };
  }
  const render = { string: pluckString, struck: strike, piano: strikePiano }[tone.model] as (t: Model, f: number, r: number) => Float32Array<ArrayBuffer>;
  const sound = render(tone, frequency, sampleRate);
  // Every note as loud as the next, whatever the model made of it.
  const loudest = sound.reduce((max, s) => Math.max(max, Math.abs(s)), 1e-6);
  return { channels: [sound.map((s) => (s * 0.8) / loudest)], loops: false };
}
