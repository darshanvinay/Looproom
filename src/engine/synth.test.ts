import { describe, expect, it } from 'vitest';
import { ENVELOPE, Synth, filterCutoff, velocityToGain } from './synth';
import { FakeAudioContext, FakeNode } from './testing/fakes';

function setup() {
  const context = new FakeAudioContext();
  const destination = new FakeNode();
  const synth = new Synth(context.asReal(), destination as unknown as AudioNode);
  return { context, destination, synth };
}

describe('velocity mapping', () => {
  it('is 0 at 0, 1 at 127 and monotonic', () => {
    expect(velocityToGain(0)).toBe(0);
    expect(velocityToGain(127)).toBe(1);
    expect(velocityToGain(64)).toBeLessThan(velocityToGain(100));
    expect(velocityToGain(500)).toBe(1);
  });

  it('opens the filter with velocity', () => {
    expect(filterCutoff(440, 127)).toBeGreaterThan(filterCutoff(440, 20));
    expect(filterCutoff(10_000, 127)).toBeLessThanOrEqual(18_000);
  });
});

describe('Synth', () => {
  it('schedules a voice at the note pitch, start and length', () => {
    const { context, synth } = setup();
    synth.play(69, 127, 2, 0.5);
    const osc = context.oscillators[0]!;
    expect(osc.startTime).toBe(2);
    expect(osc.frequency.events[0]).toEqual({ type: 'set', value: 440, time: 2 });
    // Stops after the release has died away, not at note-off.
    expect(osc.stopTime).toBeGreaterThan(2.5);
    expect(osc.stopTime).toBeLessThan(2.5 + ENVELOPE.release * 2);
    expect(synth.activeVoiceCount).toBe(1);
  });

  it('shapes the envelope: silent at start, peak scaled by velocity, release at note-off', () => {
    const { context, synth } = setup();
    synth.play(60, 127, 1, 1);
    synth.play(60, 64, 1, 1);
    const [loud, soft] = context.gains.slice(1).map((g) => g.gain.events); // gains[0] is the channel
    expect(loud![0]).toEqual({ type: 'set', value: 0, time: 1 });
    const peak = (events: typeof loud) => events!.find((e) => e.type === 'ramp')!;
    expect(peak(loud).time).toBeCloseTo(1 + ENVELOPE.attack, 12);
    expect(peak(soft).value).toBeLessThan(peak(loud).value);
    expect(loud!.at(-1)).toEqual({ type: 'target', value: 0, time: 2 });
  });

  it('connects osc -> filter -> amp -> channel -> destination', () => {
    const { context, destination, synth } = setup();
    synth.play(60, 100, 0, 1);
    const [channel, amp] = context.gains;
    expect(channel!.connections.has(destination)).toBe(true);
    expect(context.oscillators[0]!.connections.has(context.filters[0]!)).toBe(true);
    expect(context.filters[0]!.connections.has(amp!)).toBe(true);
    expect(amp!.connections.has(channel!)).toBe(true);
  });

  it('disconnects a voice when it ends', () => {
    const { context, synth } = setup();
    synth.play(60, 100, 0, 1);
    context.oscillators[0]!.finish();
    expect(synth.activeVoiceCount).toBe(0);
    expect(context.oscillators[0]!.isConnected).toBe(false);
    expect(context.filters[0]!.isConnected).toBe(false);
  });

  it('stopAll() fades out and stops every voice, including future ones', () => {
    const { context, synth } = setup();
    context.currentTime = 1;
    synth.play(60, 100, 1.05, 1);
    synth.play(64, 100, 3, 1);
    synth.stopAll();
    for (const osc of context.oscillators) {
      expect(osc.stopTime).toBeGreaterThan(1);
      expect(osc.stopTime).toBeLessThan(1.05);
    }
    for (const amp of context.gains.slice(1)) {
      expect(amp.gain.events.at(-1)).toMatchObject({ type: 'target', value: 0, time: 1 });
    }
    context.oscillators.forEach((osc) => osc.finish());
    expect(synth.activeVoiceCount).toBe(0);
  });

  it('skips silent or zero-length notes', () => {
    const { context, synth } = setup();
    synth.play(60, 0, 0, 1);
    synth.play(60, 100, 0, 0);
    expect(context.oscillators).toHaveLength(0);
  });

  it('dispose() releases every voice and the channel', () => {
    const { context, synth } = setup();
    synth.play(60, 100, 0, 1);
    synth.dispose();
    expect(synth.activeVoiceCount).toBe(0);
    expect(context.gains.every((g) => !g.isConnected)).toBe(true);
  });

  it('validates volume', () => {
    const { synth } = setup();
    synth.setVolume(0.5);
    expect(synth.getVolume()).toBe(0.5);
    expect(() => synth.setVolume(-1)).toThrow(RangeError);
  });
});
