import { Channel } from './channel';
import type { SynthSettings } from './instrumentConfig';
import { InstrumentEffects, hasEffects } from './instrumentEffects';
import { MAX_VELOCITY } from './melody';
import type { NotePlayer } from './notePlayer';
import { NoteVoices, velocityToGain } from './noteVoices';
import { midiToFrequency } from './pitch';
import { DEFAULT_PRESET } from './presets';
import { ToneBank } from './tones/toneBank';

/**
 * A polyphonic synth.
 *
 * One voice per note:
 *
 *   oscillators, tones ─► filter ─► envelope ─► effects ─► volume ─► destination
 *   noise ──────────────────────────┘
 *
 * An instrument uses only what its settings name, down to one oscillator. The
 * effects are shared by all its notes. Velocity sets the envelope's peak and
 * opens the filter a little, so soft notes are quieter and darker.
 */

/** Peak gain of one full-velocity voice. Leaves headroom for chords + drums. */
const VOICE_PEAK = 0.25;
/** How long the slow wave takes to reach full strength after its delay. */
const LFO_FADE_SECONDS = 0.4;

/** Cutoff for a note: brighter for higher velocity and pitch. */
export function filterCutoff(frequency: number, velocity: number, brightness = 0): number {
  const v = Math.min(MAX_VELOCITY, Math.max(0, velocity)) / MAX_VELOCITY;
  return Math.min(18_000, (frequency * (2 + 6 * v) + 400) * 2 ** brightness);
}

/** Collects the nodes of one note while it's put together. */
interface Parts {
  /** Those that sound until they are stopped, before those that end by themselves. */
  endless: AudioScheduledSourceNode[];
  /** With how long they last, in seconds. */
  ending: { source: AudioBufferSourceNode; seconds: number }[];
  others: AudioNode[];
  starts: Map<AudioScheduledSourceNode, () => void>;
  /** Everything vibrato moves. */
  detunes: AudioParam[];
  /** The volume that tremolo moves. */
  tremolo?: AudioParam;
}

export class Synth implements NotePlayer {
  private readonly channel: Channel;
  private readonly voices: NoteVoices;
  private effects: InstrumentEffects | null = null;
  /** The last note started, for sliding on from it. */
  private last: { pitch: number; end: number } | null = null;
  private volume = 1;

  constructor(
    private readonly context: BaseAudioContext,
    destination: AudioNode,
    private settings: SynthSettings = DEFAULT_PRESET.settings,
    private readonly tones: ToneBank = new ToneBank(context),
  ) {
    this.channel = new Channel(context, destination);
    this.voices = new NoteVoices(context);
    this.setSettings(settings);
  }

  get activeVoiceCount(): number {
    return this.voices.activeCount;
  }

  /** Effects change at once, everything else with the next note. */
  setSettings(settings: SynthSettings): void {
    this.settings = settings;
    if (this.effects) this.effects.update(settings);
    else if (hasEffects(settings)) this.effects = new InstrumentEffects(this.context, this.channel.input, settings);
    for (const { id, transpose } of settings.tones ?? []) this.tones.prepare(id, transpose);
    this.setVolume(this.volume);
  }

  getVolume(): number {
    return this.volume;
  }

  setVolume(volume: number): void {
    this.volume = volume;
    // After the effects, so how hard the drive works doesn't depend on it.
    this.channel.setVolume(volume * (this.settings.gain ?? 1));
  }

  /** The note sounds from `when` for `duration` seconds, then releases. */
  play(pitch: number, velocity: number, when: number, duration: number): void {
    const { settings, context } = this;
    const { oscillators, tones = [], noise, envelope, mono, lfo } = settings;
    const peak = VOICE_PEAK * velocityToGain(velocity);
    const totalLevel = [...oscillators, ...tones].reduce((sum, layer) => sum + layer.level, 0);
    if (peak <= 0 || duration <= 0 || (totalLevel <= 0 && !noise)) return;

    const slideFrom = this.makeWay(pitch, when, duration);
    const parts: Parts = { endless: [], ending: [], others: [], starts: new Map(), detunes: [] };
    const { input, output, cutoffs } = this.createFilter(parts, pitch, velocity, when);
    const amp = context.createGain();
    output.connect(amp);
    amp.connect(lfo?.volume ? this.createTremolo(parts, lfo.volume) : this.out);

    const plain = oscillators.length === 1 && tones.length === 0;
    for (const layer of oscillators) this.addOscillator(parts, input, layer, plain ? 1 : layer.level / totalLevel, pitch, velocity, when, slideFrom);
    for (const layer of tones) this.addTone(parts, input, layer, layer.level / totalLevel, pitch, when, slideFrom);
    if (noise) this.addNoise(parts, amp, noise, when);
    if (lfo) this.addLfo(parts, lfo, cutoffs, when);

    const { endless, ending, others, starts } = parts;
    ending.sort((a, b) => b.seconds - a.seconds);
    this.voices.start({
      pitch,
      start: when,
      noteOff: when + duration,
      peak,
      envelope: mono && slideFrom !== null ? { ...envelope, attack: Math.min(envelope.attack, 0.01) } : envelope,
      sources: [...endless, ...ending.map((e) => e.source)],
      startSource: (source) => (starts.get(source) ?? (() => source.start(when)))(),
      amp,
      others,
    });
  }

