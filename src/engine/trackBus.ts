import { VOLUME_RAMP_SECONDS } from './instrument';

/**
 * One arrangement track's gain stage:
 *
 *   instrument / synth channels -> TrackBus GainNode -> master bus
 *
 * Mute, solo and track volume all land here, so they never overwrite the
 * per-instrument volumes set in the sequencer and piano roll.
 */
export class TrackBus {
  readonly input: GainNode;
  private gain = 1;

  constructor(
    private readonly context: BaseAudioContext,
    destination: AudioNode,
  ) {
    this.input = context.createGain();
    this.input.connect(destination);
  }

  getGain(): number {
    return this.gain;
  }

  setGain(gain: number): void {
    if (gain === this.gain) return;
    this.gain = gain;
    const now = this.context.currentTime;
    this.input.gain.cancelScheduledValues(now);
    this.input.gain.setTargetAtTime(gain, now, VOLUME_RAMP_SECONDS / 3);
  }

  dispose(): void {
    this.input.disconnect();
  }
}
