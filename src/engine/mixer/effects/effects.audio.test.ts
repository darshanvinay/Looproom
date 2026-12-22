import { OfflineAudioContext as RenderContext } from 'node-web-audio-api';
import { describe, expect, it } from 'vitest';
import { createEffectConfig, withSettings, type EffectConfig, type EffectType } from './effectConfig';
import { EffectChain } from './effectChain';
import { renderRoom } from './room';
import { eqFilters, responseOf } from './filters';

/** Real audio through real effects: what comes out has to be different in the right way. */

const RATE = 48000;
const LENGTH = RATE / 2;

const effect = (type: EffectType, settings: Record<string, number | string> = {}, id: string = type): EffectConfig =>
  withSettings(createEffectConfig(id, type), settings);

const sine = (frequency: number, level: number) =>
  Float32Array.from({ length: LENGTH }, (_, i) => level * Math.sin((2 * Math.PI * frequency * i) / RATE));

/** The left side. */
const through = async (effects: readonly EffectConfig[], sound: Float32Array<ArrayBuffer>) => (await bothSides(effects, sound))[0];

async function bothSides(effects: readonly EffectConfig[], sound: Float32Array<ArrayBuffer>, bpm = 120): Promise<[Float32Array, Float32Array]> {
  const context = new RenderContext(2, LENGTH, RATE) as unknown as OfflineAudioContext;
  const buffer = context.createBuffer(1, LENGTH, RATE);
  buffer.copyToChannel(sound, 0);
  const source = context.createBufferSource();
  source.buffer = buffer;
  const chain = new EffectChain(context, source, effects, bpm);
  chain.output.connect(context.destination);
  source.start();
  const out = await context.startRendering();
  const side = (index: number) => {
    const samples = new Float32Array(LENGTH);
    out.copyFromChannel(samples, index);
    return samples;
  };
  return [side(0), side(1)];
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

/** A click, half as loud as can be. */
const click = () => {
  const sound = new Float32Array(LENGTH);
  sound[0] = 0.5;
  return sound;
};
/** Loudest sample within 5 ms of a time in seconds. */
const near = (samples: Float32Array, seconds: number) =>
  samples.slice(Math.max(0, Math.round((seconds - 0.005) * RATE)), Math.round((seconds + 0.005) * RATE)).reduce((max, s) => Math.max(max, Math.abs(s)), 0);

describe('delay', () => {
  const open = { mix: 0.5, lowCut: 20, highCut: 20000 };

  it('repeats the sound in time with the tempo, quieter each time', async () => {
    // A sixteenth at 150 BPM is 0.1 s.
    const [out] = await bothSides([effect('delay', { ...open, time: '1/16', feedback: 0.5 })], click(), 150);
    expect([0, 0.1, 0.2, 0.3].map((t) => near(out, t))).toEqual([0.5, 0.5, 0.25, 0.125].map((v) => expect.closeTo(v, 3)));
    expect(near(out, 0.05)).toBeLessThan(1e-4);
    const at = out.findIndex((s, i) => i > 10 && Math.abs(s) > 0.1);
    expect(at / RATE).toBeCloseTo(0.1, 4);
  });

  it('makes each echo duller than the last with a high cut', async () => {
    const [out] = await bothSides([effect('delay', { ...open, time: 'free', freeTime: 0.1, feedback: 0.9, highCut: 1000 })], click());
    expect(near(out, 0.1)).toBeLessThan(0.1);
    expect(near(out, 0.2)).toBeLessThan(near(out, 0.1) * 0.75); // more than the feedback takes
  });

  it('bounces from left to right with ping-pong', async () => {
    const [left, right] = await bothSides([effect('delay', { ...open, time: 'free', freeTime: 0.1, feedback: 0.5, pingPong: 'on' })], click());
    expect([0.1, 0.2, 0.3].map((t) => near(left, t) > 0.01)).toEqual([true, false, true]);
    expect([0.1, 0.2, 0.3].map((t) => near(right, t) > 0.01)).toEqual([false, true, false]);
  });

  it('keeps the sound itself as it was up to half, and drops it at full mix', async () => {
    const heard = async (mix: number) => near(await through([effect('delay', { ...open, mix })], click()), 0);
    expect(await heard(0.3)).toBeCloseTo(0.5, 4);
    expect(await heard(1)).toBeCloseTo(0, 4);
  });
});

describe('reverb', () => {
  const wet = { mix: 1, lowCut: 20 };
  const loudness = (samples: Float32Array, from: number, to: number) => {
    const part = samples.slice(from * RATE, to * RATE);
    return Math.sqrt(part.reduce((sum, s) => sum + s * s, 0) / part.length);
  };

  it('rings on after the sound, for as long as its decay says', async () => {
    const [short] = await bothSides([effect('reverb', { ...wet, decay: 0.3, damping: 0 })], click());
    // 60 dB in 0.3 s is 20 dB in 0.1 s.
    expect(db(loudness(short, 0.1, 0.12) / loudness(short, 0.2, 0.22))).toBeCloseTo(20, -0.5);
    expect(loudness(short, 0.35, 0.45)).toBeLessThan(1e-6);
    const [long] = await bothSides([effect('reverb', { ...wet, decay: 3, damping: 0 })], click());
    expect(loudness(long, 0.35, 0.45)).toBeGreaterThan(1e-4);
  });

  it('is wide, waits for its pre-delay, and leaves the level alone', async () => {
    const [left, right] = await bothSides([effect('reverb', { ...wet, decay: 0.3, preDelay: 0.1 })], click());
    expect(loudness(left, 0, 0.095)).toBeLessThan(1e-6);
    expect(left.some((s, i) => Math.abs(s - right[i]!) > 1e-3)).toBe(true);
    const energy = (samples: Float32Array) => Math.sqrt(samples.reduce((sum, s) => sum + s * s, 0));
    expect(energy(left)).toBeCloseTo(0.5, 1);
  });

  it('dies away sooner at the top with damping', () => {
    const top = (damping: number) => {
      const [side] = renderRoom({ size: 0.5, decay: 0.4, preDelay: 0, damping }, RATE);
      // Differences between neighbours are mostly high notes.
      const part = side.slice(0.2 * RATE, 0.3 * RATE);
      return loudness(part.map((s, i) => s - (part[i - 1] ?? s)), 0, 0.1) / loudness(part, 0, 0.1);
    };
    expect(top(1)).toBeLessThan(top(0) * 0.5);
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
