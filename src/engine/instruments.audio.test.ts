import { writeFileSync } from 'node:fs';
import { OfflineAudioContext as RenderContext } from 'node-web-audio-api';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PRESET_GAINS } from './presetGains';
import { DEFAULT_PRESET, SYNTH_PRESETS, type SynthPreset } from './presets';
import { Synth } from './synth';
import { ToneBank } from './tones/toneBank';

/**
 * Every built-in instrument, played for real. With MEASURE=1 it also writes
 * presetGains.ts, which makes them equally loud.
 */

const RATE = 44100;
const NOTES = [48, 60, 72];
const SPACING = 1.6;
const HELD = 0.8;
const MEASURE = process.env.MEASURE === '1';

/** Three notes, one after the other, at full volume without its gain. */
async function render({ settings }: SynthPreset): Promise<Float32Array[]> {
  const context = new RenderContext(2, NOTES.length * SPACING * RATE, RATE) as unknown as OfflineAudioContext;
  const tones = new ToneBank(context);
  const synth = new Synth(context, context.destination, { ...settings, gain: 1 }, tones);
  tones.dispose(); // only what is played is worked out
  NOTES.forEach((pitch, i) => synth.play(pitch, 100, i * SPACING + 0.02, HELD));
  const out = await context.startRendering();
  return [0, 1].map((side) => {
    const samples = new Float32Array(out.length);
    out.copyFromChannel(samples, side);
    return samples;
  });
}

/** Roughly how loud people hear it, in dB: low notes count less, and what matters is the loudest 0.3 s of each note. */
function loudness(sides: readonly Float32Array[]): number {
  const heard = sides.map((samples) => {
    const follow = 1 - Math.exp((-2 * Math.PI * 90) / RATE);
    let low = 0;
    return samples.map((s) => {
      low += follow * (s - low);
      return s - low;
    });
  });
  const window = Math.round(0.3 * RATE);
  const levels = NOTES.map((_, i) => {
    let loudest = 0;
    for (let at = Math.round(i * SPACING * RATE); at + window <= (i + 1) * SPACING * RATE; at += window / 6) {
      let power = 0;
      for (const side of heard) for (let k = Math.round(at); k < at + window; k++) power += side[k]! ** 2;
      loudest = Math.max(loudest, power / window);
    }
    return loudest;
  });
  return 10 * Math.log10(levels.reduce((a, b) => a + b, 0) / levels.length + 1e-12);
}

const peakOf = (sides: readonly Float32Array[]) => Math.max(...sides.map((side) => side.reduce((max, s) => Math.max(max, Math.abs(s)), 0)));
/** One note at normal velocity never gets louder than this, so a chord has room. */
const HIGHEST_PEAK = 0.28;

describe('built-in instruments', () => {
  // Copies of a wave start at random points, which would make every measurement a little different.
  beforeEach(() => {
    let state = 1;
    vi.spyOn(Math, 'random').mockImplementation(() => (state = (state * 48271) % 2147483647) / 2147483647);
  });
  afterEach(() => void vi.restoreAllMocks());

  it('all sound, end, and are about equally loud', async () => {
    const target = loudness(await render(DEFAULT_PRESET));
    const gains: Record<string, number> = {};
    const wrong: string[] = [];
    for (const preset of SYNTH_PRESETS) {
      const sides = await render(preset);
      if (sides.some((side) => side.some((s) => !Number.isFinite(s)))) wrong.push(`${preset.id} is broken`);
      const level = loudness(sides);
      if (level < target - 40) wrong.push(`${preset.id} is silent`);
      const wanted = Math.min(10 ** ((target - level) / 20), HIGHEST_PEAK / peakOf(sides), 8);
      gains[preset.id] = Math.round(wanted * 100) / 100;
      const gain = preset.settings.gain ?? 1;
      const off = 20 * Math.log10(gain / wanted);
      // The plain sounds from before keep the level they have in people's projects.
      if (Math.abs(off) > (preset.settings.gain === undefined ? 9 : 2)) wrong.push(`${preset.id} is ${off.toFixed(1)} dB off`);
    }
    if (MEASURE) {
      const entries = Object.entries(gains).filter(([id]) => !KEEP.has(id));
      writeFileSync(new URL('./presetGains.ts', import.meta.url), fileOf(entries));
      return;
    }
    expect(wrong).toEqual([]);
    expect(Object.keys(PRESET_GAINS).sort()).toEqual(SYNTH_PRESETS.filter((p) => !KEEP.has(p.id)).map((p) => p.id).sort());
  }, 120_000);
});

/** Made before instruments were measured. */
const KEEP = new Set(['basic', 'piano', 'pad', 'lead', 'sub-bass', 'pluck']);

const fileOf = (entries: readonly (readonly [string, number])[]) => `/**
 * What each instrument is multiplied by to be as loud as the plain synth.
 * Written by \`npm run measure:instruments\`; run it again after changing a preset.
 */
export const PRESET_GAINS: Readonly<Record<string, number>> = {
${entries.map(([id, gain]) => `  '${id}': ${gain},`).join('\n')}
};
`;
