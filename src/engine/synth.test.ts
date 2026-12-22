import { describe, expect, it } from 'vitest';
import { velocityToGain } from './noteVoices';
import { DEFAULT_PRESET, SYNTH_PRESETS } from './presets';
import { Synth, filterCutoff } from './synth';
import { FakeAudioContext, FakeNode } from './testing/fakes';

const ENVELOPE = DEFAULT_PRESET.settings.envelope;

function setup(settings = DEFAULT_PRESET.settings) {
  const context = new FakeAudioContext();
  const destination = new FakeNode();
  const synth = new Synth(context.asReal(), destination as unknown as AudioNode, settings);
  return { context, destination, synth };
}

describe('velocity mapping', () => {
  it('is 0 at 0, 1 at 127 and monotonic', () => {
    expect(velocityToGain(0)).toBe(0);
    expect(velocityToGain(127)).toBe(1);
    expect(velocityToGain(64)).toBeLessThan(velocityToGain(100));
    expect(velocityToGain(500)).toBe(1);
  });

  it('opens the filter with velocity', () => {
    expect(filterCutoff(440, 127)).toBeGreaterThan(filterCutoff(440, 20));
    expect(filterCutoff(10_000, 127)).toBeLessThanOrEqual(18_000);
  });
});

describe('Synth', () => {
  it('schedules a voice at the note pitch, start and length', () => {
    const { context, synth } = setup();
    synth.play(69, 127, 2, 0.5);
    const osc = context.oscillators[0]!;
    expect(osc.startTime).toBe(2);
    expect(osc.frequency.events[0]).toEqual({ type: 'set', value: 440, time: 2 });
    // Stops after the release has died away, not at note-off.
    expect(osc.stopTime).toBeGreaterThan(2.5);
    expect(osc.stopTime).toBeLessThan(2.5 + ENVELOPE.release * 2);
    expect(synth.activeVoiceCount).toBe(1);
  });

  it('shapes the envelope: silent at start, peak scaled by velocity, release at note-off', () => {
    const { context, synth } = setup();
    synth.play(60, 127, 1, 1);
    synth.play(60, 64, 1, 1);
    const [loud, soft] = context.gains.slice(1).map((g) => g.gain.events); // gains[0] is the channel
    expect(loud![0]).toEqual({ type: 'set', value: 0, time: 1 });
    const peak = (events: typeof loud) => events!.find((e) => e.type === 'ramp')!;
    expect(peak(loud).time).toBeCloseTo(1 + ENVELOPE.attack, 12);
    expect(peak(soft).value).toBeLessThan(peak(loud).value);
    expect(loud!.at(-1)).toEqual({ type: 'target', value: 0, time: 2 });
  });

  it('connects osc -> filter -> amp -> channel -> destination', () => {
    const { context, destination, synth } = setup();
    synth.play(60, 100, 0, 1);
    const [channel, amp] = context.gains;
    expect(channel!.connections.has(destination)).toBe(true);
    expect(context.oscillators[0]!.connections.has(context.filters[0]!)).toBe(true);
    expect(context.filters[0]!.connections.has(amp!)).toBe(true);
    expect(amp!.connections.has(channel!)).toBe(true);
  });

  it('disconnects a voice when it ends', () => {
    const { context, synth } = setup();
    synth.play(60, 100, 0, 1);
    context.oscillators[0]!.finish();
    expect(synth.activeVoiceCount).toBe(0);
    expect(context.oscillators[0]!.isConnected).toBe(false);
    expect(context.filters[0]!.isConnected).toBe(false);
  });

  it('stopAll() fades out and stops every voice, including future ones', () => {
    const { context, synth } = setup();
    context.currentTime = 1;
    synth.play(60, 100, 1.05, 1);
    synth.play(64, 100, 3, 1);
    synth.stopAll();
    for (const osc of context.oscillators) {
      expect(osc.stopTime).toBeGreaterThan(1);
      expect(osc.stopTime).toBeLessThan(1.05);
    }
    for (const amp of context.gains.slice(1)) {
      expect(amp.gain.events.at(-1)).toMatchObject({ type: 'target', value: 0, time: 1 });
    }
    context.oscillators.forEach((osc) => osc.finish());
    expect(synth.activeVoiceCount).toBe(0);
  });

  it('skips silent or zero-length notes', () => {
    const { context, synth } = setup();
    synth.play(60, 0, 0, 1);
    synth.play(60, 100, 0, 0);
    expect(context.oscillators).toHaveLength(0);
  });

  it('dispose() releases every voice and the channel', () => {
    const { context, synth } = setup();
    synth.play(60, 100, 0, 1);
    synth.dispose();
    expect(synth.activeVoiceCount).toBe(0);
    expect(context.gains.every((g) => !g.isConnected)).toBe(true);
  });

  it('plays every oscillator of a preset together and cleans all of them up', () => {
    // Every kind of part: plain, unison, FM, tremolo and noise, tones that ring out and tones that are held.
    for (const id of ['lead', 'supersaw', 'digital-keys', 'lofi-keys', 'trap-bell', 'choir-aah', 'grand-piano']) {
      const { context, synth } = setup(SYNTH_PRESETS.find((p) => p.id === id)!.settings);
      const before = { nodes: context.nodes.length, sources: context.sources.length, oscillators: context.oscillators.length };
      synth.play(60, 127, 1, 0.5);
      const parts = context.nodes.slice(0).filter((n) => n.isConnected).length;
      const voices = [...context.oscillators.slice(before.oscillators), ...context.sources.slice(before.sources)];
      expect(voices.length).toBeGreaterThan(0);
      expect(new Set(voices.map((v) => v.stopTime)).size).toBe(1);
      for (const v of voices) expect(v.startTime! - 1).toBeLessThan(0.01); // copies start a little apart
      const [first] = voices.filter((v) => v.onended);
      first!.finish();
      expect(synth.activeVoiceCount).toBe(0);
      expect(voices.some((v) => v.isConnected)).toBe(false);
      // Only what the notes share is left: the volume and the instrument's effects.
      expect(context.nodes.filter((n) => n.isConnected).length).toBeLessThan(parts);
      synth.dispose();
      expect(context.nodes.filter((n) => n.isConnected)).toEqual([]);
    }
  });

  it('keeps a held layer sounding after a layer that rings out has ended', () => {
    const { context, synth } = setup(SYNTH_PRESETS.find((p) => p.id === 'trap-bell')!.settings);
    synth.noteOn(60, 100, 0);
    context.sources.forEach((s) => s.finish());
    expect(synth.activeVoiceCount).toBe(1);
  });

  it('plays one note at a time when set to, sliding between notes that touch', () => {
    const { context, synth } = setup({ ...DEFAULT_PRESET.settings, mono: { glide: 0.1 } });
    const pitchAt = (i: number) => context.oscillators[i]!.frequency.events.map((e) => ('value' in e ? Math.round(e.value) : null));
    synth.play(57, 100, 0, 1);
    synth.play(69, 100, 1, 1); // touches the first
    expect(pitchAt(1)).toEqual([220, 440]);
    expect(context.oscillators[0]!.stopTime).toBeLessThan(1.05);
    synth.play(57, 100, 5, 1); // a new phrase
    expect(pitchAt(2)).toEqual([220]);
    synth.noteOn(60, 100, 7);
    synth.noteOff(60, 8);
    expect(context.oscillators.every((o) => o.stopTime !== null)).toBe(true);
  });

  it('applies its gain on top of the volume', () => {
    const { context, synth } = setup({ ...DEFAULT_PRESET.settings, gain: 0.5 });
    synth.setVolume(0.8);
    expect(synth.getVolume()).toBe(0.8);
    expect(context.gains[0]!.gain.value).toBeCloseTo(0.4);
    synth.setSettings({ ...DEFAULT_PRESET.settings, gain: 2 });
    expect(context.gains[0]!.gain.value).toBeCloseTo(1.6);
  });

  it('makes only the effects that are turned up, and keeps them once made', () => {
    const { context, synth } = setup();
    expect(context.convolvers).toHaveLength(0);
    synth.setSettings({ ...DEFAULT_PRESET.settings, reverb: 0.4 });
    expect([context.convolvers.length, context.delays.length, context.shapers.length]).toEqual([1, 0, 0]);
    synth.setSettings({ ...DEFAULT_PRESET.settings, chorus: 0.4, drive: 0.2 });
    expect([context.convolvers.length, context.delays.length, context.shapers.length]).toEqual([1, 2, 2]);
    synth.dispose();
    expect(context.nodes.filter((n) => n.isConnected)).toEqual([]);
  });

  it('balances oscillators to one level and transposes them', () => {
    const osc = { waveform: 'sine', transpose: 0, level: 1 } as const;
    const { context, synth } = setup({ ...DEFAULT_PRESET.settings, oscillators: [osc, { ...osc, transpose: 12, level: 0.25 }] });
    synth.play(69, 127, 0, 1);
    expect(context.oscillators.map((o) => (o.frequency.events[0] as { value: number }).value)).toEqual([440, 880]);
    expect(context.gains.slice(2).map((g) => g.gain.value)).toEqual([0.8, 0.2]);
  });

  it('plays chords: each note is its own voice', () => {
    const { context, synth } = setup();
    for (const pitch of [60, 64, 67]) synth.noteOn(pitch, 100, 0);
    expect(synth.activeVoiceCount).toBe(3);
    synth.noteOff(64, 1);
    expect(context.oscillators.map((o) => o.stopTime !== null)).toEqual([false, true, false]);
  });

  it('lets go of a held note when the same key is played again', () => {
    const { context, synth } = setup();
    synth.noteOn(60, 100, 0);
    synth.noteOn(60, 100, 1);
    synth.noteOff(60, 2);
    expect(context.oscillators.every((o) => o.stopTime !== null)).toBe(true);
    synth.noteOff(60, 3); // nothing held: harmless
    expect(context.oscillators[1]!.stopTime).toBeLessThan(3);
  });

  it('stops climbing when a slow note is let go early', () => {
    const slow = { ...DEFAULT_PRESET.settings, envelope: { attack: 2, decay: 1, sustain: 0.5, release: 1 } };
    const { context, synth } = setup(slow);
    synth.noteOn(60, 127, 0);
    const { gain } = context.gains[1]!;
    const top = gain.events.find((e) => e.type === 'ramp')!;
    synth.noteOff(60, 0.5);
    expect(gain.events.slice(-3)).toEqual([
      { type: 'cancel', time: 0.5 },
      { type: 'ramp', value: (top as { value: number }).value / 4, time: 0.5 },
      { type: 'target', value: 0, time: 0.5 },
    ]);
  });

  it('keeps climbing when a tempo change lengthens a note cut short in its attack', () => {
    const slow = { ...DEFAULT_PRESET.settings, envelope: { attack: 2, decay: 1, sustain: 0.5, release: 1 } };
    const { context, synth } = setup(slow);
    synth.play(60, 127, 0, 1);
    synth.retime(0.5, 5); // now ends at 0.5 + 0.5 * 5 = 3
    expect(context.gains[1]!.gain.events.slice(-4).map((e) => [e.type, e.time])).toEqual([
      ['cancel', 1],
      ['ramp', 2],
      ['target', 2],
      ['target', 3],
    ]);
  });

  it('validates volume', () => {
    const { synth } = setup();
    synth.setVolume(0.5);
    expect(synth.getVolume()).toBe(0.5);
    expect(() => synth.setVolume(-1)).toThrow(RangeError);
  });
});
