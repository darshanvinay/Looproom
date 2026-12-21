import { Channel } from './channel';
import type { SynthSettings } from './instrumentConfig';
import { MAX_VELOCITY } from './melody';
import type { NotePlayer } from './notePlayer';
import { NoteVoices, velocityToGain } from './noteVoices';
import { midiToFrequency } from './pitch';
import { DEFAULT_PRESET } from './presets';

/**
 * A polyphonic subtractive synth.
 *
 * One voice per note:
 *
 *   OscillatorNode(s) -> BiquadFilter (low-pass) -> GainNode (envelope)
 *        -> channel GainNode (volume) -> destination
 *
 * Velocity sets the envelope's peak and opens the filter a little, so soft
 * notes are quieter and darker.
 */

/** Peak gain of one full-velocity voice. Leaves headroom for chords + drums. */
const VOICE_PEAK = 0.25;

/** Low-pass cutoff for a note: brighter for higher velocity and pitch. */
export function filterCutoff(frequency: number, velocity: number, brightness = 0): number {
  const v = Math.min(MAX_VELOCITY, Math.max(0, velocity)) / MAX_VELOCITY;
  return Math.min(18_000, (frequency * (2 + 6 * v) + 400) * 2 ** brightness);
}

export class Synth implements NotePlayer {
  private readonly channel: Channel;
  private readonly voices: NoteVoices;

  constructor(
    private readonly context: BaseAudioContext,
    destination: AudioNode,
    /** Can be replaced at any time; the next note uses it. */
    public settings: SynthSettings = DEFAULT_PRESET.settings,
  ) {
    this.channel = new Channel(context, destination);
    this.voices = new NoteVoices(context);
  }

  get activeVoiceCount(): number {
    return this.voices.activeCount;
  }

  getVolume(): number {
    return this.channel.getVolume();
  }

  setVolume(volume: number): void {
    this.channel.setVolume(volume);
  }

  /** The note sounds from `when` for `duration` seconds, then releases. */
  play(pitch: number, velocity: number, when: number, duration: number): void {
    const peak = VOICE_PEAK * velocityToGain(velocity);
    const { oscillators, envelope, brightness, resonance } = this.settings;
    const totalLevel = oscillators.reduce((sum, o) => sum + o.level, 0);
    if (peak <= 0 || duration <= 0 || totalLevel <= 0) return;

    const ctx = this.context;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = resonance;
    filter.frequency.setValueAtTime(filterCutoff(midiToFrequency(pitch), velocity, brightness), when);
    const amp = ctx.createGain();
    filter.connect(amp);
    amp.connect(this.channel.input);

    const others: AudioNode[] = [filter];
    const sources = oscillators.map(({ waveform, transpose, level }) => {
      const osc = ctx.createOscillator();
      osc.type = waveform;
      osc.frequency.setValueAtTime(midiToFrequency(pitch + transpose), when);
      if (oscillators.length === 1) {
        osc.connect(filter);
      } else {
        const balance = ctx.createGain();
        balance.gain.value = level / totalLevel;
        osc.connect(balance);
        balance.connect(filter);
        others.push(balance);
      }
      return osc;
    });
    this.voices.start({ pitch, start: when, noteOff: when + duration, peak, envelope, sources, amp, others });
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
  }
}