  noteOn(pitch: number, velocity: number, when: number): void {
    this.voices.release(pitch, when);
    this.play(pitch, velocity, when, Infinity);
  }

  noteOff(pitch: number, when: number): void {
    this.voices.release(pitch, when);
    if (this.last?.pitch === pitch) this.last.end = Math.min(this.last.end, when);
  }

  retime(pivot: number, ratio: number): void {
    this.voices.retime(pivot, ratio);
  }

  stopAll(): void {
    this.voices.stopAll();
    this.last = null;
  }

  silence(): void {
    this.effects?.silence();
  }

  dispose(): void {
    this.voices.dispose();
    this.effects?.dispose();
    this.channel.dispose();
  }

  private get out(): AudioNode {
    return this.effects?.input ?? this.channel.input;
  }

  /** For an instrument that plays one note at a time. Gives the pitch to slide from, or null. */
  private makeWay(pitch: number, when: number, duration: number): number | null {
    const { mono } = this.settings;
    if (!mono) return null;
    this.voices.cutOff(when);
    const last = this.last;
    this.last = { pitch, end: when + duration };
    // Notes that just touch count, whatever rounding does to them.
    return last && last.end >= when - 0.005 && last.pitch !== pitch ? last.pitch : null;
  }

  private createFilter(parts: Parts, pitch: number, velocity: number, when: number) {
    const { filter = 'lowpass', steep, brightness, resonance, sweep } = this.settings;
    const cutoff = filterCutoff(midiToFrequency(pitch), velocity, brightness);
    const stages = Array.from({ length: steep ? 2 : 1 }, (_, i) => {
      const stage = this.context.createBiquadFilter();
      stage.type = filter;
      // One peak is enough: two in a row would whistle.
      stage.Q.value = i === 0 ? resonance : 0.5;
      const { frequency } = stage;
      frequency.setValueAtTime(cutoff, when);
      if (sweep) {
        const top = Math.min(18_000, Math.max(30, cutoff * 2 ** sweep.octaves));
        frequency.linearRampToValueAtTime(top, when + sweep.attack);
        frequency.setTargetAtTime(cutoff + (top - cutoff) * sweep.sustain, when + sweep.attack, sweep.decay / 3);
      }
      return stage;
    });
    parts.others.push(...stages);
    const [input] = stages;
    const output = stages.at(-1)!;
    if (output !== input) input!.connect(output);
    return { input: input!, output, cutoffs: stages };
  }

  /** Where a layer enters the filter, at its level, dying away if it should. */
  private createStrip(parts: Parts, into: AudioNode, level: number, when: number, decay?: number): GainNode {
    const strip = this.context.createGain();
    strip.gain.value = level;
    if (decay !== undefined) {
      strip.gain.setValueAtTime(level, when);
      strip.gain.setTargetAtTime(0, when, decay / 5);
    }
    strip.connect(into);
    parts.others.push(strip);
    return strip;
  }

  private addOscillator(
    parts: Parts,
    into: AudioNode,
    { waveform, transpose, unison = 1, spread = 0, decay, fm }: SynthSettings['oscillators'][number],
    level: number,
    pitch: number,
    velocity: number,
    when: number,
    slideFrom: number | null,
  ): void {
    const count = Math.round(unison);
    // Copies that aren't in step add up to less than their number.
    const strip = level === 1 && count === 1 && decay === undefined ? into : this.createStrip(parts, into, level / Math.sqrt(count), when, decay);
    const sides = count === 1 ? [strip] : [-0.7, 0.7, 0].slice(0, count % 2 === 1 ? 3 : 2).map((side) => this.createPanner(parts, strip, side));
    for (let i = 0; i < count; i++) {
      const osc = this.context.createOscillator();
      osc.type = waveform;
      const place = count === 1 ? 0 : (2 * i) / (count - 1) - 1;
      const own = pitch + transpose + place * spread;
      const frequency = midiToFrequency(own);
      this.setPitch(osc.frequency, frequency, when, slideFrom === null ? null : slideFrom - pitch);
      if (fm) this.addFm(parts, osc, fm, frequency, velocity, when);
      const middle = count % 2 === 1 && i === (count - 1) / 2;
      osc.connect(count === 1 ? strip : sides[middle ? 2 : i % 2]!);
      parts.endless.push(osc);
      if (osc.detune) parts.detunes.push(osc.detune);
      // All starting at the same point of the wave would be a thump on every note.
      if (count > 1) parts.starts.set(osc, () => osc.start(when + Math.random() / frequency));
    }
  }

  private createPanner(parts: Parts, into: AudioNode, side: number): AudioNode {
    const panner = this.context.createStereoPanner();
    panner.pan.value = side;
    panner.connect(into);
    parts.others.push(panner);
    return panner;
  }

