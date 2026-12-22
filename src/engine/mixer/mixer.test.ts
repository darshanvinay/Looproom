import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeAudioContext, FakeGain, type FakeNode } from '../testing/fakes';
import { SETTLE_MS } from './effects/crossfade';
import { Mixer } from './mixer';
import { MASTER_ID, heardChannels, openPaths, type ChannelConfig, type SendConfig } from './mixerConfig';
import { Patch } from './patch';

const channel = (id: string, change: Partial<ChannelConfig> = {}): ChannelConfig => ({ id, volume: 1, pan: 0, muted: false, soloed: false, effects: [], sends: [], ...change });
const master = { volume: 1, effects: [] };

describe('Mixer', () => {
  let context: FakeAudioContext;
  let mixer: Mixer;
  beforeEach(() => {
    vi.useFakeTimers();
    context = new FakeAudioContext();
    mixer = new Mixer(context.asReal(), context.destination as unknown as AudioNode);
  });
  afterEach(() => void vi.useRealTimers());
  const nodeCount = () => context.gains.length + context.panners.length;
  const input = (id: string) => mixer.inputOf(id) as unknown as FakeNode;

  it('makes nodes for new channels only, and keeps the others', () => {
    mixer.update({ master, sends: [], channels: [channel('a'), channel('b')] });
    const [a, count] = [input('a'), nodeCount()];
    mixer.update({ master, sends: [], channels: [channel('b', { volume: 0.2, pan: 1 }), channel('a', { muted: true })] });
    expect(input('a')).toBe(a);
    expect(nodeCount()).toBe(count);
  });

  it('touches only settings that changed, so a running glide is not restarted', () => {
    mixer.update({ master, sends: [], channels: [channel('a'), channel('b')] });
    mixer.update({ master, sends: [], channels: [channel('a', { volume: 0.5 }), channel('b')] });
    expect(context.gains.filter((g) => g.gain.events.length > 0)).toHaveLength(1);
    expect(context.panners.every((p) => p.pan.events.length === 0)).toBe(true);
  });

  it('fades a deleted channel out, then disconnects it, meter included', () => {
    mixer.watchLevels();
    const before = [...context.gains, ...context.panners, ...context.splitters];
    mixer.update({ master, sends: [], channels: [channel('a')] });
    const added = [...context.gains, ...context.panners, ...context.splitters].filter((n) => !before.includes(n as FakeGain));
    expect(added.every((n) => n.isConnected)).toBe(true);
    mixer.update({ master, sends: [], channels: [] });
    expect(added.some((n) => n.isConnected)).toBe(true);
    vi.advanceTimersByTime(SETTLE_MS);
    expect(added.every((n) => !n.isConnected)).toBe(true);
    expect(mixer.inputOf('a')).toBe(mixer.inputOf(MASTER_ID));
  });

  describe('sends', () => {
    const wet = channel('wet');
    const feeding = (amount: number, change = {}) => channel('a', { sends: [{ id: 'wet', amount }], ...change });
    /** Levels of the connections into the send channel. */
    const levels = () => context.gains.filter((g) => mixer.inputOf('wet') !== mixer.inputOf(MASTER_ID) && g.connections.has(input('wet'))).map((g) => g.gain.value);

    it('connect once per channel, follow the amount, and go when it is zero', () => {
      mixer.update({ master, channels: [feeding(0.3), channel('b')], sends: [wet] });
      expect(levels()).toEqual([0.3]);
      const count = nodeCount();
      mixer.update({ master, channels: [feeding(0.6), channel('b')], sends: [wet] });
      expect(levels()).toEqual([0.6]);
      expect(nodeCount()).toBe(count);
      mixer.update({ master, channels: [channel('a'), channel('b')], sends: [wet] });
      expect(levels()).toEqual([0]);
      vi.advanceTimersByTime(SETTLE_MS);
      expect(levels()).toEqual([]);
    });

    it('keep one connection when an amount goes to zero and back quickly', () => {
      mixer.update({ master, channels: [feeding(0.3)], sends: [wet] });
      mixer.update({ master, channels: [channel('a')], sends: [wet] });
      mixer.update({ master, channels: [feeding(0.2)], sends: [wet] });
      vi.advanceTimersByTime(SETTLE_MS * 2);
      expect(levels()).toEqual([0.2]);
    });

    it('find the send again after it is deleted and brought back', () => {
      mixer.update({ master, channels: [feeding(0.3)], sends: [wet] });
      mixer.update({ master, channels: [channel('a')], sends: [] });
      mixer.update({ master, channels: [feeding(0.3)], sends: [wet] });
      expect(levels()).toEqual([0.3]);
      vi.advanceTimersByTime(SETTLE_MS);
      expect(levels()).toEqual([0.3]);
    });

    it('leave nothing connected after dispose(), even while fading out', () => {
      mixer.update({ master, channels: [feeding(0.3)], sends: [wet] });
      mixer.update({ master, channels: [channel('a')], sends: [] });
      mixer.dispose();
      vi.runAllTimers();
      expect(context.nodes.filter((n) => n.isConnected)).toEqual([]);
    });
  });

  it('meters only while someone watches, including channels added meanwhile', () => {
    mixer.update({ master, sends: [], channels: [channel('a')] });
    expect(mixer.levelsOf('a')).toBeNull();
    const [first, second] = [mixer.watchLevels(), mixer.watchLevels()];
    mixer.update({ master, sends: [], channels: [channel('a'), channel('b')] });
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

describe('openPaths', () => {
  const send = (id: string, change: Partial<SendConfig> = {}): SendConfig => channel(id, change);
  const to = (...ids: string[]) => ({ sends: ids.map((id) => ({ id, amount: 0.5 })) });
  /** Every open connection, written as "from>to". */
  const open = (channels: ChannelConfig[], sends: SendConfig[] = []) => {
    const { toMaster, toSend } = openPaths({ channels, sends });
    return [
      ...[...toMaster].map((id) => `${id}>master`),
      ...channels.flatMap((c) => c.sends.filter((s) => toSend(c.id, s.id)).map((s) => `${c.id}>${s.id}`)),
    ];
  };

  it('lets mute win over solo, and a solo silence the rest', () => {
    expect(open([channel('a'), channel('b', { muted: true })])).toEqual(['a>master']);
    expect(open([channel('a'), channel('b', { soloed: true }), channel('c', { soloed: true })])).toEqual(['b>master', 'c>master']);
    expect(open([channel('a'), channel('b', { soloed: true, muted: true })])).toEqual([]);
  });

  it('opens everything without a solo, and nothing a muted channel feeds', () => {
    expect(open([channel('a', to('r')), channel('b', { ...to('r'), muted: true })], [send('r')])).toEqual(['a>master', 'r>master', 'a>r']);
    expect(open([channel('a', to('r'))], [send('r', { muted: true })])).toEqual(['a>master', 'a>r']);
  });

  it('keeps the sends of a soloed channel, without what others send there', () => {
    const channels = [channel('a', { ...to('r'), soloed: true }), channel('b', to('r', 'd'))];
    expect(open(channels, [send('r'), send('d')])).toEqual(['a>master', 'r>master', 'a>r']);
  });

  it('plays a soloed send alone, with everything sent to it', () => {
    const channels = [channel('a', to('r')), channel('b', to('r', 'd'))];
    expect(open(channels, [send('r', { soloed: true }), send('d')])).toEqual(['r>master', 'a>r', 'b>r']);
    expect([...heardChannels({ channels: [...channels, channel('c')], sends: [send('r', { soloed: true }), send('d')] })]).toEqual(['a', 'b']);
  });

  it('gives a deleted channel no paths', () => {
    expect(openPaths({ channels: [], sends: [] }).toSend('gone', 'r')).toBe(false);
  });
});
