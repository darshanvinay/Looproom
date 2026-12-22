import { beforeEach, describe, expect, it } from 'vitest';
import { FakeAudioContext, FakeGain, type FakeNode } from '../testing/fakes';
import { Mixer } from './mixer';
import { MASTER_ID, audibleChannels, type ChannelConfig } from './mixerConfig';
import { Patch } from './patch';

const channel = (id: string, change: Partial<ChannelConfig> = {}): ChannelConfig => ({ id, volume: 1, pan: 0, muted: false, soloed: false, effects: [], ...change });
const master = { volume: 1, effects: [] };

describe('Mixer', () => {
  let context: FakeAudioContext;
  let mixer: Mixer;
  beforeEach(() => {
    context = new FakeAudioContext();
    mixer = new Mixer(context.asReal(), context.destination as unknown as AudioNode);
  });
  const nodeCount = () => context.gains.length + context.panners.length;
  const input = (id: string) => mixer.inputOf(id) as unknown as FakeNode;

  it('makes nodes for new channels only, and keeps the others', () => {
    mixer.update({ master, channels: [channel('a'), channel('b')] });
    const [a, count] = [input('a'), nodeCount()];
    mixer.update({ master, channels: [channel('b', { volume: 0.2, pan: 1 }), channel('a', { muted: true })] });
    expect(input('a')).toBe(a);
    expect(nodeCount()).toBe(count);
  });

  it('touches only settings that changed, so a running glide is not restarted', () => {
    mixer.update({ master, channels: [channel('a'), channel('b')] });
    mixer.update({ master, channels: [channel('a', { volume: 0.5 }), channel('b')] });
    expect(context.gains.filter((g) => g.gain.events.length > 0)).toHaveLength(1);
    expect(context.panners.every((p) => p.pan.events.length === 0)).toBe(true);
  });

  it('disconnects a deleted channel, meter included', () => {
    mixer.watchLevels();
    const before = [...context.gains, ...context.panners, ...context.splitters];
    mixer.update({ master, channels: [channel('a')] });
    const added = [...context.gains, ...context.panners, ...context.splitters].filter((n) => !before.includes(n as FakeGain));
    expect(added.every((n) => n.isConnected)).toBe(true);
    mixer.update({ master, channels: [] });
    expect(added.every((n) => !n.isConnected)).toBe(true);
    expect(mixer.inputOf('a')).toBe(mixer.inputOf(MASTER_ID));
  });

  it('meters only while someone watches, including channels added meanwhile', () => {
    mixer.update({ master, channels: [channel('a')] });
    expect(mixer.levelsOf('a')).toBeNull();
    const [first, second] = [mixer.watchLevels(), mixer.watchLevels()];
    mixer.update({ master, channels: [channel('a'), channel('b')] });
    expect(mixer.levelsOf('b')).toEqual({ left: 0, right: 0 });
    first();
    first(); // twice is harmless
    expect(mixer.levelsOf('a')).not.toBeNull();
    second();
    expect(mixer.levelsOf('a')).toBeNull();
    expect(context.splitters.every((s) => !s.isConnected)).toBe(true);
  });
});

it('a Patch has one cable, and leaves it alone when nothing changes', () => {
  const [from, a, b] = [new FakeGain(), new FakeGain(), new FakeGain()];
  const patch = new Patch(from as unknown as AudioNode);
  const to = (node: FakeNode | null) => patch.connectTo(node as unknown as AudioNode | null);
  to(a);
  to(a);
  to(b);
  expect([...from.connections]).toEqual([b]);
  to(null);
  expect(from.isConnected).toBe(false);
});

it('mute wins over solo, and a solo silences the rest', () => {
  const heard = (...channels: ChannelConfig[]) => [...audibleChannels(channels)];
  expect(heard(channel('a'), channel('b', { muted: true }))).toEqual(['a']);
  expect(heard(channel('a'), channel('b', { soloed: true }), channel('c', { soloed: true }))).toEqual(['b', 'c']);
  expect(heard(channel('a'), channel('b', { soloed: true, muted: true }))).toEqual([]);
});
