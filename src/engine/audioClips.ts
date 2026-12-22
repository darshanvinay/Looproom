import type { AudioSongClip } from './song';

/** The timeline position where the recording's very beginning is, or would be. */
const origin = (clip: AudioSongClip) => clip.start - (clip.offset ?? 0);
const sameTime = (a: number, b: number) => Math.abs(a - b) < 1e-6;

/** Short fade where a recording is cut, long enough to avoid a click. */
const FADE_SECONDS = 0.005;

interface Playing {
  clip: AudioSongClip;
  source: AudioBufferSourceNode;
  gain: GainNode;
}

/**
 * Plays recordings placed on one track of the song.
 *
 *   AudioBufferSourceNode -> GainNode (fades) -> SourceOutput
 *
 * Unlike a note, a recording can last minutes, so playback has to be able to
 * begin in the middle of one. On every step it is told which clips cover that
 * step, and makes what sounds match: that one rule handles starting anywhere,
 * loops, clips edited during playback, and a file that finishes loading late.
 *
 * Recordings play at their own speed whatever the tempo.
 */
export class AudioClipPlayer {
  private playing: Playing[] = [];
  /** Stopped, but still fading out or not there yet. */
  private readonly ending = new Set<Playing>();
  /** By sample address: null while loading. Not there if it failed or isn't used. */
  private readonly buffers = new Map<string, AudioBuffer | null>();

  constructor(
    private readonly context: BaseAudioContext,
    private readonly output: AudioNode,
    private readonly loadSample: (sample: string) => Promise<AudioBuffer>,
  ) {}

  get activeCount(): number {
    return this.playing.length + this.ending.size;
  }

  /** Load what these clips need, and forget the rest. Samples that failed are tried again. */
  prepare(clips: readonly AudioSongClip[]): void {
    const used = new Set(clips.map((c) => c.sample));
    for (const sample of this.buffers.keys()) if (!used.has(sample)) this.buffers.delete(sample);
    for (const sample of used) {
      if (this.buffers.has(sample)) continue;
      this.buffers.set(sample, null);
      const settle = (buffer: AudioBuffer | undefined) => {
        if (this.buffers.get(sample) !== null) return;
        if (buffer) this.buffers.set(sample, buffer);
        else this.buffers.delete(sample); // silent until the next try; the app says it's missing
      };
      this.loadSample(sample).then(settle, () => settle(undefined));
    }
  }

  forget(sample: string): void {
    this.buffers.delete(sample);
  }

  /**
   * From audio time `when` on, sound exactly `clips`, which all cover timeline
   * step `position`. `jumped` means the song didn't get here by playing on.
   */
  playAt(clips: readonly AudioSongClip[], position: number, when: number, stepSeconds: number, jumped: boolean): void {
    // Not by id: where a recording was sliced, the second clip carries on with what the first one plays.
    const next = (p: Playing) => (jumped ? undefined : clips.find((c) => c.sample === p.clip.sample && sameTime(origin(c), origin(p.clip))));
    this.playing = this.playing.filter((p) => {
      const clip = next(p);
      if (clip) p.clip = clip;
      else this.end(p, when);
      return clip !== undefined;
    });
    for (const clip of clips) {
      if (this.playing.some((p) => p.clip.id === clip.id)) continue;
      const buffer = this.buffers.get(clip.sample);
      const offset = (position - origin(clip)) * stepSeconds;
      // Its beginning may still be ahead, within this step or after it.
      if (offset <= -stepSeconds) continue;
      if (buffer && offset < buffer.duration) this.start(clip, buffer, when + Math.max(0, -offset), Math.max(0, offset));
    }
  }

  stopAll(): void {
    const now = this.context.currentTime;
    for (const p of [...this.playing, ...this.ending]) this.end(p, now);
    this.playing = [];
  }

  dispose(): void {
    for (const p of [...this.playing, ...this.ending]) {
      try {
        p.source.stop();
      } catch {
        // Already stopped on some implementations.
      }
      this.release(p);
    }
    this.playing = [];
    this.buffers.clear();
  }

  private start(clip: AudioSongClip, buffer: AudioBuffer, when: number, offset: number): void {
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    const gain = this.context.createGain();
    if (offset > 0) {
      // Beginning mid-wave would click. The true start is left alone, to keep a drum's attack.
      gain.gain.setValueAtTime(0, when);
      gain.gain.linearRampToValueAtTime(1, when + FADE_SECONDS);
    }
    source.connect(gain);
    gain.connect(this.output);
    const p: Playing = { clip, source, gain };
    // One that ends by itself stays in `playing` until its clip does, so it isn't started again.
    source.onended = () => this.release(p);
    source.start(when, offset);
    this.playing.push(p);
  }

  private end(p: Playing, when: number): void {
    p.gain.gain.cancelScheduledValues(when);
    p.gain.gain.setTargetAtTime(0, when, FADE_SECONDS / 3);
    try {
      p.source.stop(when + FADE_SECONDS * 2);
    } catch {
      // Already stopped on some implementations.
    }
    if (p.source.onended) this.ending.add(p);
  }

  private release(p: Playing): void {
    this.ending.delete(p);
    p.source.onended = null;
    p.source.disconnect();
    p.gain.disconnect();
  }
}
