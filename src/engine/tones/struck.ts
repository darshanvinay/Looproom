import { addKnock, fadeEnd, ring, type Partial } from './additive';

export interface StruckSettings {
  /** The tones it rings with: how many times the note's frequency, how loud, and how many seconds at middle C. */
  partials: readonly (readonly [ratio: number, level: number, decay: number])[];
  /** The knock of the mallet. */
  knock: { level: number; cutoff: number; seconds: number };
  /** A second set slightly out of tune, in Hz, which makes it shimmer. */
  beating?: number;
}

/** Bars, bells, tines, glasses and bowls. */
export function strike({ partials, knock, beating = 0 }: StruckSettings, frequency: number, sampleRate: number): Float32Array<ArrayBuffer> {
  // Small bars and bells stop sooner than big ones.
  const longer = Math.min(2, Math.max(0.25, (261.6 / frequency) ** 0.7));
  const tones = partials.flatMap(([ratio, level, decay]): Partial[] => {
    const tone = { frequency: ratio * frequency, level, decay: decay * longer };
    if (beating === 0) return [tone];
    return [{ ...tone, level: level * 0.6 }, { ...tone, frequency: tone.frequency + beating * ratio, level: level * 0.4 }];
  });
  const seconds = Math.min(7, Math.max(...tones.map((t) => t.decay)) * 0.95);
  const out = ring(tones, seconds, sampleRate);
  addKnock(out, knock.level, knock.cutoff, knock.seconds, sampleRate, Math.round(frequency));
  fadeEnd(out, sampleRate, 0.1);
  return out;
}

export interface PianoSettings {
  /** How hard and bright the hammers are, 0..1. */
  brightness: number;
  /** How far each note's strings are from each other, in cents. */
  detune: number;
  /** The thump of the hammer and case. */
  thump: number;
  /** Seconds middle C rings. */
  decay: number;
}

/** A piano note: strings whose overtones run a little sharp, struck by a hammer near one end. */
export function strikePiano({ brightness, detune, thump, decay }: PianoSettings, frequency: number, sampleRate: number): Float32Array<ArrayBuffer> {
  const pitch = 69 + 12 * Math.log2(frequency / 440);
  const stiffness = 0.00018 * 2 ** ((pitch - 48) / 9);
  const ringing = decay * Math.min(2.2, Math.max(0.12, 2 ** ((60 - pitch) / 15)));
  const partials: Partial[] = [];
  const count = Math.min(48, Math.floor((sampleRate * 0.42) / frequency));
  // Hammers are felt: they soften everything above a few kHz, more so at low notes.
  const softFrom = 500 + 3800 * brightness ** 1.4;
  for (let n = 1; n <= count; n++) {
    const tone = n * frequency * Math.sqrt(1 + stiffness * n * n);
    const hammer = Math.abs(Math.sin((Math.PI * n) / 7.7)) / n ** 0.75;
    const level = (hammer * Math.exp(-tone / softFrom)) / (1 + (90 / tone) ** 4);
    const fades = ringing / (1 + 0.09 * n + (tone / 5000) ** 1.5);
    // It drops quickly at first, then rings on quietly, as the strings stop moving together.
    const apart = 2 ** (detune / 1200) - 1;
    partials.push({ frequency: tone, level: level * 0.62, decay: fades * 0.42 });
    partials.push({ frequency: tone * (1 + apart), level: level * 0.24, decay: fades });
    partials.push({ frequency: tone * (1 - apart * 0.7), level: level * 0.2, decay: fades * 0.9 });
  }
  const out = ring(partials, Math.min(7, ringing * 0.9), sampleRate);
  addKnock(out, thump * 0.5, 220, 0.03, sampleRate, 3);
  addKnock(out, thump * 0.05 * (0.4 + brightness), 3500, 0.006, sampleRate, 5);
  // A hammer pushes; it doesn't click.
  const push = Math.round(sampleRate * 0.0015);
  for (let i = 0; i < push; i++) out[i]! *= i / push;
  fadeEnd(out, sampleRate, 0.15);
  return out;
}
