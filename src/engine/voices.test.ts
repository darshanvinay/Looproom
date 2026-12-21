import { describe, expect, it } from 'vitest';
import { VoiceSet } from './voices';
import { FakeAudioContext, FakeNode } from './testing/fakes';

const buffer = {} as AudioBuffer;

function setup() {
  const context = new FakeAudioContext();
  const output = new FakeNode();
  const voices = new VoiceSet(context as unknown as BaseAudioContext, output as unknown as AudioNode);
  return { context, output, voices };
}

describe('VoiceSet', () => {
  it('schedules a source at the exact time through a per-voice gain', () => {
    const { context, output, voices } = setup();
    voices.play(buffer, 1.25, 0.5);
    const source = context.sources[0]!;
    const gain = context.gains[0]!;
    expect(source.startTime).toBe(1.25);
    expect(source.buffer).toBe(buffer);
    expect(gain.gain.value).toBe(0.5);
    expect(source.connections.has(gain)).toBe(true);
    expect(gain.connections.has(output)).toBe(true);
    expect(voices.activeCount).toBe(1);
  });

  it('disconnects nodes when a voice finishes naturally', () => {
    const { context, voices } = setup();
    voices.play(buffer, 0);
    const source = context.sources[0]!;
    source.finish();
    expect(voices.activeCount).toBe(0);
    expect(source.isConnected).toBe(false);
    expect(context.gains[0]!.isConnected).toBe(false);
    expect(source.onended).toBeNull();
  });

  it('stopAll stops and disconnects playing and future voices', async () => {
    const { context, voices } = setup();
    voices.play(buffer, 0);
    voices.play(buffer, 5); // scheduled in the future
    voices.stopAll();
    expect(voices.activeCount).toBe(0);
    expect(context.sources.every((s) => s.stopped && !s.isConnected)).toBe(true);
    expect(context.gains.every((g) => !g.isConnected)).toBe(true);
    // The late `ended` event from stop() must be harmless.
    await Promise.resolve();
    expect(voices.activeCount).toBe(0);
  });

  it('creates a fresh source for every hit (sources are single-use)', () => {
    const { context, voices } = setup();
    voices.play(buffer, 0);
    voices.play(buffer, 0.5);
    expect(context.sources).toHaveLength(2);
  });
});
