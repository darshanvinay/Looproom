import { glide } from '../glide';
import { SETTLE_MS } from './effects/crossfade';

/**
 * How much of a channel goes to a send channel, as well as to the Master:
 *
 *   channel, after its fader and pan -> level -> send channel
 */
export class SendLevel {
  private readonly node: GainNode;
  private level = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly context: BaseAudioContext,
    private readonly source: AudioNode,
    readonly target: AudioNode,
  ) {
    this.node = context.createGain();
    // It always starts silent and glides up, so an echo has no click to repeat.
    this.node.gain.value = 0;
    source.connect(this.node);
    this.node.connect(target);
  }

  set(level: number): void {
    clearTimeout(this.timer);
    if (level === this.level) return;
    this.level = level;
    glide(this.node.gain, level, this.context);
  }

  /** Fade out, then disconnect and call `onGone`. Setting a level before that keeps it. */
  fadeAway(onGone: () => void): void {
    this.set(0);
    this.timer = setTimeout(() => {
      this.dispose();
      onGone();
    }, SETTLE_MS);
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.source.disconnect(this.node);
    this.node.disconnect();
  }
}
