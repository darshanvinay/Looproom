import { ChannelStrip } from './channelStrip';
import type { Levels } from './meter';
import { EMPTY_MIXER, MASTER_ID, audibleChannels, type MixerConfig } from './mixerConfig';

/**
 * The running mixer: a strip per channel, all into the Master.
 *
 * `update()` compares the config with what is running, by channel id, and
 * changes only what differs. So it doesn't matter whether a new config comes
 * from a fader, an undo or another project.
 */
export class Mixer {
  private readonly master: ChannelStrip;
  private readonly strips = new Map<string, ChannelStrip>();
  private watchers = 0;

  constructor(
    private readonly context: BaseAudioContext,
    destination: AudioNode,
  ) {
    this.master = new ChannelStrip(context, destination, { ...EMPTY_MIXER.master, pan: 0, audible: true });
  }

  update({ master, channels }: MixerConfig): void {
    this.master.update({ ...master, pan: 0, audible: true });
    const audible = audibleChannels(channels);
    for (const [id, strip] of this.strips) {
      if (channels.some((c) => c.id === id)) continue;
      strip.dispose();
      this.strips.delete(id);
    }
    for (const { id, volume, pan, effects } of channels) {
      const settings = { volume, pan, audible: audible.has(id), effects };
      const strip = this.strips.get(id);
      if (strip) {
        strip.update(settings);
        continue;
      }
      const added = new ChannelStrip(this.context, this.master.input, settings);
      added.setMetered(this.watchers > 0);
      this.strips.set(id, added);
    }
  }

  /** Where a source plugs in. A channel that doesn't exist means the Master, so nothing goes silent by mistake. */
  inputOf(channelId: string | undefined): AudioNode {
    return (this.strips.get(channelId ?? MASTER_ID) ?? this.master).input;
  }

  /** Measure levels until the returned function is called. Meters cost nothing while nobody watches. */
  watchLevels(): () => void {
    this.watchers += 1;
    this.setMetered(true);
    let watching = true;
    return () => {
      if (!watching) return;
      watching = false;
      this.watchers -= 1;
      if (this.watchers === 0) this.setMetered(false);
    };
  }

  /** What a channel, or MASTER_ID, sounds like now. Null if it doesn't exist or nobody is watching. */
  levelsOf(channelId: string): Levels | null {
    const strip = channelId === MASTER_ID ? this.master : this.strips.get(channelId);
    return strip?.readLevels() ?? null;
  }

  dispose(): void {
    for (const strip of this.strips.values()) strip.dispose();
    this.strips.clear();
    this.master.dispose();
  }

  private setMetered(metered: boolean): void {
    for (const strip of [this.master, ...this.strips.values()]) strip.setMetered(metered);
  }
}
