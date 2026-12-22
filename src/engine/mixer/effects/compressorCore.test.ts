import { describe, expect, it } from 'vitest';
import { CompressorCore, reductionFor } from './compressorCore';

/** The code that runs on the audio thread, run here on real samples. */

const RATE = 48000;
const settings = { threshold: -20, ratio: 4, knee: 0, attack: 0.005, release: 0.1 };
const db = (level: number) => 20 * Math.log10(level);
const fromDb = (level: number) => 10 ** (level / 20);
const sine = (level: number, seconds = 0.5) =>
  Float32Array.from({ length: RATE * seconds }, (_, i) => level * Math.sin((2 * Math.PI * 1000 * i) / RATE));

/** In blocks of 128, as the browser calls it. */
function run(input: Float32Array[], change = {}, core = new CompressorCore(RATE)): Float32Array[] {
  const output = input.map((side) => new Float32Array(side.length));
  for (let from = 0; from < input[0]!.length; from += 128) {
    const block = (sides: Float32Array[]) => sides.map((side) => side.subarray(from, from + 128));
    core.process(block(input), block(output), { ...settings, ...change });
  }
  return output;
}
const peakAtEnd = (samples: Float32Array) => samples.slice(-RATE / 100).reduce((max, s) => Math.max(max, Math.abs(s)), 0);

describe('CompressorCore', () => {
  it('narrows the distance between loud and quiet by the ratio', () => {
    const [loud, louder] = [-12, 0].map((level) => db(peakAtEnd(run([sine(fromDb(level))])[0]!)));
    // 12 dB apart going in, 3 dB coming out. A little less is taken off a wave than off its peak.
    expect(louder! - loud!).toBeCloseTo(3, 0);
    expect(loud!).toBeGreaterThan(-18.5);
    expect(loud!).toBeLessThan(-16);
  });

  it('leaves sound under the threshold exactly as it was, with no delay', () => {
    const quiet = sine(fromDb(-30));
    expect(run([quiet])[0]).toEqual(quiet);
  });

  it('lets the start of a loud sound through for as long as the attack', () => {
    const gainAfter = (attack: number, seconds: number) => {
      const steady = new Float32Array(RATE / 4).fill(1);
      return db(run([steady], { attack })[0]![Math.round(seconds * RATE)]!);
    };
    expect(gainAfter(0.02, 0.0001)).toBeGreaterThan(-0.2);
    expect(gainAfter(0.02, 0.02)).toBeCloseTo(-15 * 0.632, 0);
    expect(gainAfter(0.001, 0.02)).toBeCloseTo(-15, 1);
  });

  it('recovers at the speed of the release', () => {
    const core = new CompressorCore(RATE);
    run([new Float32Array(RATE / 4).fill(1)], {}, core);
    expect(core.reduction).toBeCloseTo(15, 1);
    run([new Float32Array(RATE * 0.1)], {}, core);
    expect(core.reduction).toBeCloseTo(15 * 0.368, 1);
    run([new Float32Array(RATE * 2)], {}, core);
    expect(core.reduction).toBe(0);
  });

  it('turns both sides down together, so the sound does not wander', () => {
    const [left, right] = run([sine(1), sine(0.05)]);
    expect(peakAtEnd(right!) / 0.05).toBeCloseTo(peakAtEnd(left!), 2);
  });

  it('copes with nothing plugged in', () => {
    const output = [new Float32Array(128).fill(1), new Float32Array(128).fill(1)];
    new CompressorCore(RATE).process([], output, settings);
    expect(output.every((side) => side.every((s) => s === 0))).toBe(true);
  });
});

describe('reductionFor', () => {
  it('starts gradually with a knee, and meets the straight lines at both ends', () => {
    const curve = { threshold: -20, ratio: 4, knee: 10 };
    expect(reductionFor(-25, curve)).toBe(0);
    expect(reductionFor(-20, curve)).toBeCloseTo(0.9375);
    expect(reductionFor(-15, curve)).toBeCloseTo(3.75);
    expect(reductionFor(-15, { ...curve, knee: 0 })).toBeCloseTo(3.75);
    expect(reductionFor(0, { ...curve, ratio: 1 })).toBe(0);
  });
});
