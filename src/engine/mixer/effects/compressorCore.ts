/**
 * The compressor's arithmetic, without any Web Audio, so tests can run it as
 * it is. In the app it runs on the audio thread, see compressorWorklet.ts.
 */

export interface CompressorCurve {
  /** In dB. Louder sound is turned down. */
  threshold: number;
  /** 4 means: 4 dB over the threshold comes out as 1 dB over. */
  ratio: number;
  /** In dB: how gradually it starts around the threshold. */
  knee: number;
}

export interface CompressorTiming {
  /** Seconds to go most (63%) of the way down, and back up. */
  attack: number;
  release: number;
}

/** How many dB to turn a sound of this level down, once it has settled. */
export function reductionFor(level: number, { threshold, ratio, knee }: CompressorCurve): number {
  const over = level - threshold;
  const amount = 1 - 1 / ratio;
  if (2 * over <= -knee) return 0;
  if (2 * over < knee) return (amount * (over + knee / 2) ** 2) / (2 * knee);
  return amount * over;
}

/** Below -120 dB there is nothing to turn down. */
const SILENCE = 1e-6;

/**
 * Follows the peaks of all sides together, so a loud sound on one side doesn't
 * move the other, and turns them down by the same amount. It doesn't look
 * ahead, so it adds no delay.
 */
export class CompressorCore {
  /** In dB, from 0 up. */
  reduction = 0;

  constructor(private readonly sampleRate: number) {}

  process(input: readonly Float32Array[], output: readonly Float32Array[], settings: CompressorCurve & CompressorTiming): void {
    const attack = Math.exp(-1 / (settings.attack * this.sampleRate));
    const release = Math.exp(-1 / (settings.release * this.sampleRate));
    const length = output[0]?.length ?? 0;
    let { reduction } = this;
    for (let i = 0; i < length; i++) {
      let peak = 0;
      for (const side of input) peak = Math.max(peak, Math.abs(side[i]!));
      const target = peak > SILENCE ? reductionFor(20 * Math.log10(peak), settings) : 0;
      reduction = target + (reduction - target) * (target > reduction ? attack : release);
      const gain = 10 ** (-reduction / 20);
      for (let side = 0; side < output.length; side++) output[side]![i] = (input[side]?.[i] ?? 0) * gain;
    }
    this.reduction = reduction < 1e-4 ? 0 : reduction;
  }
}
