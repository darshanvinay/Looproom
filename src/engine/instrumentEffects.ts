import { glide } from './glide';
import type { SynthSettings } from './instrumentConfig';
import { Distortion } from './mixer/effects/distortion';
import type { EffectSettings } from './mixer/effects/effectConfig';
import { Reverb } from './mixer/effects/reverb';

type Amounts = Pick<SynthSettings, 'drive' | 'chorus' | 'reverb' | 'room'>;

/** Whether the instrument has effects of its own at all. */
export const hasEffects = ({ drive = 0, chorus = 0, reverb = 0 }: Amounts) => drive > 0 || chorus > 0 || reverb > 0;

/**
 * The effects that are part of an instrument's sound, before its volume and
 * before the mixer:
 *
 *   input ─► drive ─► body ─┬──────────► output
 *                           └► chorus ─┘
 *                    (both) ─► reverb ─► output
 *
 * Each is made the first time it's turned up, since most instruments use one
 * or two. The mixer's own effects do the work.
 */
export class InstrumentEffects {
  readonly input: GainNode;
  private readonly body: GainNode;
  private readonly sum: GainNode;
  private drive: Distortion | null = null;
  private chorus: Chorus | null = null;
  private reverb: Reverb | null = null;

  constructor(
    private readonly context: BaseAudioContext,
    private readonly output: AudioNode,
    amounts: Amounts,
  ) {
    this.input = context.createGain();
    this.body = context.createGain();
    this.sum = context.createGain();
    this.input.connect(this.body);
    this.body.connect(this.sum);
    this.sum.connect(output);
    this.update(amounts);
  }

  update({ drive = 0, chorus = 0, reverb = 0, room = 2 }: Amounts): void {
    if (this.drive) {
      this.drive.update(driveSettings(drive));
    } else if (drive > 0) {
      this.drive = new Distortion(this.context, driveSettings(drive));
      this.input.disconnect();
      this.input.connect(this.drive.input);
      this.drive.output.connect(this.body);
    }
    if (this.chorus) this.chorus.setAmount(chorus);
    else if (chorus > 0) this.chorus = new Chorus(this.context, this.body, this.sum, chorus);
    if (this.reverb) {
      this.reverb.update(reverbSettings(reverb, room));
    } else if (reverb > 0) {
      this.reverb = new Reverb(this.context, reverbSettings(reverb, room));
      this.sum.disconnect();
      this.sum.connect(this.reverb.input);
      this.reverb.output.connect(this.output);
    }
  }

  /** Cut off the reverb. */
  silence(): void {
    this.reverb?.silence();
  }

  dispose(): void {
    this.input.disconnect();
    this.drive?.dispose();
    this.body.disconnect();
    this.chorus?.dispose();
    this.sum.disconnect();
    this.reverb?.dispose();
  }
}

const driveSettings = (amount: number): EffectSettings<'distortion'> => ({
  drive: 6 + amount * 30,
  // Eases in, so the first bit of the knob isn't a jump.
  mix: Math.min(1, amount * 3),
  shape: 'tape',
  tone: 20000 - amount * 9000,
  output: 0,
});

/** Half of the effect's range: from there on it would turn the sound itself down. */
const reverbSettings = (amount: number, room: number): EffectSettings<'reverb'> => ({
  size: Math.min(1, room / 4),
  decay: room,
  mix: amount / 2,
  preDelay: 0.012,
  damping: 0.55,
  lowCut: 180,
});

/** Two slightly late copies whose delay keeps moving, one on each side: it makes one sound seem like several. */
class Chorus {
  private readonly nodes: AudioNode[] = [];
  private readonly lfo: OscillatorNode;
  private readonly amount: GainNode;

  constructor(
    private readonly context: BaseAudioContext,
    source: AudioNode,
    output: AudioNode,
    amount: number,
  ) {
    this.lfo = context.createOscillator();
    this.lfo.frequency.value = 0.6;
    const entry = context.createGain();
    this.amount = context.createGain();
    this.amount.gain.value = amount * 0.8;
    source.connect(entry);
    for (const side of [-1, 1]) {
      const delay = context.createDelay(0.05);
      delay.delayTime.value = side < 0 ? 0.011 : 0.016;
      const depth = context.createGain();
      depth.gain.value = side * 0.0022;
      const pan = context.createStereoPanner();
      pan.pan.value = side * 0.85;
      this.lfo.connect(depth);
      depth.connect(delay.delayTime);
      entry.connect(delay);
      delay.connect(pan);
      pan.connect(this.amount);
      this.nodes.push(delay, depth, pan);
    }
    this.amount.connect(output);
    this.nodes.push(entry, this.amount);
    this.lfo.start();
  }

  setAmount(amount: number): void {
    glide(this.amount.gain, amount * 0.8, this.context);
  }

  /** The source has been disconnected by its owner. */
  dispose(): void {
    this.lfo.stop();
    this.lfo.disconnect();
    for (const node of this.nodes) node.disconnect();
  }
}
