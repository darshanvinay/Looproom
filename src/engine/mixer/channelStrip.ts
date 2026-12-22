import { glide } from '../glide';
import { SETTLE_MS } from './effects/crossfade';
import { EffectChain } from './effects/effectChain';
import type { EffectConfig } from './effects/effectConfig';
import { Meter, type Levels } from './meter';
import { SendLevel } from './sendLevel';

export interface StripSettings {
  volume: number;
  pan: number;
  /** Whether it goes on to its destination: not when muted, or when others are soloed. */
  audible: boolean;
  effects: readonly EffectConfig[];
  /** For effects that keep time. */
  bpm: number;
}

export interface StripSend {
  id: string;
  target: AudioNode;
  level: number;
}

/**
 * The audio nodes of one channel, a send channel or the Master:
 *
 *   sources -> input -> effects -> fader -> pan -> gate (mute, solo) -> destination
 *                                              |     └-> meter
 *                                              └-> send levels -> send channels
 *
 * They are made once and then only adjusted; the effects are the exception.
 */
export class ChannelStrip {
  readonly input: GainNode;
  readonly chain: EffectChain;
  private readonly fader: GainNode;
  private readonly panner: StereoPannerNode;
  private readonly gate: GainNode;
  private settings: StripSettings;
  private meter: Meter | null = null;
  private readonly sends = new Map<string, SendLevel>();
  private retireTimer: ReturnType<typeof setTimeout> | undefined;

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

    this.chain = new EffectChain(context, this.input, settings.effects, settings.bpm);
    this.chain.output.connect(this.fader);
    this.fader.connect(this.panner);
    this.panner.connect(this.gate);
    this.gate.connect(destination);
  }

  update(next: StripSettings): void {
    const { volume, pan, audible, effects, bpm } = this.settings;
    this.settings = next;
    if (next.volume !== volume) glide(this.fader.gain, next.volume, this.context);
    if (next.pan !== pan) glide(this.panner.pan, next.pan, this.context);
    if (next.audible !== audible) glide(this.gate.gain, next.audible ? 1 : 0, this.context);
    if (next.effects !== effects || next.bpm !== bpm) this.chain.update(next.effects, next.bpm);
  }

  setSends(sends: readonly StripSend[]): void {
    for (const [id, level] of this.sends) {
      const next = sends.find((s) => s.id === id);
      if (next?.target === level.target) continue;
      if (next) {
        // The send channel was deleted and came back, by an undo for example.
        level.dispose();
        this.sends.delete(id);
      } else {
        level.fadeAway(() => this.sends.delete(id));
      }
    }
    for (const { id, target, level } of sends) {
      let send = this.sends.get(id);
      if (!send) {
        send = new SendLevel(this.context, this.panner, target);
        this.sends.set(id, send);
      }
      send.set(level);
    }
  }

  /** Fade out what still rings in it, then clean up and call `onGone`. */
  retire(onGone: () => void): void {
    this.setSends([]);
    glide(this.gate.gain, 0, this.context);
    this.retireTimer = setTimeout(() => {
      this.dispose();
      onGone();
    }, SETTLE_MS);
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
    clearTimeout(this.retireTimer);
    this.setMetered(false);
    for (const send of this.sends.values()) send.dispose();
    this.sends.clear();
    this.chain.dispose();
    for (const node of [this.input, this.fader, this.panner, this.gate]) node.disconnect();
  }
}
