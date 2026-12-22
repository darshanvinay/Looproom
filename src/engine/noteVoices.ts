import type { Envelope } from './instrumentConfig';
import { MAX_VELOCITY } from './melody';

/**
 * The notes an instrument is playing, and everything that can happen to one
 * after it starts: release, a tempo change, stop. The synth and the sampler
 * build different nodes for a note but share all of this.
 *
 * Every note is scheduled on the audio clock when it starts, envelope
 * included. A note played by hand has no end yet, so its `noteOff` is
 * Infinity until release() sets it.
 */

/** Fade applied by stopAll(), long enough to avoid a click. */
const STOP_FADE_SECONDS = 0.015;
/** How long a note takes to end when the next one replaces it. */
const CUT_OFF_SECONDS = 0.02;

export interface NoteVoice {
  pitch: number;
  /** Audio time it starts. */
  start: number;
  /** Audio time it is released; Infinity while held. */
  noteOff: number;
  /** Gain at the top of the envelope. */
  peak: number;
  envelope: Envelope;
  /** Ignores release(): it ends when its sample does. */
  oneShot?: boolean;
  /** Started and stopped together. The first one's `ended` event ends the voice. */
  sources: readonly AudioScheduledSourceNode[];
  /** Starts one of them, if not simply at `start`. */
  startSource?: (source: AudioScheduledSourceNode, index: number) => void;
  /** The envelope. Already connected to the output. */
  amp: GainNode;
  /** Any other nodes to disconnect at the end. */
  others?: readonly AudioNode[];
}

/** MIDI velocity -> linear gain. Squared, a common perceptual curve. */
export function velocityToGain(velocity: number): number {
  const v = Math.min(MAX_VELOCITY, Math.max(0, velocity)) / MAX_VELOCITY;
  return v * v;
}

export class NoteVoices {
  private readonly voices = new Set<NoteVoice>();

  constructor(private readonly context: BaseAudioContext) {}

  /** Notes scheduled or sounding, releases included. */
  get activeCount(): number {
    return this.voices.size;
  }

  start(voice: NoteVoice): void {
    this.voices.add(voice);
    voice.sources[0]!.onended = () => this.end(voice);
    voice.amp.gain.setValueAtTime(0, voice.start);
    this.shape(voice, voice.start);
    voice.sources.forEach((source, i) => (voice.startSource ? voice.startSource(source, i) : source.start(voice.start)));
    this.stopAfterRelease(voice);
  }

  /** End every note by `when`, quickly, to make way for one that plays alone. */
  cutOff(when: number): void {
    for (const voice of this.voices) {
      voice.envelope = { ...voice.envelope, release: CUT_OFF_SECONDS };
      if (voice.noteOff > when) {
        this.moveNoteOff(voice, Math.max(when, voice.start));
      } else {
        // Let go already, but its release may still be heard.
        voice.amp.gain.setTargetAtTime(0, when, CUT_OFF_SECONDS / 3);
        stopSources(voice, when + CUT_OFF_SECONDS * 2);
      }
    }
  }

  /** Let go of the held notes at `pitch`. Harmless if there are none. */
  release(pitch: number, when: number): void {
    for (const voice of this.voices) {
      if (voice.pitch === pitch && voice.noteOff === Infinity && !voice.oneShot) {
        this.moveNoteOff(voice, Math.max(when, voice.start));
      }
    }
  }

  /**
   * Keep notes ending on the grid when the tempo changes: from audio time
   * `pivot` on, whatever remains of each note is stretched by `ratio` (new
   * step length / old step length).
   */
  retime(pivot: number, ratio: number): void {
    if (ratio === 1) return;
    for (const voice of this.voices) {
      if (voice.noteOff <= pivot || voice.noteOff === Infinity) continue;
      this.moveNoteOff(voice, pivot + (voice.noteOff - pivot) * ratio);
    }
  }

  /** Fade out and stop every note, including ones scheduled in the future. */
  stopAll(): void {
    const now = this.context.currentTime;
    for (const voice of this.voices) {
      voice.noteOff = now; // already released: nothing should move it again
      const { gain } = voice.amp;
      gain.cancelScheduledValues(now);
      gain.setTargetAtTime(0, now, STOP_FADE_SECONDS / 3);
      stopSources(voice, now + STOP_FADE_SECONDS);
    }
  }

  /** Cut everything off and disconnect it. */
  dispose(): void {
    for (const voice of [...this.voices]) {
      stopSources(voice);
      this.end(voice);
    }
  }

  private moveNoteOff(voice: NoteVoice, noteOff: number): void {
    const from = Math.min(voice.noteOff, noteOff);
    voice.noteOff = noteOff;
    voice.amp.gain.cancelScheduledValues(from);
    this.shape(voice, from);
    this.stopAfterRelease(voice);
  }

  /** Schedule the part of the envelope that lies at or after `from`. */
  private shape({ amp, start, noteOff, peak, envelope }: NoteVoice, from: number): void {
    const { attack, decay, sustain, release } = envelope;
    const attackEnd = start + attack;
    if (attackEnd >= from) {
      // Let go during the attack: stop climbing at the level reached by then.
      const reached = Math.min(attackEnd, noteOff);
      amp.gain.linearRampToValueAtTime(peak * Math.min(1, (reached - start) / attack), reached);
      // Decay toward the sustain level; setTargetAtTime approaches it exponentially.
      if (attackEnd < noteOff) amp.gain.setTargetAtTime(peak * sustain, attackEnd, decay / 3);
    }
    // Release from wherever the envelope is at note-off.
    if (noteOff !== Infinity) amp.gain.setTargetAtTime(0, noteOff, release / 3);
  }

  private stopAfterRelease(voice: NoteVoice): void {
    if (voice.noteOff === Infinity) return;
    // ~5 time constants: the release is inaudible by then.
    stopSources(voice, voice.noteOff + (voice.envelope.release * 5) / 3);
  }

  private end(voice: NoteVoice): void {
    if (!this.voices.delete(voice)) return;
    voice.sources[0]!.onended = null;
    for (const node of [...voice.sources, voice.amp, ...(voice.others ?? [])]) node.disconnect();
  }
}

function stopSources(voice: NoteVoice, when?: number): void {
  for (const source of voice.sources) {
    try {
      source.stop(when);
    } catch {
      // Already stopped on some implementations; `ended` still ends the voice.
    }
  }
}
