import type { Envelope, OscillatorSettings, SynthSettings, ToneLayer } from './instrumentConfig';
import { PRESET_GAINS } from './presetGains';
import type { ToneId } from './tones/tones';

export const PRESET_GROUPS = [
  'Keys',
  'Organs',
  'Bells & mallets',
  'Guitars & plucked',
  'Bass',
  '808s',
  'Leads',
  'Plucks & stabs',
  'Pads',
  'Strings & voices',
  'Brass & winds',
  'World',
  'Textures',
] as const;
export type PresetGroup = (typeof PRESET_GROUPS)[number];

export interface SynthPreset {
  id: string;
  name: string;
  group: PresetGroup;
  settings: SynthSettings;
  /** What to play to show it off. */
  demo: { pitches: readonly number[]; seconds: number };
}

/** The sound every melody starts with. */
export const DEFAULT_PRESET: SynthPreset = {
  id: 'basic',
  name: 'Synth',
  group: 'Leads',
  settings: {
    oscillators: [{ waveform: 'sawtooth', transpose: 0, level: 1 }],
    envelope: { attack: 0.005, decay: 0.15, sustain: 0.6, release: 0.12 },
    brightness: 0,
    resonance: 0.7,
  },
  demo: { pitches: [60], seconds: 0.6 },
};

// ── Shorthand ────────────────────────────────────────────────────────

const env = (attack: number, decay: number, sustain: number, release: number): Envelope => ({ attack, decay, sustain, release });
type Osc = Partial<Omit<OscillatorSettings, 'waveform' | 'transpose' | 'level'>>;
const osc = (waveform: OscillatorSettings['waveform'], transpose = 0, level = 1, more: Osc = {}): OscillatorSettings => ({ waveform, transpose, level, ...more });
const fm = (ratio: number, depth: number, decay: number, sustain = 0) => ({ ratio, depth, decay, sustain });
const tone = (id: ToneId, transpose = 0, level = 1): ToneLayer => ({ id, transpose, level });

/** For tones that die away by themselves: the envelope only lets go. */
const struck = (release: number) => env(0.001, 1, 1, release);
/** For tones that are held. */
const held = (attack: number, release: number) => env(attack, 0.5, 1, release);
/** Lets a tone through as it is: its own overtones already have the right balance. */
const OPEN = { brightness: 2.6, resonance: 0.5 };

const DEMOS = {
  chord: { pitches: [60, 63, 67], seconds: 1.4 },
  longChord: { pitches: [55, 60, 63], seconds: 2.4 },
  note: { pitches: [60], seconds: 0.9 },
  high: { pitches: [72, 79], seconds: 1.2 },
  low: { pitches: [48], seconds: 0.9 },
  held: { pitches: [64], seconds: 1.8 },
} as const;

const make =
  (group: PresetGroup, demo: keyof typeof DEMOS) =>
  (id: string, name: string, settings: SynthSettings, own: keyof typeof DEMOS = demo): SynthPreset => {
    const gain = PRESET_GAINS[id];
    return { id, name, group, settings: gain === undefined ? settings : { ...settings, gain }, demo: DEMOS[own] };
  };

const keys = make('Keys', 'chord');
const organ = make('Organs', 'chord');
const bell = make('Bells & mallets', 'high');
const guitar = make('Guitars & plucked', 'chord');
const bass = make('Bass', 'low');
const sub = make('808s', 'note');
const lead = make('Leads', 'note');
const pluck = make('Plucks & stabs', 'chord');
const pad = make('Pads', 'longChord');
const voices = make('Strings & voices', 'longChord');
const wind = make('Brass & winds', 'held');
const world = make('World', 'note');
const texture = make('Textures', 'longChord');

/** One note at a time, sliding between notes that touch. */
const sliding = (glide: number) => ({ mono: { glide } });

/**
 * Every built-in instrument. All of them are worked out by the app; none is a
 * recording, or copied from another product.
 */