  private addFm(
    parts: Parts,
    osc: OscillatorNode,
    { ratio, depth, decay, sustain }: NonNullable<SynthSettings['oscillators'][number]['fm']>,
    frequency: number,
    velocity: number,
    when: number,
  ): void {
    const bender = this.context.createOscillator();
    bender.frequency.setValueAtTime(frequency * ratio, when);
    const amount = this.context.createGain();
    // High notes would turn to hiss with the same bending.
    const hertz = depth * frequency * ratio * (0.35 + (0.65 * velocity) / MAX_VELOCITY) * Math.min(1, (900 / frequency) ** 0.5);
    amount.gain.setValueAtTime(hertz, when);
    amount.gain.setTargetAtTime(hertz * sustain, when, decay / 3);
    bender.connect(amount);
    amount.connect(osc.frequency);
    parts.endless.push(bender);
    parts.others.push(amount);
  }

  private addTone(
    parts: Parts,
    into: AudioNode,
    { id, transpose, decay }: NonNullable<SynthSettings['tones']>[number],
    level: number,
    pitch: number,
    when: number,
    slideFrom: number | null,
  ): void {
    const { buffer, pitch: made, loops } = this.tones.note(id, pitch + transpose);
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.loop = loops;
    const rate = 2 ** ((pitch + transpose - made) / 12);
    this.setPitch(source.playbackRate, rate, when, slideFrom === null ? null : slideFrom - pitch);
    source.connect(this.createStrip(parts, into, level, when, decay));
    // Not every browser can bend a sample.
    if (source.detune) parts.detunes.push(source.detune);
    if (loops) {
      parts.endless.push(source);
      // Anywhere in the loop, so repeated notes aren't identical.
      parts.starts.set(source, () => source.start(when, Math.random() * buffer.duration));
    } else {
      parts.ending.push({ source, seconds: buffer.duration / rate });
    }
  }

  private addNoise(parts: Parts, into: AudioNode, { level, cutoff, decay }: NonNullable<SynthSettings['noise']>, when: number): void {
    const source = this.context.createBufferSource();
    source.buffer = noiseBuffer(this.context);
    source.loop = true;
    const tone = this.context.createBiquadFilter();
    tone.type = 'bandpass';
    tone.Q.value = 0.6;
    tone.frequency.value = cutoff;
    source.connect(tone);
    tone.connect(this.createStrip(parts, into, level, when, decay));
    parts.others.push(tone);
    parts.endless.push(source);
    parts.starts.set(source, () => source.start(when, Math.random()));
  }

  private createTremolo(parts: Parts, depth: number): GainNode {
    const tremolo = this.context.createGain();
    tremolo.gain.value = 1 - depth / 2;
    tremolo.connect(this.out);
    parts.others.push(tremolo);
    parts.tremolo = tremolo.gain;
    return tremolo;
  }

  private addLfo(
    parts: Parts,
    { rate, delay, pitch, brightness, volume }: NonNullable<SynthSettings['lfo']>,
    cutoffs: readonly BiquadFilterNode[],
    when: number,
  ): void {
    const wave = this.context.createOscillator();
    wave.frequency.value = rate;
    parts.endless.push(wave);
    const move = (params: readonly AudioParam[], amount: number) => {
      if (amount === 0 || params.length === 0) return;
      const depth = this.context.createGain();
      depth.gain.setValueAtTime(delay === 0 ? amount : 0, when);
      if (delay > 0) {
        depth.gain.setValueAtTime(0, when + delay);
        depth.gain.linearRampToValueAtTime(amount, when + delay + LFO_FADE_SECONDS);
      }
      wave.connect(depth);
      for (const param of params) depth.connect(param);
      parts.others.push(depth);
    };
    move(parts.detunes, pitch);
    move(cutoffs.map((f) => f.detune), brightness * 1200);
    move(parts.tremolo ? [parts.tremolo] : [], volume / 2);
  }

  /** Set a pitch, sliding into it from the last note or from the instrument's own bend. */
  private setPitch(param: AudioParam, value: number, when: number, slide: number | null): void {
    const { bend, mono } = this.settings;
    if (slide !== null && mono && mono.glide > 0) {
      param.setValueAtTime(value * 2 ** (slide / 12), when);
      param.exponentialRampToValueAtTime(value, when + mono.glide);
    } else if (bend && slide === null) {
      param.setValueAtTime(value * 2 ** (bend.semitones / 12), when);
      param.setTargetAtTime(value, when, bend.seconds / 4);
    } else {
      param.setValueAtTime(value, when);
    }
  }
}

const noiseBuffers = new WeakMap<BaseAudioContext, AudioBuffer>();

function noiseBuffer(context: BaseAudioContext): AudioBuffer {
  let buffer = noiseBuffers.get(context);
  if (!buffer) {
    buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
    const samples = new Float32Array(buffer.length);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    buffer.copyToChannel(samples, 0);
    noiseBuffers.set(context, buffer);
  }
  return buffer;
}
