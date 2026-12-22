import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeAudioContext, FakeGain, type FakeNode } from '../../testing/fakes';
import { SETTLE_MS, WARM_UP_MS } from './crossfade';
import { createEffectConfig, withSettings, type EffectConfig } from './effectConfig';
import { DIP_MS, EffectChain } from './effectChain';

/** How effects are connected and cleaned up, with fake nodes and timers. */

const eq = createEffectConfig('e', 'eq');
const drive = createEffectConfig('d', 'distortion');

describe('EffectChain', () => {
  let context: FakeAudioContext;
  let source: FakeGain;
  beforeEach(() => {
    vi.useFakeTimers();
    context = new FakeAudioContext();
    source = new FakeGain();
  });
  afterEach(() => void vi.useRealTimers());

  const create = (...effects: EffectConfig[]) => new EffectChain(context.asReal(), source as unknown as AudioNode, effects);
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
    expect([...source.connections]).toEqual([output(chain)]);
  });

  it('goes quiet, rewires once for several changes, and comes back', () => {
    const chain = create(eq);
    const { gain } = output(chain);
    chain.update([eq, drive]);
    expect(gain.value).toBe(0);
    expect(isOn(context.shapers)).toBe(0);
    chain.update([drive, eq]);
    vi.advanceTimersByTime(DIP_MS);
    expect(isOn(context.shapers)).toBe(2);
    expect(gain.value).toBe(0); // warming up
    chain.update([drive]);
    expect(isOn(context.filters)).toBe(2); // quiet already, so right away; these are the distortion's
    vi.advanceTimersByTime(WARM_UP_MS);
    expect(gain.value).toBe(1);
    expect(gain.targets.map((t) => t.value)).toEqual([0, 1]);
  });

  it('keeps an effect that only moves, and does not dip for settings', () => {
    const chain = create(eq, drive);
    const count = context.nodes.length;
    chain.update([drive, eq]);
    vi.advanceTimersByTime(DIP_MS + WARM_UP_MS);
    expect(context.nodes).toHaveLength(count);
    const { targets } = output(chain).gain;
    targets.length = 0;
    chain.update([drive, withSettings(eq, { lowGain: 6 })]);
    expect(targets).toEqual([]);
    expect(context.filters.some((f) => f.gain.targets.at(-1)?.value === 6)).toBe(true);
    expect(context.nodes).toHaveLength(count);
  });

  it('disconnects everything a deleted effect made', () => {
    const chain = create();
    const before = connected();
    chain.update([eq, drive]);
    vi.advanceTimersByTime(DIP_MS);
    chain.update([]);
    vi.advanceTimersByTime(DIP_MS);
    expect(connected()).toEqual(before);
    expect([...source.connections]).toEqual([output(chain)]);
  });

  it('crossfades around an effect that is turned off, then unplugs it', () => {
    const chain = create(eq);
    chain.update([{ ...eq, enabled: false }]);
    expect(isOn(context.filters)).toBe(7);
    vi.advanceTimersByTime(SETTLE_MS);
    expect(isOn(context.filters)).toBe(0);
    expect(reached()).toContain(output(chain));
    chain.update([eq]);
    expect(isOn(context.filters)).toBe(7);
    const heard = () => context.gains.filter((g) => context.filters.some((f) => f.connections.has(g))).map((g) => g.gain.value);
    expect(heard()).toEqual([0]);
    vi.advanceTimersByTime(WARM_UP_MS);
    expect(heard()).toEqual([1]);
  });

  it('stays plugged in when turned off and on again quickly', () => {
    const chain = create(eq);
    chain.update([{ ...eq, enabled: false }]);
    chain.update([eq]);
    vi.advanceTimersByTime(SETTLE_MS * 2);
    expect(isOn(context.filters)).toBe(7);
  });

  it('replaces only the shaper when the shape of a distortion changes', () => {
    const chain = create(drive);
    chain.update([withSettings(drive, { shape: 'hard' })]);
    expect(isOn(context.shapers)).toBe(3); // old, new, and the dry side's
    chain.update([withSettings(drive, { shape: 'tape' })]); // changed its mind before that was heard
    expect(isOn(context.shapers)).toBe(3);
    vi.advanceTimersByTime(WARM_UP_MS + SETTLE_MS);
    expect(isOn(context.shapers)).toBe(2);
    expect(context.shapers.filter((s) => s.isConnected)).toHaveLength(2);
  });

  it('leaves nothing connected after dispose(), whatever was going on', () => {
    const chain = create(eq, drive);
    chain.update([withSettings(drive, { shape: 'tape' }), { ...eq, enabled: false }, createEffectConfig('n', 'eq')]);
    chain.dispose();
    vi.runAllTimers();
    expect(connected()).toEqual([]);
    expect(source.isConnected).toBe(false);
  });
});

describe('withSettings', () => {
  it('keeps numbers in range and ignores what does not fit', () => {
    const changed = withSettings(drive, { drive: 99, mix: -1, shape: 'square', tone: NaN, nonsense: 4 });
    expect(changed.settings).toEqual({ ...drive.settings, drive: 36, mix: 0 });
  });
});