export const SYNTH_PRESETS: readonly SynthPreset[] = [
  // ── Keys ──
  keys('grand-piano', 'Grand Piano', { oscillators: [], tones: [tone('grand')], envelope: struck(0.3), ...OPEN, reverb: 0.14, room: 1.6 }),
  keys('felt-piano', 'Felt Piano', { oscillators: [], tones: [tone('soft')], noise: { level: 0.05, cutoff: 1800, decay: 0.05 }, envelope: struck(0.45), brightness: 1.2, resonance: 0.5, reverb: 0.28, room: 2.4 }),
  keys('bright-piano', 'Bright Piano', { oscillators: [], tones: [tone('bright')], envelope: struck(0.22), ...OPEN, reverb: 0.1, room: 1.2 }),
  keys('old-upright', 'Old Upright', { oscillators: [], tones: [tone('upright')], envelope: struck(0.25), brightness: 1.8, resonance: 0.5, reverb: 0.12, room: 0.9 }),
  keys('dream-piano', 'Dream Piano', {
    oscillators: [osc('sawtooth', 0, 0.16, { unison: 4, spread: 0.12 })],
    tones: [tone('soft', 0, 1), tone('warmStrings', 0, 0.35)],
    envelope: struck(1.2), brightness: 0.8, resonance: 0.5, chorus: 0.25, reverb: 0.5, room: 4,
  }),
  keys('tine-piano', 'Tine Electric Piano', {
    oscillators: [osc('sine', 0, 1, { fm: fm(1, 0.9, 0.9, 0.1) }), osc('sine', 0, 0.16, { decay: 0.7, fm: fm(14, 0.35, 0.25) })],
    envelope: env(0.002, 3, 0.05, 0.25), ...OPEN, lfo: { rate: 4.6, delay: 0, pitch: 0, brightness: 0, volume: 0.18 }, chorus: 0.3, reverb: 0.14,
  }),
  keys('reed-piano', 'Reed Electric Piano', {
    oscillators: [osc('sine', 0, 1, { fm: fm(1, 1.7, 1.3, 0.25) }), osc('triangle', 0, 0.25, { fm: fm(3, 0.8, 0.4) })],
    envelope: env(0.002, 2.2, 0.08, 0.14), brightness: 1.6, resonance: 0.7, drive: 0.22, lfo: { rate: 5.6, delay: 0, pitch: 0, brightness: 0, volume: 0.3 },
  }),
  keys('digital-keys', 'Digital Keys', {
    oscillators: [osc('sine', 0, 1, { fm: fm(1, 1.1, 1.4, 0.1) }), osc('sine', 0.05, 0.7, { fm: fm(14, 0.6, 0.5) })],
    envelope: env(0.002, 3.5, 0, 0.4), ...OPEN, chorus: 0.55, reverb: 0.25, room: 2.2,
  }),
  keys('funk-clav', 'Funk Clav', {
    oscillators: [osc('square', 0, 0.35)], tones: [tone('harpsichord', 0, 1)],
    envelope: env(0.001, 0.9, 0.25, 0.05), brightness: 1.2, resonance: 2, sweep: { octaves: 1.2, attack: 0.001, decay: 0.2, sustain: 0.2 }, drive: 0.15,
  }),
  keys('harpsichord', 'Harpsichord', { oscillators: [], tones: [tone('harpsichord'), tone('harpsichord', 12, 0.4)], envelope: struck(0.12), brightness: 3, resonance: 0.5, reverb: 0.18 }),
  keys('lofi-keys', 'Lo-fi Keys', {
    oscillators: [osc('sine', 0, 1, { fm: fm(1, 0.8, 1, 0.1) })], tones: [tone('soft', 0, 0.5)], noise: { level: 0.03, cutoff: 3000 },
    envelope: env(0.004, 2.4, 0.1, 0.3), brightness: -0.2, resonance: 0.7, lfo: { rate: 0.9, delay: 0, pitch: 9, brightness: 0, volume: 0.08 }, drive: 0.25, reverb: 0.15,
  }),
  keys('piano', 'Basic Piano-like Synth', {
    // A soft tone with a little of the next octaves, that rings and dies away while held.
    oscillators: [osc('triangle'), osc('sine', 12, 0.35), osc('sine', 24, 0.12)],
    envelope: env(0.002, 2.2, 0, 0.25), brightness: 0, resonance: 0.5,
  }),

  // ── Organs ──
  organ('drawbar-organ', 'Drawbar Organ', {
    oscillators: [osc('sine', -12, 0.8), osc('sine', 0, 1), osc('sine', 7.02, 0.6), osc('sine', 12, 0.45), osc('sine', 19.02, 0.25), osc('sine', 24, 0.2)],
    noise: { level: 0.12, cutoff: 2600, decay: 0.03 }, envelope: held(0.004, 0.06), ...OPEN, chorus: 0.45, drive: 0.12, lfo: { rate: 6.4, delay: 0.5, pitch: 7, brightness: 0, volume: 0.12 },
  }),
  organ('gospel-organ', 'Gospel Organ', {
    oscillators: [osc('sine', -12, 1), osc('sine', 0, 1), osc('sine', 12, 0.8), osc('sine', 19.02, 0.6), osc('sine', 24, 0.6), osc('sine', 28, 0.3), osc('sine', 36, 0.3)],
    noise: { level: 0.16, cutoff: 3200, decay: 0.03 }, envelope: held(0.003, 0.07), ...OPEN, chorus: 0.6, drive: 0.35, lfo: { rate: 6.8, delay: 0, pitch: 10, brightness: 0, volume: 0.2 }, reverb: 0.15,
  }),
  organ('church-organ', 'Church Organ', {
    oscillators: [osc('triangle', -12, 0.8), osc('triangle', 0, 1), osc('sawtooth', 0.05, 0.25), osc('triangle', 12.04, 0.6), osc('sine', 19.02, 0.3), osc('triangle', 24, 0.3)],
    noise: { level: 0.03, cutoff: 1800 }, envelope: held(0.07, 0.25), brightness: 1.4, resonance: 0.5, reverb: 0.75, room: 5,
  }, 'longChord'),
  organ('house-organ', 'House Organ', {
    oscillators: [osc('sine', 0, 1, { fm: fm(2, 0.9, 0.25, 0.3) }), osc('sine', 12, 0.5), osc('square', -12, 0.18)],
    envelope: env(0.002, 0.5, 0.45, 0.08), brightness: 1.2, resonance: 0.7, chorus: 0.2, reverb: 0.12, room: 1,
  }),

  // ── Bells & mallets ──
  bell('music-box', 'Music Box', { oscillators: [], tones: [tone('musicBox')], envelope: struck(1.2), ...OPEN, reverb: 0.3, room: 2.2 }),
  bell('celesta', 'Celesta', { oscillators: [], tones: [tone('celesta')], envelope: struck(0.9), ...OPEN, reverb: 0.25, room: 2 }),
  bell('glockenspiel', 'Glockenspiel', { oscillators: [], tones: [tone('glockenspiel')], envelope: struck(1.4), ...OPEN, reverb: 0.2, room: 1.8 }),
  bell('vibraphone', 'Vibraphone', { oscillators: [], tones: [tone('vibraphone')], envelope: struck(0.7), ...OPEN, lfo: { rate: 4.8, delay: 0, pitch: 0, brightness: 0, volume: 0.35 }, reverb: 0.22 }, 'chord'),
  bell('marimba', 'Marimba', { oscillators: [], tones: [tone('marimba')], envelope: struck(0.5), ...OPEN, reverb: 0.14, room: 1.3 }, 'chord'),
  bell('xylophone', 'Xylophone', { oscillators: [], tones: [tone('xylophone')], envelope: struck(0.3), ...OPEN, reverb: 0.12, room: 1.1 }),
  bell('tubular-bells', 'Tubular Bells', { oscillators: [], tones: [tone('tubularBells')], envelope: struck(2.5), ...OPEN, reverb: 0.4, room: 4 }, 'note'),
  bell('glass-bells', 'Glass Bells', { oscillators: [], tones: [tone('glass'), tone('glass', 12, 0.35)], envelope: struck(1.6), ...OPEN, chorus: 0.25, reverb: 0.4, room: 3.2 }),
  bell('trap-bell', 'Dark Trap Bell', {
    oscillators: [osc('sine', 0, 1, { fm: fm(3.5, 1.5, 0.9, 0.05) }), osc('sine', 12.06, 0.35, { decay: 1.4 })], tones: [tone('tubularBells', 12, 0.4)],
    envelope: env(0.001, 3.2, 0, 1), brightness: 1.5, resonance: 0.6, reverb: 0.35, room: 2.8,
  }),
  bell('crystal', 'Crystal', {
    oscillators: [osc('sine', 0, 1, { fm: fm(7, 0.5, 1.2) }), osc('sine', 19.02, 0.3, { decay: 1.6 }), osc('sine', 24.05, 0.25, { fm: fm(2.76, 0.8, 0.6) })],
    envelope: env(0.002, 4, 0, 1.6), ...OPEN, chorus: 0.4, reverb: 0.5, room: 3.6,
  }),

  // ── Guitars & plucked ──
  guitar('nylon-guitar', 'Nylon Guitar', { oscillators: [], tones: [tone('nylon')], envelope: struck(0.18), ...OPEN, reverb: 0.14, room: 1.3 }),
  guitar('steel-guitar', 'Steel Guitar', { oscillators: [], tones: [tone('steel')], envelope: struck(0.2), ...OPEN, chorus: 0.12, reverb: 0.14, room: 1.4 }),
  guitar('clean-guitar', 'Clean Electric Guitar', { oscillators: [], tones: [tone('clean')], envelope: struck(0.2), brightness: 1.5, resonance: 0.8, chorus: 0.4, reverb: 0.24, room: 2.2 }),
  guitar('muted-guitar', 'Muted Guitar', { oscillators: [], tones: [tone('muted')], envelope: struck(0.1), brightness: 1.8, resonance: 0.8, drive: 0.1, reverb: 0.1, room: 1 }),
  guitar('driven-guitar', 'Driven Guitar', { oscillators: [], tones: [tone('clean', 0, 1), tone('clean', 0.06, 0.6)], envelope: struck(0.15), brightness: 0.9, resonance: 0.8, drive: 0.85, reverb: 0.14, room: 1.2 }, 'low'),
  guitar('harp', 'Harp', { oscillators: [], tones: [tone('harp')], envelope: struck(1.4), ...OPEN, reverb: 0.32, room: 2.6 }),
  guitar('banjo', 'Banjo', { oscillators: [], tones: [tone('banjo')], envelope: struck(0.2), ...OPEN, reverb: 0.08, room: 0.8 }),

  // ── Bass ──
  bass('finger-bass', 'Finger Bass', { oscillators: [], tones: [tone('bass', -12)], envelope: struck(0.09), brightness: 0.3, resonance: 0.7, drive: 0.12 }),
  bass('picked-bass', 'Picked Bass', { oscillators: [], tones: [tone('pickedBass', -12)], envelope: struck(0.07), brightness: 1.2, resonance: 0.7, drive: 0.2 }),
  bass('upright-bass', 'Upright Bass', { oscillators: [], tones: [tone('doubleBass', -12)], noise: { level: 0.06, cutoff: 900, decay: 0.05 }, envelope: struck(0.12), brightness: 0.5, resonance: 0.5, reverb: 0.06, room: 0.7 }),
  bass('sub-bass', 'Sub Bass', {
    // The quiet triangle keeps it audible on speakers that can't play the sub.
    oscillators: [osc('sine', -12), osc('triangle', 0, 0.3)],
    envelope: env(0.008, 0.2, 0.9, 0.1), brightness: -1, resonance: 0.5,
  }),
  bass('analog-bass', 'Analog Bass', {
    oscillators: [osc('sawtooth', -12, 1), osc('square', -12.05, 0.7), osc('sine', -24, 0.5)],
    envelope: env(0.004, 0.4, 0.7, 0.08), brightness: -0.6, resonance: 3, steep: true, sweep: { octaves: 2, attack: 0.002, decay: 0.3, sustain: 0.15 }, drive: 0.15,
  }),
  bass('reese-bass', 'Reese Bass', {
    oscillators: [osc('sawtooth', -12, 1, { unison: 3, spread: 0.28 }), osc('sine', -24, 0.55)],
    envelope: held(0.01, 0.12), brightness: -0.3, resonance: 1.2, steep: true, drive: 0.3, lfo: { rate: 0.3, delay: 0, pitch: 0, brightness: 0.5, volume: 0 },
  }),
  bass('fm-bass', 'FM Bass', { oscillators: [osc('sine', -12, 1, { fm: fm(1, 3.2, 0.35, 0.25) }), osc('sine', -24, 0.4)], envelope: env(0.002, 0.8, 0.5, 0.07), brightness: 1.6, resonance: 0.7 }),
  bass('acid-bass', 'Acid Bass', {
    oscillators: [osc('sawtooth', -12)], envelope: env(0.003, 0.4, 0.6, 0.06), brightness: -1, resonance: 13,
    sweep: { octaves: 2.8, attack: 0.002, decay: 0.28, sustain: 0.05 }, drive: 0.45, ...sliding(0.07),
  }),
  bass('wobble-bass', 'Wobble Bass', {
    oscillators: [osc('sawtooth', -12, 1, { unison: 3, spread: 0.14 }), osc('square', -12, 0.6), osc('sine', -24, 0.6)],
    envelope: held(0.005, 0.08), brightness: -0.4, resonance: 5, steep: true, drive: 0.4, lfo: { rate: 4, delay: 0, pitch: 0, brightness: 1.7, volume: 0 },
  }),
  bass('growl-bass', 'Growl Bass', {
    oscillators: [osc('sine', -12, 1, { fm: fm(1.5, 5, 1.2, 0.6) }), osc('sawtooth', -12.07, 0.5), osc('sine', -24, 0.7)],
    envelope: held(0.004, 0.08), brightness: 0.2, resonance: 4, drive: 0.6, lfo: { rate: 2.4, delay: 0, pitch: 0, brightness: 1.2, volume: 0 },
  }),

  // ── 808s ──
  sub('deep-808', 'Deep 808', { oscillators: [osc('sine', -24), osc('triangle', -24, 0.12)], noise: { level: 0.05, cutoff: 2200, decay: 0.02 }, envelope: env(0.002, 2.6, 0, 0.12), brightness: 1, resonance: 0.5, bend: { semitones: 19, seconds: 0.06 }, drive: 0.1, ...sliding(0.09) }),
  sub('punchy-808', 'Punchy 808', { oscillators: [osc('sine', -24), osc('square', -24, 0.1, { decay: 0.12 })], noise: { level: 0.16, cutoff: 3200, decay: 0.02 }, envelope: env(0.001, 1.5, 0, 0.08), brightness: 1.6, resonance: 0.5, bend: { semitones: 30, seconds: 0.045 }, drive: 0.35, ...sliding(0.07) }),
  sub('distorted-808', 'Distorted 808', { oscillators: [osc('sine', -24), osc('triangle', -24, 0.3)], noise: { level: 0.1, cutoff: 2600, decay: 0.03 }, envelope: env(0.001, 2.4, 0.1, 0.1), brightness: 2, resonance: 0.5, bend: { semitones: 24, seconds: 0.05 }, drive: 0.95, ...sliding(0.08) }),
  sub('gliding-808', 'Gliding 808', { oscillators: [osc('sine', -24), osc('triangle', -12, 0.1)], envelope: env(0.004, 4, 0.55, 0.16), brightness: 1, resonance: 0.5, drive: 0.25, ...sliding(0.22) }),
  sub('short-808', 'Short 808', { oscillators: [osc('sine', -24)], noise: { level: 0.12, cutoff: 2800, decay: 0.015 }, envelope: env(0.001, 0.45, 0, 0.06), brightness: 1.4, resonance: 0.5, bend: { semitones: 24, seconds: 0.04 }, drive: 0.2, ...sliding(0.04) }),

  // ── Leads ──
  DEFAULT_PRESET,
  lead('lead', 'Analog Lead', { oscillators: [osc('square', 0, 0.8), osc('sawtooth', 0.06, 1)], envelope: env(0.01, 0.2, 0.75, 0.15), brightness: 0.3, resonance: 4 }),
  lead('supersaw', 'Supersaw', { oscillators: [osc('sawtooth', 0, 1, { unison: 7, spread: 0.22 }), osc('sawtooth', 12, 0.35, { unison: 3, spread: 0.16 }), osc('sawtooth', -12, 0.3)], envelope: env(0.006, 0.4, 0.85, 0.25), brightness: 1.6, resonance: 0.6, reverb: 0.25, room: 2.2 }, 'chord'),
  lead('square-lead', 'Square Lead', { oscillators: [osc('square'), osc('square', 0.08, 0.5)], envelope: env(0.005, 0.2, 0.8, 0.12), brightness: 0.6, resonance: 1, lfo: { rate: 5.4, delay: 0.25, pitch: 14, brightness: 0, volume: 0 }, reverb: 0.15 }),
  lead('soft-lead', 'Soft Lead', { oscillators: [osc('triangle'), osc('sine', 12, 0.25)], noise: { level: 0.03, cutoff: 3000 }, envelope: env(0.03, 0.3, 0.85, 0.2), brightness: 0.5, resonance: 0.7, lfo: { rate: 5, delay: 0.3, pitch: 16, brightness: 0, volume: 0 }, chorus: 0.2, reverb: 0.3, ...sliding(0.06) }),
  lead('whistle-lead', 'Whistle Lead', { oscillators: [osc('sine', 12), osc('sine', 24, 0.06)], noise: { level: 0.06, cutoff: 4200 }, envelope: env(0.03, 0.2, 0.95, 0.14), ...OPEN, lfo: { rate: 5.5, delay: 0.2, pitch: 22, brightness: 0, volume: 0 }, reverb: 0.3, ...sliding(0.09) }),
  lead('sliding-lead', 'Sliding Lead', { oscillators: [osc('sawtooth', 0, 1, { unison: 3, spread: 0.1 }), osc('square', -12, 0.4)], envelope: env(0.008, 0.3, 0.85, 0.15), brightness: 0.8, resonance: 2, drive: 0.15, reverb: 0.2, ...sliding(0.12) }),
  lead('rage-lead', 'Rage Lead', { oscillators: [osc('sawtooth', 0, 1, { unison: 5, spread: 0.35 }), osc('square', 12, 0.4, { unison: 2, spread: 0.2 })], envelope: env(0.002, 0.5, 0.75, 0.12), brightness: 1.8, resonance: 1.2, drive: 0.7, reverb: 0.2, room: 1.5 }, 'chord'),
  lead('metal-lead', 'Metallic Lead', { oscillators: [osc('sine', 0, 1, { fm: fm(2.01, 3.5, 1.5, 0.5) }), osc('sawtooth', 0.05, 0.3)], envelope: env(0.004, 0.4, 0.75, 0.15), brightness: 1.4, resonance: 1, drive: 0.3, reverb: 0.18, lfo: { rate: 5.6, delay: 0.3, pitch: 15, brightness: 0, volume: 0 } }),
  lead('talking-lead', 'Talking Lead', { oscillators: [osc('sawtooth'), osc('sawtooth', 0.09, 0.7)], envelope: env(0.01, 0.3, 0.9, 0.15), filter: 'bandpass', brightness: -1.4, resonance: 3.5, sweep: { octaves: 1.3, attack: 0.12, decay: 0.35, sustain: 0.35 }, drive: 0.3, reverb: 0.18, ...sliding(0.08) }),

  // ── Plucks & stabs ──
  pluck('pluck', 'Pluck', { oscillators: [osc('sawtooth'), osc('square', 12, 0.3)], envelope: env(0.002, 0.35, 0, 0.2), brightness: 0.5, resonance: 2 }),
  pluck('future-pluck', 'Future Pluck', { oscillators: [osc('sawtooth', 0, 1, { unison: 5, spread: 0.18 }), osc('square', 12, 0.25)], envelope: env(0.002, 0.7, 0, 0.35), brightness: -0.3, resonance: 1.2, sweep: { octaves: 3, attack: 0.001, decay: 0.22, sustain: 0 }, chorus: 0.2, reverb: 0.35, room: 2.4 }),
  pluck('soft-pluck', 'Soft Pluck', { oscillators: [osc('triangle'), osc('sine', 12, 0.3, { decay: 0.25 })], noise: { level: 0.05, cutoff: 2500, decay: 0.02 }, envelope: env(0.002, 0.6, 0, 0.3), brightness: 0.3, resonance: 1, reverb: 0.3, room: 2 }),
  pluck('glass-pluck', 'Glass Pluck', { oscillators: [osc('sine', 0, 1, { fm: fm(4, 1.2, 0.2) }), osc('triangle', 12, 0.3)], envelope: env(0.001, 0.9, 0, 0.5), ...OPEN, chorus: 0.3, reverb: 0.4, room: 2.8 }),
  pluck('muted-pluck', 'Muted Pluck', { oscillators: [osc('sawtooth', 0, 1, { unison: 2, spread: 0.08 }), osc('square', -12, 0.4)], envelope: env(0.001, 0.22, 0, 0.1), brightness: -0.9, resonance: 1.5, steep: true, sweep: { octaves: 1.8, attack: 0.001, decay: 0.1, sustain: 0 }, reverb: 0.16 }),
  pluck('house-stab', 'House Stab', { oscillators: [osc('sawtooth', 0, 1, { unison: 4, spread: 0.2 }), osc('square', 0, 0.5)], tones: [tone('bright', 0, 0.5)], envelope: env(0.002, 0.35, 0.15, 0.12), brightness: 0.8, resonance: 1.6, sweep: { octaves: 1.2, attack: 0.002, decay: 0.2, sustain: 0.2 }, reverb: 0.22, room: 1.4 }),
  pluck('orchestra-hit', 'Orchestra Hit', { oscillators: [osc('sawtooth', -12, 0.3)], tones: [tone('strings', 0, 0.9), tone('brass', 0, 1), tone('brass', -12, 0.7), tone('strings', 12, 0.5)], noise: { level: 0.3, cutoff: 1200, decay: 0.09 }, envelope: env(0.003, 0.5, 0, 0.25), brightness: 2, resonance: 0.5, reverb: 0.4, room: 2 }, 'note'),

  // ── Pads ──
  pad('pad', 'Warm Pad', {
    // Two slightly detuned saws drift against each other; the sub gives body.
    oscillators: [osc('sawtooth', -0.07), osc('sawtooth', 0.07), osc('sine', -12, 0.6)],
    envelope: env(0.5, 0.8, 0.8, 1.2), brightness: -1.5, resonance: 0.5,
  }),
  pad('analog-pad', 'Wide Analog Pad', { oscillators: [osc('sawtooth', 0, 1, { unison: 5, spread: 0.18 }), osc('sawtooth', -12, 0.5, { unison: 2, spread: 0.1 })], envelope: env(0.6, 1, 0.85, 1.8), brightness: -0.7, resonance: 0.8, steep: true, lfo: { rate: 0.18, delay: 0, pitch: 0, brightness: 0.6, volume: 0 }, chorus: 0.4, reverb: 0.5, room: 4 }),
  pad('air-pad', 'Air Pad', { oscillators: [osc('triangle', 12, 0.4, { unison: 3, spread: 0.15 })], tones: [tone('choirOoh', 0, 0.8), tone('choirAh', 12, 0.3)], noise: { level: 0.06, cutoff: 6000 }, envelope: env(0.7, 1, 0.9, 2), brightness: 1.6, resonance: 0.5, chorus: 0.3, reverb: 0.65, room: 5 }),
  pad('dark-pad', 'Dark Pad', { oscillators: [osc('sawtooth', -12, 1, { unison: 4, spread: 0.22 }), osc('sine', -12, 0.6), osc('triangle', 0, 0.3)], envelope: env(0.8, 1.2, 0.85, 2.2), brightness: -1.3, resonance: 1.2, steep: true, lfo: { rate: 0.12, delay: 0, pitch: 4, brightness: 0.5, volume: 0 }, reverb: 0.55, room: 5 }),
  pad('sweep-pad', 'Sweeping Pad', { oscillators: [osc('sawtooth', 0, 1, { unison: 5, spread: 0.16 }), osc('square', -12, 0.35)], envelope: env(0.3, 1, 0.9, 1.6), brightness: -1.6, resonance: 4, sweep: { octaves: 3, attack: 1.8, decay: 2.5, sustain: 0.3 }, chorus: 0.3, reverb: 0.45, room: 3.6 }),
  pad('glass-pad', 'Glass Pad', { oscillators: [osc('sine', 0, 1, { fm: fm(2, 0.6, 4, 0.5) }), osc('sine', 12.05, 0.5, { fm: fm(3, 0.4, 4, 0.4) }), osc('sine', -0.05, 0.6)], envelope: env(0.5, 1, 0.85, 2), ...OPEN, lfo: { rate: 0.3, delay: 0, pitch: 5, brightness: 0, volume: 0.15 }, chorus: 0.5, reverb: 0.6, room: 4.5 }),
  pad('shimmer-pad', 'Shimmer Pad', { oscillators: [osc('sawtooth', 0, 0.8, { unison: 5, spread: 0.14 }), osc('sine', 24, 0.25, { unison: 3, spread: 0.1 })], tones: [tone('warmStrings', 12, 0.5)], envelope: env(0.9, 1, 0.9, 2.6), brightness: 0, resonance: 0.6, chorus: 0.35, reverb: 0.9, room: 6 }),
  pad('string-machine', 'String Machine', { oscillators: [osc('sawtooth', 0, 1, { unison: 3, spread: 0.1 }), osc('sawtooth', 12, 0.7, { unison: 3, spread: 0.1 })], envelope: env(0.16, 0.6, 0.9, 0.7), brightness: 0.7, resonance: 0.5, chorus: 0.85, reverb: 0.25, room: 2.4 }),

  // ── Strings & voices ──
  voices('string-section', 'String Section', { oscillators: [], tones: [tone('strings')], envelope: held(0.14, 0.35), ...OPEN, reverb: 0.32, room: 2.6 }),
  voices('warm-strings', 'Warm Strings', { oscillators: [], tones: [tone('warmStrings'), tone('warmStrings', -12, 0.3)], envelope: held(0.3, 0.7), brightness: 1.8, resonance: 0.5, reverb: 0.4, room: 3.2 }),
  voices('short-strings', 'Short Strings', { oscillators: [], tones: [tone('strings')], noise: { level: 0.07, cutoff: 3500, decay: 0.05 }, envelope: env(0.018, 0.28, 0.12, 0.14), ...OPEN, reverb: 0.28, room: 2 }, 'note'),
  voices('pizzicato', 'Pizzicato Strings', { oscillators: [], tones: [tone('pizzicato'), tone('pizzicato', 0.07, 0.7)], envelope: struck(0.25), brightness: 1, resonance: 0.5, reverb: 0.3, room: 2 }, 'note'),
  voices('solo-violin', 'Solo Violin', { oscillators: [], tones: [tone('violin')], envelope: held(0.09, 0.16), ...OPEN, lfo: { rate: 5.7, delay: 0.25, pitch: 12, brightness: 0, volume: 0.05 }, reverb: 0.28, room: 2.2, ...sliding(0.05) }, 'held'),
  voices('solo-cello', 'Solo Cello', { oscillators: [], tones: [tone('cello', -12)], envelope: held(0.1, 0.2), ...OPEN, lfo: { rate: 5.2, delay: 0.3, pitch: 11, brightness: 0, volume: 0.05 }, reverb: 0.26, room: 2.2, ...sliding(0.06) }, 'held'),
  voices('choir-aah', 'Choir Aah', { oscillators: [], tones: [tone('choirAh')], envelope: held(0.2, 0.5), ...OPEN, reverb: 0.45, room: 3.6 }),
  voices('choir-ooh', 'Choir Ooh', { oscillators: [], tones: [tone('choirOoh')], envelope: held(0.22, 0.55), ...OPEN, reverb: 0.45, room: 3.6 }),
  voices('solo-voice', 'Solo Voice', { oscillators: [], tones: [tone('voice')], envelope: held(0.07, 0.2), ...OPEN, bend: { semitones: -0.6, seconds: 0.12 }, lfo: { rate: 5.4, delay: 0.3, pitch: 16, brightness: 0, volume: 0 }, reverb: 0.35, room: 2.8, ...sliding(0.08) }, 'held'),

  // ── Brass & winds ──
  wind('brass-section', 'Brass Section', { oscillators: [], tones: [tone('brass'), tone('brass', -12, 0.35)], envelope: held(0.05, 0.14), brightness: 0.6, resonance: 0.6, sweep: { octaves: 1.8, attack: 0.09, decay: 0.5, sustain: 0.6 }, reverb: 0.24, room: 2 }, 'chord'),
  wind('brass-stab', 'Brass Stab', { oscillators: [], tones: [tone('brass'), tone('brass', 12, 0.3)], envelope: env(0.012, 0.3, 0.2, 0.1), brightness: 1, resonance: 0.6, sweep: { octaves: 1.6, attack: 0.03, decay: 0.25, sustain: 0.2 }, reverb: 0.2, room: 1.6 }, 'chord'),
  wind('synth-brass', 'Synth Brass', { oscillators: [osc('sawtooth', 0, 1, { unison: 4, spread: 0.13 }), osc('sawtooth', -12, 0.4)], envelope: env(0.03, 0.4, 0.8, 0.18), brightness: -0.4, resonance: 1, sweep: { octaves: 1.9, attack: 0.07, decay: 0.6, sustain: 0.45 }, chorus: 0.2, reverb: 0.2 }, 'chord'),
  wind('trumpet', 'Trumpet', { oscillators: [], tones: [tone('trumpet')], envelope: held(0.03, 0.09), brightness: 1, resonance: 0.5, bend: { semitones: -0.7, seconds: 0.07 }, sweep: { octaves: 1.6, attack: 0.05, decay: 0.4, sustain: 0.7 }, lfo: { rate: 5.4, delay: 0.4, pitch: 9, brightness: 0, volume: 0.04 }, reverb: 0.22, room: 1.8 }),
  wind('saxophone', 'Saxophone', { oscillators: [], tones: [tone('sax')], noise: { level: 0.08, cutoff: 2600, decay: 0.08 }, envelope: held(0.035, 0.1), brightness: 1.8, resonance: 0.5, bend: { semitones: -0.9, seconds: 0.09 }, lfo: { rate: 5.1, delay: 0.35, pitch: 13, brightness: 0, volume: 0.06 }, drive: 0.12, reverb: 0.22, room: 1.8, ...sliding(0.03) }),
  wind('flute', 'Flute', { oscillators: [], tones: [tone('flute')], noise: { level: 0.12, cutoff: 3000, decay: 0.09 }, envelope: held(0.05, 0.12), ...OPEN, lfo: { rate: 5, delay: 0.3, pitch: 7, brightness: 0, volume: 0.12 }, reverb: 0.3, room: 2.2 }),
  wind('clarinet', 'Clarinet', { oscillators: [], tones: [tone('clarinet')], envelope: held(0.045, 0.1), ...OPEN, lfo: { rate: 4.6, delay: 0.5, pitch: 4, brightness: 0, volume: 0.04 }, reverb: 0.22, room: 1.8 }),
  wind('oboe', 'Oboe', { oscillators: [], tones: [tone('oboe')], envelope: held(0.05, 0.1), ...OPEN, lfo: { rate: 5.3, delay: 0.35, pitch: 9, brightness: 0, volume: 0.05 }, reverb: 0.25, room: 2 }),

  // ── World ──
  world('sitar', 'Sitar', { oscillators: [], tones: [tone('sitar')], envelope: struck(0.4), ...OPEN, bend: { semitones: 0.35, seconds: 0.2 }, reverb: 0.2, room: 1.8 }),
  world('koto', 'Koto', { oscillators: [], tones: [tone('koto')], envelope: struck(0.4), ...OPEN, bend: { semitones: 0.3, seconds: 0.06 }, reverb: 0.2, room: 1.8 }),
  world('kalimba', 'Kalimba', { oscillators: [], tones: [tone('kalimba')], envelope: struck(0.5), ...OPEN, reverb: 0.2, room: 1.6 }),
  world('steel-drum', 'Steel Drum', { oscillators: [], tones: [tone('steelDrum')], envelope: struck(0.4), ...OPEN, bend: { semitones: 0.25, seconds: 0.05 }, reverb: 0.2, room: 1.6 }),
  world('pan-flute', 'Pan Flute', { oscillators: [], tones: [tone('panFlute')], noise: { level: 0.3, cutoff: 1900, decay: 0.07 }, envelope: held(0.03, 0.12), ...OPEN, lfo: { rate: 4.8, delay: 0.35, pitch: 10, brightness: 0, volume: 0.1 }, reverb: 0.35, room: 2.6 }, 'held'),
  world('accordion', 'Accordion', { oscillators: [], tones: [tone('accordion'), tone('accordion', -12, 0.3)], envelope: held(0.05, 0.08), ...OPEN, reverb: 0.12, room: 1.2 }, 'chord'),
  world('harmonica', 'Harmonica', { oscillators: [], tones: [tone('harmonica')], envelope: held(0.04, 0.08), ...OPEN, bend: { semitones: -0.5, seconds: 0.1 }, lfo: { rate: 5.6, delay: 0.3, pitch: 8, brightness: 0, volume: 0.18 }, drive: 0.12, reverb: 0.2 }, 'held'),
  world('singing-bowl', 'Singing Bowl', { oscillators: [], tones: [tone('bowl')], envelope: struck(3), ...OPEN, lfo: { rate: 0.9, delay: 0, pitch: 0, brightness: 0, volume: 0.25 }, reverb: 0.5, room: 5 }, 'held'),
  world('gong', 'Small Gong', { oscillators: [], tones: [tone('gong')], noise: { level: 0.08, cutoff: 1500, decay: 0.3 }, envelope: struck(2), brightness: 2, resonance: 0.5, bend: { semitones: -0.4, seconds: 0.3 }, reverb: 0.35, room: 3.5 }),

  // ── Textures ──
  texture('tape-haze', 'Tape Haze', { oscillators: [osc('sine', 0, 0.4)], tones: [tone('warmStrings'), tone('soft', 12, 0.35)], noise: { level: 0.12, cutoff: 4000 }, envelope: env(0.35, 1, 0.9, 1.6), brightness: -0.2, resonance: 0.8, lfo: { rate: 0.55, delay: 0, pitch: 16, brightness: 0.2, volume: 0.1 }, drive: 0.35, reverb: 0.45, room: 3.6 }),
  texture('night-wind', 'Night Wind', { oscillators: [osc('sine', 0, 0.35)], noise: { level: 1, cutoff: 900 }, envelope: env(1.2, 1, 0.9, 2.5), brightness: 0, resonance: 0.7, lfo: { rate: 0.2, delay: 0, pitch: 6, brightness: 0, volume: 0.5 }, reverb: 0.7, room: 5 }),
  texture('deep-space', 'Deep Space', { oscillators: [osc('sine', -12, 1, { fm: fm(1.41, 1.2, 4, 0.7) }), osc('sine', 7.02, 0.3, { fm: fm(2.7, 0.8, 4, 0.5) }), osc('sawtooth', -24, 0.3, { unison: 3, spread: 0.3 })], envelope: env(1, 2, 0.9, 3), brightness: 0, resonance: 1.5, lfo: { rate: 0.1, delay: 0, pitch: 8, brightness: 1, volume: 0.2 }, chorus: 0.4, reverb: 0.9, room: 6 }),
  texture('frozen-choir', 'Frozen Choir', { oscillators: [osc('sine', 24, 0.12, { unison: 2, spread: 0.12 })], tones: [tone('choirAh', 0, 0.8), tone('choirOoh', 12, 0.6), tone('glass', 12, 0.3)], envelope: env(0.9, 1, 0.9, 3), brightness: 1.4, resonance: 0.5, chorus: 0.5, reverb: 1, room: 6 }),
  texture('slow-machine', 'Slow Machine', { oscillators: [osc('square', -12, 0.6, { fm: fm(0.5, 1.4, 4, 0.8) }), osc('sawtooth', -12.1, 0.6)], noise: { level: 0.1, cutoff: 500 }, envelope: env(0.2, 1, 0.9, 1.2), brightness: -0.6, resonance: 5, lfo: { rate: 3, delay: 0, pitch: 0, brightness: 1, volume: 0.6 }, drive: 0.5, reverb: 0.4, room: 3 }, 'low'),
];

export const presetById = (id: string): SynthPreset | undefined => SYNTH_PRESETS.find((p) => p.id === id);
