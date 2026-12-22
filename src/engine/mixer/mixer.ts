import { DEFAULT_BPM } from '../timing';
import { ChannelStrip } from './channelStrip';
import { loadWorklets } from './effects/worklets';
import type { Levels } from './meter';
import { EMPTY_MIXER, MASTER_ID, openPaths, type MixerConfig } from './mixerConfig';

/**
 * The running mixer: a strip for each channel and send channel, all into the Master.
 *
 * `update()` compares the config with what is running, by channel id, and
 * changes only what differs. So it doesn't matter whether a new config comes
 * from a fader, an undo or another project.
 */
export class Mixer {
  private readonly master: ChannelStrip;
  private readonly strips = new Map<string, ChannelStrip>();
  /** Deleted, but still fading out. */
  private readonly leaving = new Set<ChannelStrip>();
  private config = EMPTY_MIXER;
  private watchers = 0;

  constructor(
    private readonly context: BaseAudioContext,
    destination: AudioNode,
    private bpm = DEFAULT_BPM,
  ) {
    // Early, so a compressor is ready by the time it's needed.
    void loadWorklets(context);
    this.master = new ChannelStrip(context, destination, { ...EMPTY_MIXER.master, pan: 0, audible: true, bpm });
  }

  setTempo(bpm: number): void {
    this.bpm = bpm;
    this.update(this.config);
  }

  update(config: MixerConfig): void {
    this.config = config;
    const { bpm } = this;
    const { master, channels, sends } = config;
    this.master.update({ ...master, pan: 0, audible: true, bpm });
    const { toMaster, toSend } = openPaths(config);
    const all = [...channels, ...sends];
    for (const [id, strip] of this.strips) {
      if (all.some((c) => c.id === id)) continue;
      this.strips.delete(id);
      this.leaving.add(strip);
      strip.retire(() => this.leaving.delete(strip));
    }
    for (const { id, volume, pan, effects } of all) {
      const settings = { volume, pan, audible: toMaster.has(id), effects, bpm };
      const strip = this.strips.get(id);
      if (strip) {
        strip.update(settings);
        continue;
      }
      const added = new ChannelStrip(this.context, this.master.input, settings);
      added.setMetered(this.watchers > 0);
      this.strips.set(id, added);
    }
    for (const { id, sends: amounts } of channels) {
      this.strips.get(id)!.setSends(
        amounts.flatMap((s) => {
          const target = this.strips.get(s.id)?.input;
          return target ? [{ id: s.id, target, level: toSend(id, s.id) ? s.amount : 0 }] : [];
        }),
      );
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
    return this.stripOf(channelId)?.readLevels() ?? null;
  }

  /** How much a compressor turns the sound down now, in dB. Null for other effects. */
  reductionOf(channelId: string, effectId: string): number | null {
    return this.stripOf(channelId)?.chain.reductionOf(effectId) ?? null;
  }

  /** Stop echoes and reverb that are still ringing out. */
  silence(): void {
    for (const strip of [this.master, ...this.strips.values()]) strip.chain.silence();
  }

  dispose(): void {
    for (const strip of [...this.strips.values(), ...this.leaving]) strip.dispose();
    this.strips.clear();
    this.leaving.clear();
    this.master.dispose();
  }

  private stripOf(channelId: string): ChannelStrip | undefined {
    return channelId === MASTER_ID ? this.master : this.strips.get(channelId);
  }

  private setMetered(metered: boolean): void {
    for (const strip of [this.master, ...this.strips.values()]) strip.setMetered(metered);
  }
}
