import { glide } from '../../glide';
import { Patch } from '../patch';
import { SETTLE_MS, WARM_UP_MS } from './crossfade';
import { Distortion } from './distortion';
import type { Effect } from './effect';
import type { EffectConfig } from './effectConfig';
import { Eq } from './eq';

function createEffect(context: BaseAudioContext, config: EffectConfig): Effect {
  switch (config.type) {
    case 'eq':
      return new Eq(context, config.settings) as Effect;
    case 'distortion':
      return new Distortion(context, config.settings) as Effect;
  }
}

/**
 * One place in a channel's chain: an effect, and a way around it.
 *
 *   input ─► effect ─► wet ─┐
 *        └─► around ────────┴─► output
 *
 * Turning the effect off crossfades to the way around, and then unplugs the
 * effect, so it takes no processing time. Turning it on plugs it in first and
 * lets it warm up.
 */
export class EffectSlot {
  readonly input: GainNode;
  readonly output: GainNode;
  private readonly effect: Effect;
  private readonly wet: GainNode;
  private readonly around: GainNode;
  private readonly intoEffect: Patch;
  private readonly outOfEffect: Patch;
  private enabled: boolean;
  /** Until it's heard, when turned on, or unplugged, when turned off. */
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly context: BaseAudioContext,
    config: EffectConfig,
  ) {
    this.enabled = config.enabled;
    this.effect = createEffect(context, config);
    this.input = context.createGain();
    this.output = context.createGain();
    this.wet = context.createGain();
    this.around = context.createGain();
    this.wet.gain.value = config.enabled ? 1 : 0;
    this.around.gain.value = config.enabled ? 0 : 1;
    this.intoEffect = new Patch(this.input);
    this.outOfEffect = new Patch(this.effect.output);
    this.input.connect(this.around);
    this.around.connect(this.output);
    this.wet.connect(this.output);
    if (config.enabled) this.plugIn();
  }

  update(config: EffectConfig): void {
    this.effect.update(config.settings as never);
    if (config.enabled === this.enabled) return;
    this.enabled = config.enabled;
    clearTimeout(this.timer);
    if (this.enabled) {
      this.plugIn();
      this.timer = setTimeout(() => this.setHeard(true), WARM_UP_MS);
    } else {
      this.setHeard(false);
      this.timer = setTimeout(() => this.unplug(), SETTLE_MS);
    }
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.unplug();
    this.effect.dispose();
    for (const node of [this.input, this.around, this.wet, this.output]) node.disconnect();
  }

  private setHeard(heard: boolean): void {
    glide(this.wet.gain, heard ? 1 : 0, this.context);
    glide(this.around.gain, heard ? 0 : 1, this.context);
  }

  private plugIn(): void {
    this.intoEffect.connectTo(this.effect.input);
    this.outOfEffect.connectTo(this.wet);
  }

  private unplug(): void {
    this.intoEffect.connectTo(null);
    this.outOfEffect.connectTo(null);
  }
}
