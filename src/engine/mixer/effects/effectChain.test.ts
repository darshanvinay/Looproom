import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeAudioContext, FakeGain, FakeWorkletNode, type FakeNode } from '../../testing/fakes';
import { SETTLE_MS, WARM_UP_MS } from './crossfade';
import { createEffectConfig, withSettings, type EffectConfig } from './effectConfig';
import { DIP_MS, EffectChain } from './effectChain';
import { ROOM_DELAY_MS } from './reverb';

/** How effects are connected and cleaned up, with fake nodes and timers. */

const eq = createEffectConfig('e', 'eq');
const drive = createEffectConfig('d', 'distortion');
const delay = createEffectConfig('l', 'delay');
const reverb = createEffectConfig('r', 'reverb');

describe('EffectChain', () => {
  let context: FakeAudioContext;
  let source: FakeGain;
  beforeEach(() => {
    vi.useFakeTimers();
    context = new FakeAudioContext();
    source = new FakeGain();
  });
  afterEach(() => void vi.useRealTimers());

  const create = (...effects: EffectConfig[]) => new EffectChain(context.asReal(), source as unknown as AudioNode, effects, 120);
  const output = (chain: EffectChain) => chain.output as unknown as FakeGain;
  /** Every node the sound passes, by all ways. */
  const reached = (from: FakeNode = source, seen = new Set<FakeNode>()): Set<FakeNode> => {
    for (const next of from.connections) if (!seen.has(next)) reached(next, seen.add(next));
    return seen;
  };
  const connected = () => context.nodes.filter((n) => n.isConnected);
  const isOn = (nodes: readonly FakeNode[]) => nodes.filter((n) => reached().has(n)).length;

  it('is a plain cable without effects', () => {
    const chain = create();
    expect([...reached()]).toEqual([expect.any(FakeGain), output(chain)]);
  });

  it('goes quiet, rewires once for several changes, and comes back', () => {
    const chain = create(eq);
    const { gain } = output(chain);
    chain.update([eq, drive], 120);
    expect(gain.value).toBe(0);
    expect(isOn(context.shapers)).toBe(0);
    chain.update([drive, eq], 120);
    vi.advanceTimersByTime(DIP_MS);
    expect(isOn(context.shapers)).toBe(2);
    expect(gain.value).toBe(0); // warming up
    chain.update([drive], 120);
    expect(isOn(context.filters)).toBe(2); // quiet already, so right away; these are the distortion's
    vi.advanceTimersByTime(WARM_UP_MS);
    expect(gain.value).toBe(1);
    expect(gain.targets.map((t) => t.value)).toEqual([0, 1]);
  });

  it('keeps an effect that only moves, and does not dip for settings', () => {
    const chain = create(eq, drive);
    const count = context.nodes.length;
    chain.update([drive, eq], 120);
    vi.advanceTimersByTime(DIP_MS + WARM_UP_MS);
    expect(context.nodes).toHaveLength(count);
    const { targets } = output(chain).gain;
    targets.length = 0;
    chain.update([drive, withSettings(eq, { lowGain: 6 })], 120);
    expect(targets).toEqual([]);
    expect(context.filters.some((f) => f.gain.targets.at(-1)?.value === 6)).toBe(true);
    expect(context.nodes).toHaveLength(count);
  });

  it('disconnects everything a deleted effect made', () => {
    const chain = create();
    const before = connected();
    chain.update([eq, drive], 120);
    vi.advanceTimersByTime(DIP_MS);
    chain.update([], 120);
    vi.advanceTimersByTime(DIP_MS);
    expect(connected()).toEqual(before);
    expect(reached().size).toBe(2);
  });

  it('crossfades around an effect that is turned off, then unplugs it', () => {
    const chain = create(eq);
    chain.update([{ ...eq, enabled: false }], 120);
    expect(isOn(context.filters)).toBe(7);
    vi.advanceTimersByTime(SETTLE_MS);
    expect(isOn(context.filters)).toBe(0);
    expect(reached()).toContain(output(chain));
    chain.update([eq], 120);
    expect(isOn(context.filters)).toBe(7);
    const heard = () => context.gains.filter((g) => context.filters.some((f) => f.connections.has(g))).map((g) => g.gain.value);
    expect(heard()).toEqual([0]);
    vi.advanceTimersByTime(WARM_UP_MS);
    expect(heard()).toEqual([1]);
  });

  it('stays plugged in when turned off and on again quickly', () => {
    const chain = create(eq);
    chain.update([{ ...eq, enabled: false }], 120);
    chain.update([eq], 120);
    vi.advanceTimersByTime(SETTLE_MS * 2);
    expect(isOn(context.filters)).toBe(7);
  });

  it('replaces only the shaper when the shape of a distortion changes', () => {
    const chain = create(drive);
    chain.update([withSettings(drive, { shape: 'hard' })], 120);
    expect(isOn(context.shapers)).toBe(3); // old, new, and the dry side's
    chain.update([withSettings(drive, { shape: 'tape' })], 120); // changed its mind before that was heard
    expect(isOn(context.shapers)).toBe(3);
    vi.advanceTimersByTime(WARM_UP_MS + SETTLE_MS);
    expect(isOn(context.shapers)).toBe(2);
    expect(context.shapers.filter((s) => s.isConnected)).toHaveLength(2);
  });

  it('leaves nothing connected after dispose(), whatever was going on', () => {
    const others = [delay, reverb, createEffectConfig('c', 'compressor')];
    const chain = create(eq, drive, ...others);
    chain.update([withSettings(drive, { shape: 'tape' }), { ...eq, enabled: false }, createEffectConfig('n', 'eq'), ...others], 90);
    chain.silence();
    chain.dispose();
    vi.runAllTimers();
    expect(connected()).toEqual([]);
    expect(source.isConnected).toBe(false);
  });

  describe('delay', () => {
    const times = () => context.delays.filter((d) => isOn([d])).map((d) => d.delayTime.value);

    it('follows the tempo, with new echoes instead of bending the old ones', () => {
      const chain = create(withSettings(delay, { time: '1/4' }));
      expect(times()).toEqual([0.5]);
      chain.update([withSettings(delay, { time: '1/4' })], 60);
      expect(times()).toEqual([0.5, 1]);
      vi.advanceTimersByTime(WARM_UP_MS + SETTLE_MS);
      expect(times()).toEqual([1]);
      expect(context.delays.every((d) => d.delayTime.targets.length === 0)).toBe(true);
    });

    it('keeps its own time when it is free, and its echoes when the feedback changes', () => {
      const free = withSettings(delay, { time: 'free', freeTime: 0.2 });
      const chain = create(free);
      chain.update([withSettings(free, { feedback: 0.7 })], 60);
      expect(context.delays).toHaveLength(1);
      expect(times()).toEqual([0.2]);
      expect(context.gains.some((g) => g.gain.targets.at(-1)?.value === 0.7)).toBe(true);
    });

    it('forgets its echoes when silenced, and when it has been turned off', () => {
      const chain = create(delay);
      chain.silence();
      vi.advanceTimersByTime(WARM_UP_MS + SETTLE_MS);
      expect(context.delays).toHaveLength(2);
      expect(times()).toHaveLength(1);
      chain.update([{ ...delay, enabled: false }], 120);
      vi.advanceTimersByTime(SETTLE_MS);
      expect(context.delays).toHaveLength(3);
      expect(times()).toHaveLength(0);
    });
  });

  it('works out a new room once, when the knob rests', () => {
    const chain = create(reverb);
    for (const size of [0.6, 0.7, 0.8]) chain.update([withSettings(reverb, { size })], 120);
    expect(context.convolvers).toHaveLength(1);
    vi.advanceTimersByTime(ROOM_DELAY_MS);
    expect(context.convolvers).toHaveLength(2);
    chain.update([withSettings(reverb, { size: 0.8, mix: 1 })], 120);
    vi.runAllTimers();
    expect(context.convolvers).toHaveLength(2);
    expect(context.convolvers.map((c) => [c.isConnected, c.normalize])).toEqual([[false, false], [true, false]]);
  });

  describe('compressor', () => {
    const compressor = createEffectConfig('c', 'compressor');
    const settle = () => vi.advanceTimersByTimeAsync(WARM_UP_MS + SETTLE_MS);
    beforeEach(() => {
      FakeWorkletNode.made = [];
      vi.stubGlobal('AudioWorkletNode', FakeWorkletNode);
      context.audioWorklet = { addModule: vi.fn(async () => {}) };
    });
    afterEach(() => void vi.unstubAllGlobals());

    it('lets sound through until its code has loaded, then compresses with the newest settings', async () => {
      const chain = create(compressor);
      expect(reached()).toContain(output(chain));
      chain.update([withSettings(compressor, { ratio: 8 })], 120);
      await settle();
      const [node] = FakeWorkletNode.made;
      expect(reached()).toContain(node);
      expect(node!.parameters.get('ratio')!.value).toBe(8);
      chain.update([withSettings(compressor, { ratio: 2 })], 120);
      expect(node!.parameters.get('ratio')!.targets.at(-1)!.value).toBe(2);
      create(compressor);
      expect(FakeWorkletNode.made).toHaveLength(2); // no waiting now
      expect(context.audioWorklet!.addModule).toHaveBeenCalledTimes(1);
    });

    it('reports how much it turns down, and ends when it is deleted', async () => {
      const chain = create(compressor);
      await settle();
      const [node] = FakeWorkletNode.made;
      node!.port.onmessage!({ data: 4.5 });
      expect(chain.reductionOf('c')).toBe(4.5);
      chain.update([{ ...compressor, enabled: false }], 120);
      expect(chain.reductionOf('c')).toBe(0);
      expect(create(eq).reductionOf('e')).toBeNull();
      chain.update([], 120);
      await settle();
      expect(node!.port.sent).toHaveLength(1);
      expect(node!.isConnected).toBe(false);
    });

    it('keeps letting sound through if its code cannot be loaded', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      context.audioWorklet = { addModule: async () => Promise.reject(new Error('no')) };
      const chain = create(compressor);
      await settle();
      expect(error).toHaveBeenCalled();
      expect(reached()).toContain(output(chain));
      error.mockRestore();
    });
  });
});

describe('withSettings', () => {
  it('keeps numbers in range and ignores what does not fit', () => {
    const changed = withSettings(drive, { drive: 99, mix: -1, shape: 'square', tone: NaN, nonsense: 4 });
    expect(changed.settings).toEqual({ ...drive.settings, drive: 36, mix: 0 });
  });
});
