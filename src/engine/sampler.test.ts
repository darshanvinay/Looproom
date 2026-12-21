import { describe, expect, it, vi } from 'vitest';
import { createSamplerSettings, playbackRate, zoneFor, type SamplerSettings } from './instrumentConfig';
import { Sampler } from './sampler';
import { FakeAudioContext, FakeNode } from './testing/fakes';

const settle = () => new Promise((resolve) => setTimeout(resolve));

async function setup(change: Partial<SamplerSettings> = {}) {
  const context = new FakeAudioContext();
  const load = vi.fn(async (sample: string) => ({ sample }) as unknown as AudioBuffer);
  const settings = { ...createSamplerSettings('a.wav'), ...change };
  const sampler = new Sampler(context.asReal(), new FakeNode() as unknown as AudioNode, settings, load);
  await settle();
  return { context, sampler, load, settings };
}

describe('pitch mapping', () => {
  it('doubles the speed per octave above the root note', () => {
    expect([48, 60, 72].map((p) => playbackRate(p, 60))).toEqual([0.5, 1, 2]);
    expect(playbackRate(61, 60)).toBeCloseTo(1.05946, 5);
  });

  it('finds the zone for a key and velocity', () => {
    const [whole] = createSamplerSettings('a').zones;
    const soft = { ...whole!, highVelocity: 63 };
    const loud = { ...whole!, lowVelocity: 64, highPitch: 59 };
    expect(zoneFor([soft, loud], 50, 63)).toBe(soft);
    expect(zoneFor([soft, loud], 50, 64)).toBe(loud);
    expect(zoneFor([soft, loud], 60, 64)).toBeUndefined();
  });
});

describe('Sampler', () => {
  it('plays the sample at the right time, speed and level, then releases it', async () => {
    const { context, sampler } = await setup({ zones: [{ ...createSamplerSettings('a.wav').zones[0]!, rootPitch: 48 }] });
    sampler.play(60, 127, 2, 0.5);
    sampler.play(60, 64, 2, 0.5);
    const [loud, soft] = context.sources;
    expect(loud).toMatchObject({ startTime: 2, buffer: { sample: 'a.wav' } });
    expect(loud!.playbackRate.value).toBe(2);
    expect(loud!.stopTime).toBeGreaterThan(2.5);
    const peak = (i: number) => (context.gains[i]!.gain.events.find((e) => e.type === 'ramp') as { value: number }).value;
    expect(peak(1)).toBeCloseTo(1);
    expect(peak(2)).toBeLessThan(0.3);
    loud!.finish();
    soft!.finish();
    expect(sampler.activeVoiceCount).toBe(0);
    expect(context.sources.some((s) => s.isConnected)).toBe(false);
  });

  it('holds a note from note-on to note-off', async () => {
    const { context, sampler } = await setup();
    sampler.noteOn(60, 100, 0);
    expect(context.sources[0]!.stopTime).toBeNull();
    sampler.noteOff(61, 1);
    expect(context.sources[0]!.stopTime).toBeNull();
    sampler.noteOff(60, 1);
    expect(context.sources[0]!.stopTime).toBeGreaterThan(1);
  });

  it('ignores the note length when set to play to the end, but not stopAll', async () => {
    const { context, sampler } = await setup({ oneShot: true });
    sampler.play(60, 100, 0, 0.1);
    sampler.noteOff(60, 0.1);
    sampler.retime(0, 2);
    expect(context.sources[0]!.stopTime).toBeNull();
    context.currentTime = 1;
    sampler.stopAll();
    expect(context.sources[0]!.stopTime).toBeCloseTo(1.015);
  });

  it('loads each sample once and only what its settings use', async () => {
    const { context, sampler, load, settings } = await setup();
    sampler.setSettings({ ...settings, release: 1 });
    expect(load).toHaveBeenCalledTimes(1);
    sampler.setSettings(createSamplerSettings('b.wav'));
    sampler.play(60, 100, 0, 1);
    expect(context.sources).toHaveLength(0); // b isn't there yet
    await settle();
    sampler.play(60, 100, 0, 1);
    expect(context.sources[0]!.buffer).toEqual({ sample: 'b.wav' });
  });

  it('dispose() cuts off its notes and leaves nothing connected', async () => {
    const { context, sampler } = await setup();
    sampler.noteOn(60, 100, 0);
    sampler.dispose();
    expect(context.sources[0]!.isConnected).toBe(false);
    expect(context.gains.some((g) => g.isConnected)).toBe(false);
  });
});
