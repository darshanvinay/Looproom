import { VoiceSet } from './voices';

/**
 * A metronome that clicks on every beat, with a higher-pitched accent on
 * the first beat of each bar.
 *
 * The clicks are synthesized once into AudioBuffers and then played through
 * the same VoiceSet mechanism as samples. That reuses the voice cleanup and
 * stop-all logic, and avoids creating oscillator + envelope nodes per click.
 */

export interface ClickOptions {
  sampleRate: number;
  frequency: number;
  durationSeconds?: number;
}

/**
 * Render a short sine "blip" with an exponential decay envelope.
 * Pure function so it can be tested without Web Audio.
 */
export function renderClick({
  sampleRate,
  frequency,
  durationSeconds = 0.05,
}: ClickOptions): Float32Array<ArrayBuffer> {
  const length = Math.max(1, Math.round(sampleRate * durationSeconds));
  const samples = new Float32Array(length);
  // Decay to ~1% (-40 dB) by the end of the click.
  const decayPerSample = Math.log(100) / length;
  for (let i = 0; i < length; i++) {
    const envelope = Math.exp(-decayPerSample * i);
    samples[i] = Math.sin((2 * Math.PI * frequency * i) / sampleRate) * envelope;
  }
  return samples;
}

/** True when `step` lands on a beat, and whether that beat starts a bar. */
export function clickAtStep(
  step: number,
  stepsPerBeat: number,
  beatsPerBar: number,
): 'accent' | 'beat' | null {
  if (step % stepsPerBeat !== 0) return null;
  const beat = step / stepsPerBeat;
  return beat % beatsPerBar === 0 ? 'accent' : 'beat';
}

const ACCENT_FREQUENCY = 1760; // A6
const BEAT_FREQUENCY = 880; // A5

export class Metronome {
  enabled = false;
  beatsPerBar = 4;

  private readonly output: GainNode;
  private readonly voices: VoiceSet;
  private readonly accentClick: AudioBuffer;
  private readonly beatClick: AudioBuffer;

  constructor(context: BaseAudioContext, destination: AudioNode) {
    this.output = context.createGain();
    this.output.gain.value = 0.5;
    this.output.connect(destination);
    this.voices = new VoiceSet(context, this.output);
    this.accentClick = toBuffer(context, renderClick({ sampleRate: context.sampleRate, frequency: ACCENT_FREQUENCY }));
    this.beatClick = toBuffer(context, renderClick({ sampleRate: context.sampleRate, frequency: BEAT_FREQUENCY }));
  }

  /** Called by the engine for every sequencer step. */
  onStep(step: number, time: number, stepsPerBeat: number): void {
    if (!this.enabled) return;
    const click = clickAtStep(step, stepsPerBeat, this.beatsPerBar);
    if (click === 'accent') this.voices.play(this.accentClick, time);
    else if (click === 'beat') this.voices.play(this.beatClick, time);
  }

  stopAll(): void {
    this.voices.stopAll();
  }

  dispose(): void {
    this.voices.stopAll();
    this.output.disconnect();
  }
}

function toBuffer(context: BaseAudioContext, samples: Float32Array<ArrayBuffer>): AudioBuffer {
  const buffer = context.createBuffer(1, samples.length, context.sampleRate);
  buffer.copyToChannel(samples, 0);
  return buffer;
}
