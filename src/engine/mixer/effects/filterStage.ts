import type { FilterSettings } from './filters';
import { SmoothParam } from './smoothParam';

/** One browser filter that follows `FilterSettings`. */
export class FilterStage {
  readonly node: BiquadFilterNode;
  private readonly frequency: SmoothParam;
  private readonly gain: SmoothParam;
  private Q: SmoothParam;

  constructor(
    private readonly context: BaseAudioContext,
    settings: FilterSettings,
  ) {
    this.node = context.createBiquadFilter();
    this.node.type = settings.type;
    this.frequency = new SmoothParam(this.node.frequency, context, settings.frequency);
    this.gain = new SmoothParam(this.node.gain, context, settings.gain);
    this.Q = new SmoothParam(this.node.Q, context, settings.Q);
  }

  update({ type, frequency, gain, Q }: FilterSettings): void {
    if (type !== this.node.type) {
      // Q means something else for the new type, so it can't glide there.
      this.node.type = type;
      this.node.Q.cancelScheduledValues(this.context.currentTime);
      this.Q = new SmoothParam(this.node.Q, this.context, Q);
    }
    this.frequency.set(frequency);
    this.gain.set(gain);
    this.Q.set(Q);
  }
}
