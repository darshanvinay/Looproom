import type { EffectSettings } from './effectConfig';

/**
 * How a room answers a single clap, worked out from noise: first a few separate
 * reflections off the walls, then a dense tail that dies away. Pure functions.
 */

export type RoomSettings = Pick<EffectSettings<'reverb'>, 'size' | 'decay' | 'preDelay' | 'damping'>;

/** When the walls answer, as a part of the time the farthest one takes. */
const REFLECTIONS = [0.11, 0.19, 0.28, 0.35, 0.46, 0.55, 0.69, 0.81, 1];
/** Share of the energy in those; the rest is the tail. */
const EARLY_SHARE = 0.2;
/** Samples between changes of the tail's filter. */
const FILTER_STEP = 64;

const between = (from: number, to: number, part: number) => from + (to - from) * part;

/** Left and right. The same settings always give the same room. */
export function renderRoom({ size, decay, preDelay, damping }: RoomSettings, sampleRate: number): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const side = (index: number) => {
    const random = noise(index + 1);
    const start = Math.round(preDelay * sampleRate);
    const length = Math.round(decay * sampleRate);

    const early = new Float32Array(start + length);
    const farthest = between(0.012, 0.09, size) * sampleRate;
    REFLECTIONS.forEach((part, i) => {
      // Each side hears them a little apart, which is what makes it wide.
      const at = start + Math.round(part * farthest * (1 + 0.06 * random()));
      if (at < early.length) early[at] = (1 - 0.7 * part) * ((i + index) % 2 === 0 ? 1 : -1);
    });

    const tail = new Float32Array(start + length);
    const rise = between(0.003, 0.04, size) * sampleRate;
    const fade = length * 0.1;
    let smooth = 0;
    let follow = 1;
    for (let i = 0; i < length; i++) {
      if (i % FILTER_STEP === 0) {
        // Walls and air swallow high sounds first.
        const cutoff = between(18000, 7000, damping) * Math.exp(-damping * 3 * (i / length));
        follow = 1 - Math.exp((-2 * Math.PI * cutoff) / sampleRate);
      }
      smooth += follow * (random() - smooth);
      // 60 dB down at the end, then the last bit fades to nothing.
      const envelope = 10 ** ((-3 * i) / length) * (1 - Math.exp(-i / rise)) * Math.min(1, (length - i) / fade);
      tail[start + i] = smooth * envelope;
    }

    // Scaled by energy, so a bigger room isn't a louder one.
    const [earlyScale, tailScale] = [Math.sqrt(EARLY_SHARE / energy(early)), Math.sqrt((1 - EARLY_SHARE) / energy(tail))];
    return tail.map((s, i) => s * tailScale + early[i]! * earlyScale);
  };
  return [side(0), side(1)];
}

const energy = (samples: Float32Array) => samples.reduce((sum, s) => sum + s * s, 0) || 1;

/** Numbers from -1 to 1 that look random but repeat for the same seed. */
function noise(seed: number): () => number {
  let state = seed * 7919;
  return () => {
    state = (state * 48271) % 2147483647;
    return (state / 2147483647) * 2 - 1;
  };
}
