import { VoiceSet } from './voices';
import type { InstrumentId } from './pattern';

/**
 * A sample-based instrument ("channel" in FL Studio terms).
 *
 *   voices -> channel GainNode (volume) -> destination (master bus)
 *
 * The channel GainNode is the one place per-instrument volume lives. A future
 * mixer would insert its effects/insert chain between this node and the
 * master bus; nothing else here needs to change for that.
 */

export const VOLUME_RAMP_SECONDS = 0.01;

export class Instrument {
  readonly id: InstrumentId;
  /** The decoded sample, or null while it is still loading or failed to load. */
  buffer: AudioBuffer | null = null;

  private readonly context: BaseAudioContext;
  private readonly channel: GainNode;
  private readonly voices: VoiceSet;
  private volume = 1;

  constructor(id: InstrumentId, context: BaseAudioContext, destination: AudioNode) {
    this.id = id;
    this.context = context;
    this.channel = context.createGain();
    this.channel.connect(destination);
    this.voices = new VoiceSet(context, this.channel);
  }

  get activeVoiceCount(): number {
    return this.voices.activeCount;
  }

  getVolume(): number {
    return this.volume;
  }

  /**
   * Linear volume, 0 (silent) to 1 (unity). Values above 1 are allowed but
   * will clip if summed too hot; the UI is expected to cap it.
   */
  setVolume(volume: number): void {
    if (!Number.isFinite(volume) || volume < 0) {
      throw new RangeError(`Volume must be a finite number >= 0, got ${volume}`);
    }
    this.volume = volume;
    // Setting .value directly while audio plays causes an audible click
    // ("zipper noise"). setTargetAtTime glides to the new value instead.
    const param = this.channel.gain;
    const now = this.context.currentTime;
    param.cancelScheduledValues(now);
    param.setTargetAtTime(volume, now, VOLUME_RAMP_SECONDS / 3);
  }

  /** Schedule one hit at audio time `when`. Does nothing if no sample is loaded. */
  trigger(when: number, gain = 1): void {
    if (!this.buffer) return;
    this.voices.play(this.buffer, when, gain);
  }

  /** Silence all scheduled and playing hits. */
  stopAll(): void {
    this.voices.stopAll();
  }

  /** Stop everything and detach from the graph. The instrument is unusable afterwards. */
  dispose(): void {
    this.voices.stopAll();
    this.channel.disconnect();
    this.buffer = null;
  }
}
