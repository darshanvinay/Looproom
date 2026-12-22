import { noise } from './noise';

/** One pure tone in a struck sound. */
export interface Partial {
  /** Hz. */
  frequency: number;
  level: number;
  /** Seconds until it is 60 dB quieter. */
  decay: number;
}

const SILENT = 1e-4;

/**
 * A sound made of pure tones that each die away at their own speed: how bells,
 * bars and piano strings ring.
 */
export function ring(partials: readonly Partial[], seconds: number, sampleRate: number): Float32Array<ArrayBuffer> {
  const out = new Float32Array(Math.ceil(seconds * sampleRate));
  for (const { frequency, level, decay } of partials) {
    // Above this it couldn't be heard, or would come out as another note.
    if (frequency > sampleRate * 0.42 || level === 0) continue;
    const angle = (2 * Math.PI * frequency) / sampleRate;
    const fade = 10 ** (-3 / (decay * sampleRate));
    // Each sample follows from the two before it, which is far quicker than calling Math.sin.
    const next = 2 * fade * Math.cos(angle);
    const drop = fade * fade;
    let last = 0;
    let before = (-level * Math.sin(angle)) / fade;
    const end = Math.min(out.length, Math.ceil((Math.log10(Math.abs(level) / SILENT) * decay * sampleRate) / 3));
    for (let i = 0; i < end; i++) {
      out[i]! += last;
      const value = next * last - drop * before;
      before = last;
      last = value;
    }
  }
  return out;
}

/** The knock of a mallet, hammer or fingernail: a very short burst of noise. */
export function addKnock(out: Float32Array, level: number, cutoff: number, seconds: number, sampleRate: number, seed = 1): void {
  const random = noise(seed);
  const follow = 1 - Math.exp((-2 * Math.PI * cutoff) / sampleRate);
  // Filtering takes level away; this gives it back, so `level` means the same for every cutoff.
  const scale = level / Math.sqrt(follow);
  const length = Math.min(out.length, Math.ceil(seconds * 5 * sampleRate));
  let smooth = 0;
  for (let i = 0; i < length; i++) {
    smooth += follow * (random() - smooth);
    out[i]! += smooth * scale * Math.exp(-i / (seconds * sampleRate)) * Math.min(1, i / 24);
  }
}

/** Let the end fade to nothing, so it can't click. */
export function fadeEnd(out: Float32Array, sampleRate: number, seconds = 0.05): void {
  const length = Math.min(out.length, Math.ceil(seconds * sampleRate));
  for (let i = 0; i < length; i++) out[out.length - 1 - i]! *= i / length;
}
