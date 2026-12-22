import { glide } from '../glide';
import { Meter, type Levels } from './meter';

export interface StripSettings {
  volume: number;
  pan: number;
  /** False when muted, or when another channel is soloed. */
  audible: boolean;
}

/**
 * The audio nodes of one channel, or of the Master:
 *
 *   sources -> input -> fader -> pan -> gate (mute, solo) -> destination
 *                                         └-> meter
 *
 * They are made once and then only adjusted.
 */
export class ChannelStrip {
  readonly input: GainNode;
  private readonly fader: GainNode;
  private readonly panner: StereoPannerNode;
  private readonly gate: GainNode;
  private settings: StripSettings;
  private meter: Meter | null = null;

  constructor(
    private readonly context: BaseAudioContext,
    destination: AudioNode,
    settings: StripSettings,
  ) {
    this.input = context.createGain();
    // Always stereo. The panner makes a mono sound 3 dB quieter at the centre, but leaves a stereo one alone.
    this.input.channelCount = 2;
    this.input.channelCountMode = 'explicit';
    this.fader = context.createGain();
    this.panner = context.createStereoPanner();
    this.gate = context.createGain();
    // Set at once, not gliding: nothing has sounded here yet.
    this.settings = settings;
    this.fader.gain.value = settings.volume;
    this.panner.pan.value = settings.pan;
    this.gate.gain.value = settings.audible ? 1 : 0;

    this.input.connect(this.fader);
    this.fader.connect(this.panner);
    this.panner.connect(this.gate);
    this.gate.connect(destination);
  }

  update(next: StripSettings): void {
    const { volume, pan, audible } = this.settings;
    this.settings = next;
    if (next.volume !== volume) glide(this.fader.gain, next.volume, this.context);
    if (next.pan !== pan) glide(this.panner.pan, next.pan, this.context);
    if (next.audible !== audible) glide(this.gate.gain, next.audible ? 1 : 0, this.context);
  }

  setMetered(metered: boolean): void {
    if (metered) {
      this.meter ??= new Meter(this.context, this.gate);
    } else {
      this.meter?.dispose();
      this.meter = null;
    }
  }

  /** Null unless metered. */
  readLevels(): Levels | null {
    return this.meter?.read() ?? null;
  }

  dispose(): void {
    this.setMetered(false);
    for (const node of [this.input, this.fader, this.panner, this.gate]) node.disconnect();
  }
}
