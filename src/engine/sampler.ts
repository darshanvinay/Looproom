import { Channel } from './channel';
import { playbackRate, zoneFor, type SamplerSettings } from './instrumentConfig';
import type { NotePlayer } from './notePlayer';
import { NoteVoices, velocityToGain } from './noteVoices';

/**
 * Plays samples as notes: the sample's root note at its recorded pitch, other
 * notes faster or slower.
 *
 *   AudioBufferSourceNode (playback rate) -> GainNode (envelope)
 *        -> channel GainNode (volume) -> destination
 *
 * A note ends at note-off or when its sample runs out, whichever is first.
 * Notes whose sample isn't loaded, or couldn't be, are silent.
 */
export class Sampler implements NotePlayer {
  private readonly channel: Channel;
  private readonly voices: NoteVoices;
  /** By sample address: null while loading. Not there if it failed or isn't used. */
  private readonly buffers = new Map<string, AudioBuffer | null>();

  constructor(
    private readonly context: BaseAudioContext,
    destination: AudioNode,
    private settings: SamplerSettings,
    private readonly loadSample: (sample: string) => Promise<AudioBuffer>,
  ) {
    this.channel = new Channel(context, destination);
    this.voices = new NoteVoices(context);
    this.loadMissing();
  }

  get activeVoiceCount(): number {
    return this.voices.activeCount;
  }

  setSettings(settings: SamplerSettings): void {
    this.settings = settings;
    const used = new Set(settings.zones.map((z) => z.sample));
    for (const sample of this.buffers.keys()) if (!used.has(sample)) this.buffers.delete(sample);
    this.loadMissing();
  }

  loadMissing(): void {
    for (const { sample } of this.settings.zones) {
      if (this.buffers.has(sample)) continue;
      this.buffers.set(sample, null);
      this.loadSample(sample).then(
        (buffer) => {
          if (this.buffers.get(sample) === null) this.buffers.set(sample, buffer);
        },
        // The app shows which sounds are missing; here they are just silent until a retry.
        () => {
          if (this.buffers.get(sample) === null) this.buffers.delete(sample);
        },
      );
    }
  }

  forget(sample: string): void {
    this.buffers.delete(sample);
  }

  setVolume(volume: number): void {
    this.channel.setVolume(volume);
  }

  play(pitch: number, velocity: number, when: number, duration: number): void {
    const zone = zoneFor(this.settings.zones, pitch, velocity);
    const buffer = zone && this.buffers.get(zone.sample);
    const peak = velocityToGain(velocity);
    if (!buffer || peak <= 0 || duration <= 0) return;

    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = playbackRate(pitch, zone.rootPitch);
    const amp = this.context.createGain();
    source.connect(amp);
    amp.connect(this.channel.input);

    const { attack, release, oneShot } = this.settings;
    this.voices.start({
      pitch,
      start: when,
      noteOff: oneShot ? Infinity : when + duration,
      peak,
      envelope: { attack, decay: attack, sustain: 1, release },
      oneShot,
      sources: [source],
      amp,
    });
  }

  noteOn(pitch: number, velocity: number, when: number): void {
    this.voices.release(pitch, when);
    this.play(pitch, velocity, when, Infinity);
  }

  noteOff(pitch: number, when: number): void {
    this.voices.release(pitch, when);
  }

  retime(pivot: number, ratio: number): void {
    this.voices.retime(pivot, ratio);
  }

  stopAll(): void {
    this.voices.stopAll();
  }

  dispose(): void {
    this.voices.dispose();
    this.channel.dispose();
    this.buffers.clear();
  }
}
