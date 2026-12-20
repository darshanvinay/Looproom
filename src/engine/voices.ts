/**
 * Plays one-shot AudioBuffers and keeps track of every node it creates, so
 * nothing is left connected to the graph after it has finished or been
 * stopped.
 *
 * Each voice is a short chain:  AudioBufferSourceNode -> GainNode -> output
 *
 * AudioBufferSourceNodes are single-use by design (you cannot start one
 * twice), so a new source is created per hit. They are cheap. What matters
 * is that each one is disconnected when it ends, otherwise the GainNode it
 * feeds stays alive in the graph.
 */

interface Voice {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

export class VoiceSet {
  private readonly voices = new Set<Voice>();

  constructor(
    private readonly context: BaseAudioContext,
    private readonly output: AudioNode,
  ) {}

  /** Number of voices that are scheduled or still playing. */
  get activeCount(): number {
    return this.voices.size;
  }

  /**
   * Schedule `buffer` to start at audio time `when`.
   * @param gain linear gain for this hit only (e.g. velocity or an accent)
   */
  play(buffer: AudioBuffer, when: number, gain = 1): void {
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    const gainNode = this.context.createGain();
    gainNode.gain.value = gain;
    source.connect(gainNode);
    gainNode.connect(this.output);

    const voice: Voice = { source, gain: gainNode };
    this.voices.add(voice);

    // `ended` fires both when the buffer finishes naturally and after stop(),
    // including stop() on a voice that was scheduled but never started.
    source.onended = () => this.release(voice);
    source.start(when);
  }

  /** Stop everything now, including voices scheduled in the future. */
  stopAll(): void {
    for (const voice of this.voices) {
      try {
        voice.source.stop();
      } catch {
        // stop() can throw on some older implementations if the node already
        // ended; it is safe to ignore because we release it below anyway.
      }
      // Release immediately rather than waiting for `ended`: after stop(),
      // nothing else will ever reference this voice.
      this.release(voice);
    }
  }

  private release(voice: Voice): void {
    if (!this.voices.delete(voice)) return; // already released
    voice.source.onended = null;
    voice.source.disconnect();
    voice.gain.disconnect();
  }
}
