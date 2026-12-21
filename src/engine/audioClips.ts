import type { AudioSongClip } from './song';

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
 *   AudioBufferSourceNode -> GainNode (fades) -> track bus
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
    const continues = (p: Playing) =>
      !jumped && clips.some((c) => c.id === p.clip.id && c.start === p.clip.start && c.sample === p.clip.sample);
    for (const p of this.playing) if (!continues(p)) this.end(p, when);
    this.playing = this.playing.filter(continues);
    for (const clip of clips) {
      if (this.playing.some((p) => p.clip.id === clip.id)) continue;
      const buffer = this.buffers.get(clip.sample);
      const offset = (position - clip.start) * stepSeconds;
      if (buffer && offset < buffer.duration) this.start(clip, buffer, when, offset);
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
