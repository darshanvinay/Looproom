import { OfflineAudioContext as RenderContext } from 'node-web-audio-api';
import { describe, expect, it } from 'vitest';
import { createEffectConfig, withSettings, type EffectConfig, type EffectType } from './effectConfig';
import { EffectChain } from './effectChain';
import { eqFilters, responseOf } from './filters';

/** Real audio through real effects: what comes out has to be different in the right way. */

const RATE = 48000;
const LENGTH = RATE / 2;

const effect = (type: EffectType, settings: Record<string, number | string> = {}, id: string = type): EffectConfig =>
  withSettings(createEffectConfig(id, type), settings);

const sine = (frequency: number, level: number) =>
  Float32Array.from({ length: LENGTH }, (_, i) => level * Math.sin((2 * Math.PI * frequency * i) / RATE));

async function through(effects: readonly EffectConfig[], sound: Float32Array<ArrayBuffer>): Promise<Float32Array> {
  const context = new RenderContext(1, LENGTH, RATE) as unknown as OfflineAudioContext;
  const buffer = context.createBuffer(1, LENGTH, RATE);
  buffer.copyToChannel(sound, 0);
  const source = context.createBufferSource();
  source.buffer = buffer;
  const chain = new EffectChain(context, source, effects);
  chain.output.connect(context.destination);
  source.start();
  const out = new Float32Array(LENGTH);
  (await context.startRendering()).copyFromChannel(out, 0);
  return out;
}

/** Level of one frequency in the second half, when filters have settled. */
function levelAt(samples: Float32Array, frequency: number): number {
  const from = LENGTH / 2;
  let [re, im] = [0, 0];
  for (let i = from; i < LENGTH; i++) {
    const angle = (2 * Math.PI * frequency * i) / RATE;
    re += samples[i]! * Math.cos(angle);
    im += samples[i]! * Math.sin(angle);
  }
  return (2 * Math.hypot(re, im)) / (LENGTH - from);
}
const db = (ratio: number) => 20 * Math.log10(ratio);
const peak = (samples: Float32Array) => samples.slice(LENGTH / 2).reduce((max, s) => Math.max(max, Math.abs(s)), 0);

describe('EQ', () => {
  it('changes nothing at its initial settings', async () => {
    const sound = sine(440, 0.5);
    const out = await through([effect('eq')], sound);
    expect(Math.max(...out.map((s, i) => Math.abs(s - sound[i]!)))).toBeLessThan(1e-4);
  });

  it('raises the band it is told to, and leaves the rest', async () => {
    const boost = effect('eq', { mid2Frequency: 1000, mid2Gain: 12, mid2Q: 4 });
    expect(db(levelAt(await through([boost], sine(1000, 0.1)), 1000) / 0.1)).toBeCloseTo(12, 1);
    expect(Math.abs(db(levelAt(await through([boost], sine(100, 0.1)), 100) / 0.1))).toBeLessThan(0.2);
  });

  it('does to every frequency what its curve shows', async () => {
    const settings = {
      lowCut: 60, lowFrequency: 150, lowGain: 6, mid1Frequency: 400, mid1Gain: -9, mid1Q: 2, mid2Gain: 5, mid2Q: 0.5,
      mid3Frequency: 4000, mid3Gain: -4, mid3Q: 6, highFrequency: 8000, highGain: -12, highCut: 14000,
    };
    const eq = effect('eq', settings);
    if (eq.type !== 'eq') throw new Error();
    for (const frequency of [40, 100, 200, 400, 1000, 2400, 4000, 8000, 12000, 16000]) {
      const measured = db(levelAt(await through([eq], sine(frequency, 0.1)), frequency) / 0.1);
      expect(responseOf(eqFilters(eq.settings), frequency, RATE), `${frequency} Hz`).toBeCloseTo(measured, 1);
    }
  });
});

describe('distortion', () => {
  const harmonics = (out: Float32Array) => [2, 3].map((n) => levelAt(out, 200 * n) / levelAt(out, 200));

  it('adds harmonics, more of them with more drive', async () => {
    const [clean, some, lots] = await Promise.all([0, 12, 30].map((drive) => through([effect('distortion', { drive })], sine(200, 0.2))));
    expect(harmonics(clean!)[1]).toBeLessThan(0.01);
    expect(harmonics(some!)[1]).toBeGreaterThan(0.02);
    expect(harmonics(lots!)[1]).toBeGreaterThan(0.2);
  });

  it('sounds different in each shape: only tape is uneven', async () => {
    const [soft, tape, hard] = await Promise.all(
      ['soft', 'tape', 'hard'].map((shape) => through([effect('distortion', { drive: 18, shape })], sine(200, 0.3))),
    );
    expect(harmonics(tape!)[0]).toBeGreaterThan(0.03);
    expect(harmonics(soft!)[0]).toBeLessThan(0.001);
    expect(harmonics(hard!)[0]).toBeLessThan(0.001);
    expect(harmonics(hard!)[1]).not.toBeCloseTo(harmonics(soft!)[1]!, 2);
    // No constant offset left over from the uneven shape.
    const tail = tape!.slice(LENGTH / 2);
    expect(Math.abs(tail.reduce((sum, s) => sum + s, 0) / tail.length)).toBeLessThan(0.005);
  });

  it('leaves the sound alone at 0% mix, even when it is loud', async () => {
    const out = await through([effect('distortion', { drive: 36, mix: 0 })], sine(200, 3));
    expect(peak(out)).toBeCloseTo(3, 1);
    expect(harmonics(out)[1]).toBeLessThan(0.001);
  });

  it('keeps both sides in time, so a half mix does not cancel high notes', async () => {
    // 6 kHz: a lag of 4 samples between the sides would already silence it.
    const quiet = 0.01;
    const [dry, wet, half] = await Promise.all([0, 1, 0.5].map((mix) => through([effect('distortion', { drive: 0, mix })], sine(6000, quiet))));
    const level = (out: Float32Array) => levelAt(out, 6000);
    expect(level(half!)).toBeCloseTo((level(dry!) + level(wet!)) / 2, 4);
    expect(level(half!)).toBeGreaterThan(quiet * 0.8);
  });

  it('softens the top with tone, and sets the level with output', async () => {
    const [plain, dark, quiet] = await Promise.all(
      [['mix', 1], ['tone', 500], ['output', -12]].map(([name, value]) => through([effect('distortion', { drive: 24, [name!]: value! })], sine(1000, 0.3))),
    );
    expect(levelAt(dark!, 3000)).toBeLessThan(levelAt(plain!, 3000) * 0.1);
    expect(db(peak(quiet!) / peak(plain!))).toBeCloseTo(-12, 1);
  });
});

describe('a chain', () => {
  const cut = effect('eq', { mid2Gain: -18, mid2Q: 0.5 });
  const drive = effect('distortion', { drive: 24 });

  it('passes the sound through in order', async () => {
    const sound = sine(1000, 0.3);
    const third = (out: Float32Array) => levelAt(out, 3000) / levelAt(out, 1000);
    const [cutFirst, driveFirst] = await Promise.all([through([cut, drive], sound), through([drive, cut], sound)]);
    // Turned down first, there is less to distort.
    expect(third(cutFirst)).toBeLessThan(third(driveFirst) / 2);
  });

  it('goes around an effect that is off', async () => {
    const sound = sine(1000, 0.3);
    const out = await through([{ ...drive, enabled: false }, { ...cut, enabled: false }], sound);
    expect(Math.max(...out.map((s, i) => Math.abs(s - sound[i]!)))).toBeLessThan(1e-6);
  });
});
