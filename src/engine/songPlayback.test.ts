import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInstrument } from '../sounds/sound';
import { AudioEngine, START_DELAY_SECONDS } from './audioEngine';
import type { MelodyClip } from './melody';
import { stepsFromString } from './pattern';
import { midiToFrequency } from './pitch';
import { SYNTH_PRESETS } from './presets';
import type { AudioSongClip, MelodySongClip, Song } from './song';
import type { ChannelConfig } from './mixer/mixerConfig';
import { FakeAudioContext, ManualTicker, FakeGain, type FakeNode } from './testing/fakes';

/** The whole engine in song mode, with fake Web Audio and a hand-driven ticker. */

const STEP = 0.125; // a sixteenth at 120 BPM
const T0 = 1 + START_DELAY_SECONDS;
const beat = { length: 16, tracks: { kick: stepsFromString('x---------------') } };
const tune: MelodyClip = { length: 16, notes: [{ id: 'a', pitch: 60, start: 0, duration: 4, velocity: 100 }] };
const instrument = { ...createInstrument('a'), volume: 1 };
const mix = { muted: false };
const channel = (id: string, change: Partial<ChannelConfig> = {}): ChannelConfig => ({ id, volume: 1, pan: 0, muted: false, soloed: false, effects: [], sends: [], ...change });

function makeSong(drumStarts: number[], melodyStarts: number[], drumMix = mix, melodyMix = mix): Song {
  return {
    tracks: [
      { ...drumMix, id: 'drums', source: 'drums', clips: drumStarts.map((start) => ({ start, length: 16, content: beat })) },
      { ...melodyMix, id: 'melody', source: 'melody', clips: melodyStarts.map((start) => ({ start, length: 16, content: tune, instrument })) },
    ],
  };
}

