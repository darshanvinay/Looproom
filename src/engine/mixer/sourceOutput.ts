import { glide } from '../glide';
import { Patch } from './patch';

/**
 * Where one sound source leaves its track for the mixer:
 *
 *   drum sound, melody instrument or recordings -> SourceOutput -> one mixer channel
 *
 * Every source has exactly one, with exactly one cable, so nothing can play
 * through two channels. Muting a track on the playlist closes the outputs of
 * its sources, whichever channels they go to.
 */
export class SourceOutput {
  readonly input: GainNode;
  private readonly cable: Patch;
  private open = true;

  constructor(private readonly context: BaseAudioContext) {
    this.input = context.createGain();
    this.cable = new Patch(this.input);
  }

  routeTo(channelInput: AudioNode): void {
    this.cable.connectTo(channelInput);
  }

  setOpen(open: boolean): void {
    if (open === this.open) return;
    this.open = open;
    glide(this.input.gain, open ? 1 : 0, this.context);
  }

  dispose(): void {
    this.cable.connectTo(null);
  }
}
