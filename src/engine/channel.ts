import { VOLUME_RAMP_SECONDS } from './instrument';

/** The volume control at the end of a synth or sampler: voices -> Channel -> destination. */
export class Channel {
  readonly input: GainNode;
  private volume = 1;

  constructor(
    private readonly context: BaseAudioContext,
    destination: AudioNode,
  ) {
    this.input = context.createGain();
    this.input.connect(destination);
  }

  getVolume(): number {
    return this.volume;
  }

  setVolume(volume: number): void {
    if (!Number.isFinite(volume) || volume < 0) {
      throw new RangeError(`Volume must be a finite number >= 0, got ${volume}`);
    }
    if (volume === this.volume) return;
    this.volume = volume;
    const { gain } = this.input;
    const now = this.context.currentTime;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(volume, now, VOLUME_RAMP_SECONDS / 3);
  }

  dispose(): void {
    this.input.disconnect();
  }
}
