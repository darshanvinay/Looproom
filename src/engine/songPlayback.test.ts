import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine, START_DELAY_SECONDS } from './audioEngine';
import type { MelodyClip } from './melody';
import { stepsFromString } from './pattern';
import type { Song, TrackMix } from './song';
import { FakeAudioContext, ManualTicker } from './testing/fakes';

/** The whole engine in song mode, with fake Web Audio and a hand-driven ticker. */

const STEP = 0.125; // a sixteenth at 120 BPM
const T0 = 1 + START_DELAY_SECONDS;
const beat = { length: 16, tracks: { kick: stepsFromString('x---------------') } };
const tune: MelodyClip = { length: 16, notes: [{ id: 'a', pitch: 60, start: 0, duration: 4, velocity: 100 }] };
const mix: TrackMix = { muted: false, soloed: false, volume: 1 };

function makeSong(drumStarts: number[], melodyStarts: number[], drumMix = mix, melodyMix = mix): Song {
  return {
    tracks: [
      { ...drumMix, source: 'drums', clips: drumStarts.map((start) => ({ start, length: 16, content: beat })) },
      { ...melodyMix, source: 'melody', clips: melodyStarts.map((start) => ({ start, length: 16, content: tune })) },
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

  it('applies the track mix in song mode only', () => {
    // gains: master, metronome, drums bus, melody bus
    const [, , drums, melody] = context.gains;
    engine.setSong(makeSong([0], [0], { ...mix, volume: 0.5 }, { ...mix, muted: true }));
    expect([drums!.gain.value, melody!.gain.value]).toEqual([0.5, 0]);
    engine.setSong(makeSong([0], [0], mix, { ...mix, soloed: true, volume: 0.6 }));
    expect([drums!.gain.value, melody!.gain.value]).toEqual([0, 0.6]);
    engine.setPlaybackMode('pattern');
    expect([drums!.gain.value, melody!.gain.value]).toEqual([1, 1]);
  });

  it('stops when the mode changes, and rejects an invalid loop', async () => {
    engine.setSong(makeSong([0], []));
    await engine.start();
    engine.setPlaybackMode('pattern');
    expect(engine.isPlaying).toBe(false);
    expect(() => engine.setLoop({ start: 4, end: 4 })).toThrow(RangeError);
  });
});
