import { midiToFrequency } from './pitch';
import { MAX_VELOCITY } from './melody';

/**
 * A minimal polyphonic subtractive synth for the piano roll.
 *
 * One voice per note:
 *
 *   OscillatorNode (sawtooth) -> BiquadFilter (low-pass) -> GainNode (envelope)
 *        -> synth channel GainNode (volume) -> destination (master bus)
 *
 * Everything is scheduled on the audio clock up front: oscillator start/stop
 * and the whole ADSR envelope are set when the note is scheduled, so timing
 * is as exact as the drum samples. Velocity sets the envelope peak and opens
 * the filter a little, so soft notes are quieter and darker.
 *
 * Like VoiceSet, every node is tracked and disconnected once the oscillator
 * ends, including notes cancelled by stopAll().
 */

export const ENVELOPE = {
  attack: 0.005,
  decay: 0.15,
  sustain: 0.6,
  release: 0.12,
} as const;

/** Peak gain of one full-velocity voice. Leaves headroom for chords + drums. */
const VOICE_PEAK = 0.25;
/** Fade applied by stopAll(), long enough to avoid a click. */
const STOP_FADE_SECONDS = 0.015;
const VOLUME_RAMP_SECONDS = 0.01;

/** MIDI velocity -> linear gain. Squared, a common perceptual curve. */
export function velocityToGain(velocity: number): number {
  const v = Math.min(MAX_VELOCITY, Math.max(0, velocity)) / MAX_VELOCITY;
  return v * v;
}

/** Low-pass cutoff for a note: brighter for higher velocity and pitch. */
export function filterCutoff(frequency: number, velocity: number): number {
  const v = Math.min(MAX_VELOCITY, Math.max(0, velocity)) / MAX_VELOCITY;
  return Math.min(18_000, frequency * (2 + 6 * v) + 400);
}

interface SynthVoice {
  osc: OscillatorNode;
  filter: BiquadFilterNode;
  amp: GainNode;
  /** Audio time the note is released. */
  noteOff: number;
}

export class Synth {
  private readonly context: BaseAudioContext;
  private readonly channel: GainNode;
  private readonly voices = new Set<SynthVoice>();
  private volume = 1;

  constructor(context: BaseAudioContext, destination: AudioNode) {
    this.context = context;
    this.channel = context.createGain();
    this.channel.connect(destination);
  }

  get activeVoiceCount(): number {
    return this.voices.size;
  }

  getVolume(): number {
    return this.volume;
  }

  setVolume(volume: number): void {
    if (!Number.isFinite(volume) || volume < 0) {
      throw new RangeError(`Volume must be a finite number >= 0, got ${volume}`);
    }
    this.volume = volume;
    const param = this.channel.gain;
    const now = this.context.currentTime;
    param.cancelScheduledValues(now);
    param.setTargetAtTime(volume, now, VOLUME_RAMP_SECONDS / 3);
  }

  /**
   * Schedule a note. It sounds from `when` for `duration` seconds, then
   * releases over ENVELOPE.release.
   */
  play(pitch: number, velocity: number, when: number, duration: number): void {
    const ctx = this.context;
    const frequency = midiToFrequency(pitch);
    const peak = VOICE_PEAK * velocityToGain(velocity);
    if (peak <= 0 || duration <= 0) return;

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(frequency, when);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 0.7;
    filter.frequency.setValueAtTime(filterCutoff(frequency, velocity), when);

    const amp = ctx.createGain();
    const { attack, decay, sustain, release } = ENVELOPE;
    const gain = amp.gain;
    const noteOff = when + duration;
    gain.setValueAtTime(0, when);
    gain.linearRampToValueAtTime(peak, when + Math.min(attack, duration));
    // Decay toward the sustain level; setTargetAtTime approaches it exponentially.
    gain.setTargetAtTime(peak * sustain, when + Math.min(attack, duration), decay / 3);
    // Release from wherever the envelope is at note-off.
    gain.setTargetAtTime(0, noteOff, release / 3);

    osc.connect(filter);
    filter.connect(amp);
    amp.connect(this.channel);

    const voice: SynthVoice = { osc, filter, amp, noteOff };
    this.voices.add(voice);
    osc.onended = () => this.release(voice);
    osc.start(when);
    // ~5 time constants: the release is inaudible by then.
    osc.stop(noteOff + release * 5 / 3);
  }

  /**
   * Keep held notes ending on the grid when the tempo changes: from audio time
   * `pivot` on, whatever remains of each note is stretched by `ratio` (new
   * step length / old step length).
   */
  retime(pivot: number, ratio: number): void {
    if (ratio === 1) return;
    for (const voice of this.voices) {
      if (voice.noteOff <= pivot) continue;
      const noteOff = pivot + (voice.noteOff - pivot) * ratio;
      // The release is the only automation at or after the old note-off.
      voice.amp.gain.cancelScheduledValues(voice.noteOff);
      voice.amp.gain.setTargetAtTime(0, noteOff, ENVELOPE.release / 3);
      voice.osc.stop(noteOff + ENVELOPE.release * 5 / 3);
      voice.noteOff = noteOff;
    }
  }

  /** Fade out and stop every voice, including ones scheduled in the future. */
  stopAll(): void {
    const now = this.context.currentTime;
    for (const voice of this.voices) {
      voice.noteOff = now; // already released: retime() must leave it alone
      const gain = voice.amp.gain;
      gain.cancelScheduledValues(now);
      gain.setTargetAtTime(0, now, STOP_FADE_SECONDS / 3);
      try {
        voice.osc.stop(now + STOP_FADE_SECONDS);
      } catch {
        // Already stopped on some implementations; `ended` still releases it.
      }
    }
  }

  dispose(): void {
    for (const voice of [...this.voices]) {
      try {
        voice.osc.stop();
      } catch {
        // ignore, see stopAll()
      }
      this.release(voice);
    }
    this.channel.disconnect();
  }

  private release(voice: SynthVoice): void {
    if (!this.voices.delete(voice)) return;
    voice.osc.onended = null;
    voice.osc.disconnect();
    voice.filter.disconnect();
    voice.amp.disconnect();
  }
}
