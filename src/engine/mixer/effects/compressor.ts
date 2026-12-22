import { Crossfade, sectionOf, type Section } from './crossfade';
import { decibelsToGain, type Effect } from './effect';
import type { EffectSettings } from './effectConfig';
import { SmoothParam } from './smoothParam';
import { COMPRESSOR, loadWorklets, workletsReady } from './worklets';

type Settings = EffectSettings<'compressor'>;
const PARAMS = ['threshold', 'ratio', 'knee', 'attack', 'release'] as const;

/**
 *   input ─► compressor (audio thread) ─► output level
 *
 * The browser has a compressor of its own, but it delays the sound by 6 ms, so
 * compressed drums would lag behind everything else, and it turns the sound up
 * by an amount that can't be known exactly when the knee is soft.
 *
 * Until the audio thread's code has loaded, which is before anyone can add an
 * effect in practice, the sound passes unchanged.
 */
export class Compressor implements Effect<'compressor'> {
  readonly input: GainNode;
  readonly output: GainNode;
  private readonly level: SmoothParam;
  private readonly stage: Crossfade;
  private worklet: CompressorNode | null = null;
  private disposed = false;

  constructor(
    context: BaseAudioContext,
    private settings: Settings,
  ) {
    this.input = context.createGain();
    this.output = context.createGain();
    this.level = new SmoothParam(this.output.gain, context, decibelsToGain(settings.output));
    if (workletsReady(context)) {
      this.worklet = new CompressorNode(context, settings);
      this.stage = new Crossfade(context, this.input, this.output, this.worklet);
      return;
    }
    this.stage = new Crossfade(context, this.input, this.output, sectionOf(context.createGain()));
    void loadWorklets(context).then((ready) => {
      if (!ready || this.disposed) return;
      this.worklet = new CompressorNode(context, this.settings);
      this.stage.replace(this.worklet);
    });
  }

  get reduction(): number {
    return this.worklet?.reduction ?? 0;
  }

  update(settings: Settings): void {
    this.settings = settings;
    this.level.set(decibelsToGain(settings.output));
    this.worklet?.update(settings);
  }

  dispose(): void {
    this.disposed = true;
    this.stage.dispose();
    this.input.disconnect();
    this.output.disconnect();
  }
}

class CompressorNode implements Section {
  readonly input: AudioWorkletNode;
  readonly output: AudioWorkletNode;
  /** As the audio thread last reported it. */
  reduction = 0;
  private readonly params: Readonly<Record<(typeof PARAMS)[number], SmoothParam>>;

  constructor(context: BaseAudioContext, settings: Settings) {
    const node = new AudioWorkletNode(context, COMPRESSOR, { channelCount: 2, channelCountMode: 'explicit', outputChannelCount: [2] });
    node.port.onmessage = (e: MessageEvent<number>) => (this.reduction = e.data);
    this.input = node;
    this.output = node;
    const param = (name: (typeof PARAMS)[number]) => new SmoothParam(node.parameters.get(name)!, context, settings[name]);
    this.params = { threshold: param('threshold'), ratio: param('ratio'), knee: param('knee'), attack: param('attack'), release: param('release') };
  }

  update(settings: Settings): void {
    for (const name of PARAMS) this.params[name].set(settings[name]);
  }

  dispose(): void {
    this.output.disconnect();
    // Anything it receives tells it to end.
    this.input.port.postMessage('end');
    this.input.port.onmessage = null;
  }
}
