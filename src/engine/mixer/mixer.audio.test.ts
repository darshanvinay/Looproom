import { OfflineAudioContext as RenderContext } from 'node-web-audio-api';
import { describe, expect, it } from 'vitest';
import { createEffectConfig, withSettings } from './effects/effectConfig';
import { Mixer } from './mixer';
import { MASTER_ID, type ChannelConfig, type MixerConfig } from './mixerConfig';

/**
 * Real audio, rendered: these check what comes out, where the tests with
 * fakes check how things are connected.
 */

const RATE = 48000;
const SECONDS = 0.5;
const channel = (id: string, change: Partial<ChannelConfig> = {}): ChannelConfig => ({ id, volume: 1, pan: 0, muted: false, soloed: false, effects: [], sends: [], ...change });

interface Source {
  to: string;
  /** Sides of the sound it sends in. */
  sides?: 1 | 2;
}

/** Peak of each side in the second half, when any glide is over. Every source is a constant 0.5. */
async function render(config: MixerConfig, sources: Source[], then?: (mixer: Mixer) => void): Promise<{ left: number; right: number; mixer: Mixer }> {
  const context = new RenderContext(2, RATE * SECONDS, RATE) as unknown as OfflineAudioContext;
  const mixer = new Mixer(context, context.destination);
  mixer.update(config);
  for (const { to, sides = 1 } of sources) {
    const buffer = context.createBuffer(sides, RATE * SECONDS, RATE);
    for (let side = 0; side < sides; side++) buffer.copyToChannel(new Float32Array(RATE * SECONDS).fill(0.5), side);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(mixer.inputOf(to));
    source.start();
  }
  then?.(mixer);
  const out = await context.startRendering();
  const peak = (side: number) => {
    const samples = new Float32Array(out.length);
    out.copyFromChannel(samples, side);
    return Math.max(...samples.slice(out.length / 2).map(Math.abs));
  };
  return { left: peak(0), right: peak(1), mixer };
}
const master = { volume: 1, effects: [] };

describe('Mixer, rendered', () => {
  it.each([1, 2] as const)('leaves the level alone at 0 dB and centre, with %i side(s)', async (sides) => {
    const { left, right } = await render({ master, sends: [], channels: [channel('a')] }, [{ to: 'a', sides }]);
    expect(left).toBeCloseTo(0.5, 4);
    expect(right).toBeCloseTo(0.5, 4);
  });

  it('applies channel and Master volume, and adds channels up', async () => {
    const config = { master: { volume: 0.5, effects: [] }, sends: [], channels: [channel('a', { volume: 0.4 }), channel('b', { volume: 2 })] };
    expect((await render(config, [{ to: 'a' }])).left).toBeCloseTo(0.1, 4);
    expect((await render(config, [{ to: 'a' }, { to: 'b' }])).left).toBeCloseTo(0.6, 4);
  });

  it('pans to one side', async () => {
    const { left, right } = await render({ master, sends: [], channels: [channel('a', { pan: 1 })] }, [{ to: 'a' }]);
    expect(left).toBeCloseTo(0, 4);
    expect(right).toBeGreaterThan(0.5);
  });

  it('silences muted channels, and all others when one is soloed', async () => {
    const sources = [{ to: 'a' }, { to: 'b' }];
    expect((await render({ master, sends: [], channels: [channel('a', { muted: true }), channel('b', { volume: 0.2 })] }, sources)).left).toBeCloseTo(0.1, 4);
    expect((await render({ master, sends: [], channels: [channel('a', { soloed: true, volume: 0.6 }), channel('b')] }, sources)).left).toBeCloseTo(0.3, 4);
    expect((await render({ master, sends: [], channels: [channel('a', { soloed: true, muted: true }), channel('b')] }, sources)).left).toBeCloseTo(0, 4);
  });

  it('reaches new settings while it runs', async () => {
    const config = { master, sends: [], channels: [channel('a')] };
    const { left } = await render(config, [{ to: 'a' }], (mixer) => mixer.update({ master, sends: [], channels: [channel('a', { volume: 0.5 })] }));
    expect(left).toBeCloseTo(0.25, 3);
  });

  it('adds what is sent to a send channel, once, after the fader and through its effects', async () => {
    const a = channel('a', { volume: 0.5, sends: [{ id: 's', amount: 0.4 }] });
    const plain = channel('s');
    const level = async (config: Partial<MixerConfig>) => (await render({ master, channels: [a], sends: [plain], ...config }, [{ to: 'a' }])).left;
    // 0.5 in, 0.25 after the fader, and 40% of that again.
    expect(await level({})).toBeCloseTo(0.35, 3);
    expect(await level({ sends: [{ ...plain, volume: 0.5 }] })).toBeCloseTo(0.3, 3);
    expect(await level({ sends: [{ ...plain, muted: true }] })).toBeCloseTo(0.25, 3);
    expect(await level({ sends: [{ ...plain, soloed: true }] })).toBeCloseTo(0.1, 3);
    expect(await level({ channels: [{ ...a, muted: true }] })).toBeCloseTo(0, 4);
    const quieter = withSettings(createEffectConfig('fx', 'distortion'), { mix: 0, output: -20 });
    expect(await level({ sends: [{ ...plain, effects: [quieter] }] })).toBeCloseTo(0.26, 3);
  });

  it('plays only the echoes on a send whose delay is fully wet', async () => {
    const wet = withSettings(createEffectConfig('fx', 'delay'), { mix: 1, time: '1/2' }); // a second, later than this renders
    const { left } = await render({ master, channels: [channel('a', { sends: [{ id: 's', amount: 1 }] })], sends: [channel('s', { effects: [wet] })] }, [{ to: 'a' }]);
    expect(left).toBeCloseTo(0.5, 4);
  });

  it('measures each side of a channel and of the Master', async () => {
    const config = { master: { volume: 0.5, effects: [] }, sends: [], channels: [channel('a', { pan: -1 })] };
    const { mixer, left } = await render(config, [{ to: 'a' }], (m) => void m.watchLevels());
    const levels = mixer.levelsOf('a')!;
    expect(levels.left).toBeCloseTo(left * 2, 3);
    expect(levels.right).toBeCloseTo(0, 3);
    expect(mixer.levelsOf(MASTER_ID)!.left).toBeCloseTo(left, 3);
  });
});
