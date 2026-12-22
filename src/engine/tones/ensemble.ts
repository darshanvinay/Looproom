import { noise } from './noise';

export interface EnsembleSettings {
  players: number;
  /** How far apart they are in tune, in cents. */
  spread: number;
  /** Each player's own vibrato, in cents. */
  vibrato: number;
  /** How much quieter overtones get as they go up: 1 is a bow or reed, 2 is soft. */
  tilt: number;
  /** Only odd overtones, as in a clarinet, 0..1. */
  odd?: number;
  /** Peaks that stay put while the note moves, which is what makes a vowel or a body: Hz, level, width in Hz. */
  formants: readonly (readonly [frequency: number, level: number, width: number])[];
  /** How much passes outside the peaks, 0..1. */
  floor: number;
  /** Air, 0..1, and where it's strongest in Hz. */
  breath?: readonly [level: number, frequency: number];
}

const TABLE = 2048;
/** The part that repeats. Long enough that the repeat isn't heard as a pattern. */
export const LOOP_SECONDS = 3.2;
const BLEND_SECONDS = 0.6;

/**
 * Players or singers holding a note, left and right. The end blends into the
 * beginning, so it can repeat for as long as the note is held.
 */
export function holdNote(settings: EnsembleSettings, frequency: number, sampleRate: number): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const { players, spread, vibrato, breath } = settings;
  const table = waveTable(settings, frequency, sampleRate);
  const length = Math.round(LOOP_SECONDS * sampleRate);
  const blend = Math.round(BLEND_SECONDS * sampleRate);
  const total = length + blend;
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  const random = noise(Math.round(frequency * 3) + players);

  for (let player = 0; player < players; player++) {
    // Evenly spread, so the group as a whole is in tune.
    const place = players === 1 ? 0 : (2 * player) / (players - 1) - 1;
    const pan = players === 1 ? 0 : ((player * 7) % players) / (players - 1) - 0.5;
    const toLeft = Math.cos((pan * 0.9 + 0.5) * (Math.PI / 2)) / Math.sqrt(players);
    const toRight = Math.sin((pan * 0.9 + 0.5) * (Math.PI / 2)) / Math.sqrt(players);
    const rate = 4.7 + random() * 0.8;
    const drift = 0.23 + 0.12 * random();
    const [turn, turn2] = [random() * Math.PI, random() * Math.PI];
    let phase = ((random() + 1) / 2) * TABLE;
    const step = (TABLE * frequency * 2 ** ((place * spread) / 1200)) / sampleRate;
    let speed = step;
    for (let i = 0; i < total; i++) {
      if (i % 32 === 0) {
        const t = (i / sampleRate) * 2 * Math.PI;
        const cents = vibrato * Math.sin(t * rate + turn) + spread * 0.25 * Math.sin(t * drift + turn2);
        speed = step * (1 + cents * 0.000578);
      }
      const at = Math.floor(phase);
      const part = phase - at;
      const value = table[at]! + part * (table[at + 1]! - table[at]!);
      left[i]! += value * toLeft;
      right[i]! += value * toRight;
      phase += speed;
      if (phase >= TABLE) phase -= TABLE;
    }
  }
  if (breath) for (const [side, seed] of [[left, 11], [right, 23]] as const) addBreath(side, breath, seed, sampleRate);
  return [closeLoop(left, length, blend), closeLoop(right, length, blend)];
}

/** One wave of the note, with every overtone at the level the formants give it here. */
function waveTable({ tilt, odd = 0, formants, floor }: EnsembleSettings, frequency: number, sampleRate: number): Float32Array {
  const table = new Float32Array(TABLE + 1);
  const count = Math.min(80, Math.floor((sampleRate * 0.4) / frequency));
  let power = 0;
  for (let n = 1; n <= count; n++) {
    const tone = n * frequency;
    const shape = formants.reduce((sum, [f, level, width]) => sum + level / (1 + ((tone - f) / width) ** 2), floor);
    const level = (shape * (n % 2 === 0 ? 1 - odd : 1)) / n ** tilt;
    if (level < 1e-4) continue;
    power += level * level;
    // Spread-out starting points keep the wave from having one sharp spike.
    const turn = n * n * 0.7;
    for (let i = 0; i < TABLE; i++) table[i]! += level * Math.sin((2 * Math.PI * n * i) / TABLE + turn);
  }
  const scale = 0.5 / Math.sqrt(power || 1);
  for (let i = 0; i < TABLE; i++) table[i]! *= scale;
  table[TABLE] = table[0]!;
  return table;
}

function addBreath(out: Float32Array, [level, frequency]: readonly [number, number], seed: number, sampleRate: number): void {
  const random = noise(seed);
  const radius = Math.exp((-Math.PI * frequency * 0.8) / sampleRate);
  const a1 = 2 * radius * Math.cos((2 * Math.PI * frequency) / sampleRate);
  const a2 = -radius * radius;
  let [y1, y2] = [0, 0];
  for (let i = 0; i < out.length; i++) {
    const y = (1 - radius) * random() + a1 * y1 + a2 * y2;
    y2 = y1;
    y1 = y;
    out[i]! += y * level;
  }
}

function closeLoop(sound: Float32Array<ArrayBuffer>, length: number, blend: number): Float32Array<ArrayBuffer> {
  const out = sound.slice(0, length);
  for (let i = 0; i < blend; i++) {
    const part = (i / blend) * (Math.PI / 2);
    out[i] = sound[i]! * Math.sin(part) + sound[length + i]! * Math.cos(part);
  }
  return out;
}
