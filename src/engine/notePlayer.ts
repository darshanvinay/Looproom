import type { InstrumentConfig } from './instrumentConfig';
import { Sampler } from './sampler';
import { Synth } from './synth';
import type { ToneBank } from './tones/toneBank';

/**
 * The running side of an instrument: turns notes into sound. `Synth` and
 * `Sampler` implement it, and a sampled piano would too.
 */
export interface NotePlayer {
  /** Schedule a whole note. */
  play(pitch: number, velocity: number, when: number, duration: number): void;
  /** Start a note that lasts until noteOff(). Playing a held pitch again lets go of the first. */
  noteOn(pitch: number, velocity: number, when: number): void;
  noteOff(pitch: number, when: number): void;
  setVolume(volume: number): void;
  /** See NoteVoices.retime. */
  retime(pivot: number, ratio: number): void;
  stopAll(): void;
  /** Cut off what its own effects still sound, such as reverb. Players without any leave this out. */
  silence?(): void;
  dispose(): void;
}

type SampleLoader = (sample: string) => Promise<AudioBuffer>;

/**
 * A `NotePlayer` that follows an `InstrumentConfig`. Settings apply to the
 * next note; notes already sounding keep theirs.
 */
export class InstrumentPlayer {
  private player: Synth | Sampler;
  private config: InstrumentConfig;

  constructor(
    private readonly context: BaseAudioContext,
    private readonly destination: AudioNode,
    config: InstrumentConfig,
    private readonly loadSample: SampleLoader,
    private readonly tones: ToneBank,
  ) {
    this.config = config;
    this.player = this.create(config);
  }

  get notes(): NotePlayer {
    return this.player;
  }

  update(config: InstrumentConfig): void {
    if (config === this.config) return;
    this.config = config;
    if (config.type === 'synth' && this.player instanceof Synth) this.player.setSettings(config.settings);
    else if (config.type === 'sampler' && this.player instanceof Sampler) this.player.setSettings(config.settings);
    else {
      this.player.dispose();
      this.player = this.create(config);
      return;
    }
    this.player.setVolume(config.volume);
  }

  /** Try again to load samples that failed, e.g. because the file was missing. */
  loadMissing(): void {
    if (this.player instanceof Sampler) this.player.loadMissing();
  }

  /** The sample was deleted: stop using it. */
  forgetSample(sample: string): void {
    if (this.player instanceof Sampler) this.player.forget(sample);
  }

  private create(config: InstrumentConfig): Synth | Sampler {
    const player =
      config.type === 'synth'
        ? new Synth(this.context, this.destination, config.settings, this.tones)
        : new Sampler(this.context, this.destination, config.settings, this.loadSample);
    player.setVolume(config.volume);
    return player;
  }
}