describe('AudioEngine song mode', () => {
  let context: FakeAudioContext;
  let ticker: ManualTicker;
  let engine: AudioEngine;

  beforeEach(async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new ArrayBuffer(4))));
    context = new FakeAudioContext();
    ticker = new ManualTicker();
    engine = new AudioEngine({ bpm: 120, createContext: () => context.asReal(), createTicker: () => ticker });
    await engine.loadInstrument('kick', '/kick.wav');
    engine.setPlaybackMode('song');
    context.currentTime = 1;
  });
  afterEach(() => vi.unstubAllGlobals());

  const advanceTo = (time: number) => {
    while (context.currentTime < time - 0.025) {
      context.currentTime += 0.025;
      ticker.fire();
    }
    context.currentTime = time;
    ticker.fire();
  };
  const at = (step: number) => T0 + step * STEP;
  /** Start times expressed as steps since playback began. */
  const inSteps = (times: (number | null)[]) => times.map((t) => Math.round(((t! - T0) / STEP) * 1e6) / 1e6);
  const kicks = () => inSteps(context.sources.map((s) => s.startTime));
  const notes = () => inSteps(context.oscillators.map((o) => o.startTime));

  it('plays clips on both tracks at their timeline positions, on one clock', async () => {
    engine.setSong(makeSong([0, 32], [16, 32]));
    await engine.start();
    advanceTo(at(40));
    expect(kicks()).toEqual([0, 32]);
    expect(notes()).toEqual([16, 32]);
    expect(context.sources[1]!.startTime).toBe(context.oscillators[1]!.startTime);
  });

  it('ignores the pattern-mode pattern and melody', async () => {
    engine.setPattern({ length: 1, tracks: { kick: [true] } });
    engine.setMelody(tune);
    engine.setSong(makeSong([16], []));
    await engine.start();
    advanceTo(at(20));
    expect(kicks()).toEqual([16]);
    expect(notes()).toEqual([]);
  });

  it('stops by itself at the end, on time, and lets the tail ring', async () => {
    const ended = vi.fn();
    engine.onPlaybackEnd(ended);
    engine.setSong(makeSong([0], []));
    await engine.start();
    advanceTo(at(16) - 0.01);
    expect(engine.isPlaying).toBe(true);
    expect(ended).not.toHaveBeenCalled();
    advanceTo(at(16) + 0.001);
    expect(engine.isPlaying).toBe(false);
    expect(ticker.running).toBe(false);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(engine.playheadPosition).toBeNull();
    expect(context.sources[0]!.stopped).toBe(false);
  });

  it('starts from a position and can be played again after ending', async () => {
    engine.setSong(makeSong([0, 16], []));
    await engine.start(16);
    advanceTo(at(2.5));
    expect(kicks()).toEqual([0]); // the second clip's kick, right away
    expect(engine.playheadPosition).toBeCloseTo(18.5, 6);
    advanceTo(at(17));
    expect(engine.isPlaying).toBe(false);
    await engine.start(0);
    expect(engine.isPlaying).toBe(true);
    expect(context.sources).toHaveLength(2);
  });

  it('repeats the loop range seamlessly and never ends inside it', async () => {
    engine.setSong(makeSong([0, 16], [16]));
    engine.setLoop({ start: 16, end: 32 });
    await engine.start(16);
    advanceTo(at(50));
    expect(kicks()).toEqual([0, 16, 32, 48]);
    expect(notes()).toEqual([0, 16, 32, 48]);
    expect(engine.playheadPosition).toBeCloseTo(18, 6);
    engine.setLoop(null);
    advanceTo(at(65));
    expect(engine.isPlaying).toBe(false);
  });

  it('cuts notes at the loop end instead of letting them hang over', async () => {
    engine.setSong(makeSong([], [0]));
    engine.setLoop({ start: 0, end: 2 });
    await engine.start();
    advanceTo(at(1));
    const osc = context.oscillators[0]!;
    expect(osc.stopTime! - osc.startTime!).toBeCloseTo(2 * STEP + 0.2, 6);
  });

  it('stays on the timeline after a stall drops steps', async () => {
    engine.setSong(makeSong([0, 16, 32], []));
    await engine.start();
    advanceTo(at(2));
    context.currentTime = at(28.5); // frozen tab
    ticker.fire();
    advanceTo(at(33));
    expect(kicks()).toEqual([0, 32]);
    expect(engine.playheadPosition).toBeCloseTo(33, 6);
  });

  it('keeps clips aligned and held notes on the beat through a tempo change', async () => {
    engine.setSong(makeSong([0, 16], [0, 16]));
    await engine.start();
    advanceTo(at(1)); // step 1 is scheduled; step 2 is the first at the new tempo
    engine.setBpm(60);
    const step2 = at(2);
    // Note 'a' ends at step 4: two steps after step 2, now twice as long.
    expect(context.oscillators[0]!.stopTime).toBeCloseTo(step2 + 2 * 2 * STEP + 0.2, 6);
    advanceTo(step2 + 15 * 2 * STEP);
    expect(context.sources[1]!.startTime).toBeCloseTo(step2 + 14 * 2 * STEP, 6);
    expect(context.oscillators[1]!.startTime).toBe(context.sources[1]!.startTime);
  });

  it('stop() silences everything scheduled and forgets the position', async () => {
    engine.setSong(makeSong([0], [0]));
    await engine.start();
    advanceTo(at(1));
    engine.stop();
    expect(context.sources.every((s) => s.stopped && !s.isConnected)).toBe(true);
    expect(context.oscillators[0]!.stopTime).toBeLessThanOrEqual(context.currentTime + 0.02);
    engine.setBpm(60); // must not bring the stopped note back
    expect(context.oscillators[0]!.stopTime).toBeLessThanOrEqual(context.currentTime + 0.02);
    expect(engine.playheadPosition).toBeNull();
  });

  /** The nodes from a voice to the speakers. Fails if the sound ever splits, which would double it. */
  const pathOf = (node: FakeNode): FakeNode[] => {
    const next = [...node.connections];
    expect(next.length).toBeLessThanOrEqual(1);
    return next[0] ? [next[0], ...pathOf(next[0])] : [];
  };
  /** The volume a voice reaches the output at, not counting its own envelope. */
  const loudness = (voice: FakeNode) => {
    const path = pathOf(voice);
    expect(path.at(-1)).toBe(context.destination);
    const afterEnvelope = path.slice(path.findIndex((n) => n instanceof FakeGain) + 1);
    return afterEnvelope.reduce((volume, n) => volume * ((n as FakeGain).gain?.value ?? 1), 1);
  };

  it("applies a track's mute in song mode only, and the mixer in both", async () => {
    const drums = (song: Song) => ({ tracks: song.tracks.map((t) => ({ ...t, channelId: t.id })) }) as Song;
    engine.setMixer({ master: { volume: 0.5, effects: [] }, sends: [], channels: [channel('drums', { volume: 0.5 }), channel('melody')] });
    engine.setSong(drums(makeSong([0], [0])));
    await engine.previewInstrument('kick');
    const [kick] = context.sources;
    expect(loudness(kick!)).toBe(0.25);
    engine.setSong(drums(makeSong([0], [0], { muted: true })));
    expect(loudness(kick!)).toBe(0);
    engine.setPlaybackMode('pattern');
    await engine.previewInstrument('kick');
    expect(loudness(context.sources[1]!)).toBe(0.25);
    engine.setMixer({ master: { volume: 1, effects: [] }, sends: [], channels: [channel('drums'), channel('melody', { soloed: true })] });
    expect(loudness(context.sources[1]!)).toBe(0);
  });

  describe('routing', () => {
    const channels = [channel('d', { volume: 0.1 }), channel('m', { volume: 0.2 }), channel('own', { volume: 0.3 })];
    const mixer = { master: { volume: 1, effects: [] }, sends: [], channels };
    const song = (routes = {}, melodyChannel?: string, trackChannel = 'm'): Song => ({
      tracks: [
        { ...mix, id: 'drums', source: 'drums', channelId: 'd', routes, clips: [{ start: 0, length: 16, content: beat }] },
        {
          ...mix,
          id: 'melody',
          source: 'melody',
          channelId: trackChannel,
          clips: [{ start: 0, length: 16, content: tune, instrument, channelId: melodyChannel }],
          recordings: [{ id: 'r', start: 0, length: 16, sample: '/loop.wav' }],
        },
      ],
    });
    const levels = () => ({ kick: loudness(context.sources[0]!), loop: loudness(context.sources[1]!), note: loudness(context.oscillators[0]!) });
    beforeEach(async () => {
      context.decodeAudioData = (async () => ({ duration: 100 })) as never;
      engine.setMixer(mixer);
      engine.setSong(song());
      await new Promise((resolve) => setTimeout(resolve));
      await engine.start();
      advanceTo(at(1));
    });

    it('sends each track to its channel, and nothing twice', () => {
      expect(levels()).toEqual({ kick: 0.1, loop: 0.2, note: 0.2 });
    });

    it('moves a sounding drum, melody or track to another channel', () => {
      engine.setSong(song({ kick: 'own' }, 'own'));
      expect(levels()).toEqual({ kick: 0.3, loop: 0.2, note: 0.3 });
      engine.setSong(song({}, undefined, 'd'));
      expect(levels()).toEqual({ kick: 0.1, loop: 0.1, note: 0.1 });
    });

    it('falls back to the Master when a channel is deleted, and returns when it is back', () => {
      engine.setMixer({ ...mixer, channels: [channels[0]!] });
      expect(levels()).toEqual({ kick: 0.1, loop: 1, note: 1 });
      engine.setMixer(mixer);
      expect(levels()).toEqual({ kick: 0.1, loop: 0.2, note: 0.2 });
    });

    it('plays the open melody through the channel it is given', async () => {
      engine.setPlaybackMode('pattern');
      engine.setMelodyChannel('own');
      await engine.previewNote(60);
      expect(loudness(context.oscillators.at(-1)!)).toBeCloseTo(0.3);
    });

    it('keeps the metronome and sounds being tried out of the mixer', async () => {
      engine.setMixer({ master: { volume: 0, effects: [] }, sends: [], channels });
      await engine.previewSample('/try.wav');
      expect(pathOf(context.sources.at(-1)!)).toEqual([context.gains.at(-1), context.destination]);
      expect(levels().kick).toBe(0);
    });

    it('leaves nothing connected after dispose()', async () => {
      const unwatch = engine.watchLevels();
      await engine.dispose();
      unwatch();
      expect([...context.gains, ...context.panners, ...context.splitters].every((n) => !n.isConnected)).toBe(true);
    });
  });

  describe('with two melody tracks', () => {
    const second: MelodyClip = { length: 16, notes: [{ id: 'b', pitch: 67, start: 0, duration: 4, velocity: 100 }] };
    const twoMelodies = (volumeB = 1): Song => ({
      tracks: [
        { ...makeSong([], [0]).tracks[1]!, channelId: 'a' },
        { ...mix, id: 'melody-b', source: 'melody', channelId: 'b', clips: [{ start: 0, length: 16, content: second, instrument: { ...createInstrument('b'), volume: volumeB } }] },
      ],
    });

    it('plays both at the same moment', async () => {
      engine.setSong(twoMelodies());
      await engine.start();
      advanceTo(at(1));
      expect(notes()).toEqual([0, 0]);
      const pitches = context.oscillators.map((o) => (o.frequency.events[0] as { value: number }).value);
      expect(pitches).toEqual([midiToFrequency(60), midiToFrequency(67)]);
    });

    it('mixes each on its own, on top of its instrument volume', async () => {
      engine.setMixer({ master: { volume: 1, effects: [] }, sends: [], channels: [channel('a', { volume: 0.4 }), channel('b')] });
      engine.setSong(twoMelodies(0.5));
      await engine.start();
      advanceTo(at(1));
      const [a, b] = context.oscillators;
      expect(loudness(a!)).toBeCloseTo(0.4);
      expect(loudness(b!)).toBeCloseTo(0.5);
      engine.setMixer({ master: { volume: 1, effects: [] }, sends: [], channels: [channel('a'), channel('b', { muted: true })] });
      expect([loudness(a!), loudness(b!)]).toEqual([1, 0]);
    });

    it('stops, retimes and cleans up the notes of every track', async () => {
      engine.setSong(twoMelodies());
      await engine.start();
      advanceTo(at(1));
      engine.setBpm(60);
      expect(context.oscillators[1]!.stopTime).toBe(context.oscillators[0]!.stopTime);
      engine.stop();
      for (const osc of context.oscillators) expect(osc.stopTime).toBeLessThanOrEqual(context.currentTime + 0.02);
      engine.setSong(makeSong([], [0]));
      expect(context.oscillators[1]!.isConnected).toBe(false); // its track is gone
    });
  });

  it('plays clips on one track with the instrument of each melody', async () => {
    const pad = createInstrument('pad', SYNTH_PRESETS.find((p) => p.id === 'pad'));
    const song = (clips: MelodySongClip[]): Song => ({ tracks: [{ ...mix, id: 'melody', source: 'melody', clips }] });
    const first = { start: 0, length: 4, content: tune, instrument };
    engine.setSong(song([first, { start: 4, length: 4, content: tune, instrument: pad }]));
    await engine.start();
    advanceTo(at(5));
    expect(context.oscillators.map((o) => o.type)).toEqual(['sawtooth', 'sawtooth', 'sawtooth', 'sine']);
    // Removing the clip while it sounds lets its last note ring; the instrument goes once playback stops.
    const padVoice = context.oscillators[1]!;
    engine.setSong(song([first]));
    expect(padVoice.isConnected).toBe(true);
    engine.stop();
    engine.setSong(song([{ ...first }]));
    expect(padVoice.isConnected).toBe(false);
  });

  describe('recordings', () => {
    /** One track with a recording of 100 s, or as given. */
    const withRecordings = (...recordings: Partial<AudioSongClip>[]): Song => ({
      tracks: [{ ...mix, id: 'melody', source: 'melody', clips: [], recordings: recordings.map((r, i) => ({ id: `r${i}`, start: 0, length: 64, sample: '/loop.wav', ...r })) }],
    });
    const settle = () => new Promise((resolve) => setTimeout(resolve));
    const played = () => context.sources.map((s) => [s.startTime, s.offset]);
    beforeEach(() => {
      context.decodeAudioData = (async () => ({ duration: 100 })) as never;
    });

    it('starts one at its place, once, and cuts it at the end of its clip', async () => {
      engine.setSong(withRecordings({ start: 4, length: 8 }));
      await settle();
      await engine.start();
      advanceTo(at(20));
      expect(played()).toEqual([[at(4), 0]]);
      expect(context.sources[0]!.stopTime).toBeCloseTo(at(12), 1);
      expect(context.sources[0]!.stopTime).toBeGreaterThanOrEqual(at(12));
    });

    it('starts in the middle when playback does', async () => {
      engine.setSong(withRecordings({ start: 4 }));
      await settle();
      await engine.start(20);
      advanceTo(at(2));
      expect(played()).toEqual([[at(0), 16 * STEP]]);
    });

    it('begins partway into the recording, or with silence before it', async () => {
      engine.setSong(withRecordings({ start: 2, length: 4, offset: 10 }, { start: 8, length: 8, offset: -2.5 }));
      await settle();
      await engine.start();
      advanceTo(at(16));
      expect(played()).toHaveLength(2);
      expect(played()[0]).toEqual([at(2), 10 * STEP]);
      expect(played()[1]![0]).toBeCloseTo(at(10.5), 9);
      expect(played()[1]![1]).toBe(0);
    });

    it('plays straight through a slice, but not to a different part', async () => {
      const cut = { start: 4, length: 4, offset: 4 };
      engine.setSong(withRecordings({ length: 4 }, cut, { ...cut, start: 8, offset: 20 }));
      await settle();
      await engine.start();
      advanceTo(at(10));
      expect(played()).toEqual([[at(0), 0], [at(8), 20 * STEP]]);
      expect(context.sources[0]!.stopTime).toBeCloseTo(at(8), 1);
    });

    it('jumps back with the loop', async () => {
      engine.setSong(withRecordings({}));
      engine.setLoop({ start: 8, end: 16 });
      await settle();
      await engine.start(8);
      advanceTo(at(9));
      expect(played()).toEqual([[at(0), 8 * STEP], [at(8), 8 * STEP]]);
      expect(context.sources[0]!.stopTime).toBeCloseTo(at(8), 1);
    });

    it('joins in at the right place when it finishes loading late', async () => {
      engine.setSong(withRecordings({}));
      await engine.start();
      advanceTo(at(3)); // no chance to load yet: nothing async has run
      expect(played()).toEqual([]);
      await settle();
      advanceTo(at(6));
      expect(played()).toHaveLength(1);
      const [when, offset] = played()[0]!;
      expect(offset).toBeCloseTo(when! - at(0), 9);
    });

    it('is silenced by stop() and cleaned up', async () => {
      engine.setSong(withRecordings({}));
      await settle();
      await engine.start();
      advanceTo(at(2));
      engine.stop();
      const [source] = context.sources;
      expect(source!.stopTime).toBeLessThanOrEqual(context.currentTime + 0.02);
      source!.finish();
      expect(source!.isConnected).toBe(false);
    });

    it('stops one that is moved or removed while it plays, and nothing else', async () => {
      engine.setSong(withRecordings({}, { sample: '/other.wav' }));
      await settle();
      await engine.start();
      advanceTo(at(2));
      engine.setSong(withRecordings({}));
      advanceTo(at(4));
      expect(context.sources).toHaveLength(2);
      expect(context.sources.map((s) => s.stopTime !== null)).toEqual([false, true]);
    });
  });

  it('stops when the mode changes, and rejects an invalid loop', async () => {
    engine.setSong(makeSong([0], []));
    await engine.start();
    engine.setPlaybackMode('pattern');
    expect(engine.isPlaying).toBe(false);
    expect(() => engine.setLoop({ start: 4, end: 4 })).toThrow(RangeError);
  });
});
