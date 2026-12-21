import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine, START_DELAY_SECONDS } from './audioEngine';
import { stepsFromString } from './pattern';
import { FakeAudioContext, ManualTicker } from './testing/fakes';

/**
 * Integration tests: the real engine modules wired together, with fake
 * Web Audio objects and a hand-driven ticker standing in for the browser.
 */
describe('AudioEngine', () => {
  let context: FakeAudioContext;
  let ticker: ManualTicker;
  let engine: AudioEngine;

  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new ArrayBuffer(4))));
    context = new FakeAudioContext();
    ticker = new ManualTicker();
    engine = new AudioEngine({
      bpm: 120,
      createContext: () => context.asReal(),
      createTicker: () => ticker,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** Sources created for instruments (the metronome builds none up-front). */
  const startTimes = () => context.sources.map((s) => s.startTime);

  it('resumes the suspended context when starting (autoplay policy)', async () => {
    expect(engine.contextState).toBe('suspended');
    await engine.start();
    expect(engine.contextState).toBe('running');
    expect(engine.isPlaying).toBe(true);
  });

  it('plays the pattern at exact step times', async () => {
    await engine.loadInstrument('kick', '/kick.wav');
    engine.setPattern({ length: 4, tracks: { kick: stepsFromString('x-x-') } });
    context.currentTime = 1;
    await engine.start();
    for (let i = 0; i < 40; i++) {
      context.currentTime += 0.025;
      ticker.fire();
    }
    const t0 = 1 + START_DELAY_SECONDS;
    // Steps are 0.125 s apart; the kick plays on steps 0 and 2 of every 4.
    expect(startTimes().slice(0, 4)).toEqual([t0, t0 + 0.25, t0 + 0.5, t0 + 0.75]);
  });

  it('clicks the metronome on beats when enabled', async () => {
    engine.setMetronomeEnabled(true);
    await engine.start();
    for (let i = 0; i < 40; i++) {
      context.currentTime += 0.025;
      ticker.fire();
    }
    const times = startTimes();
    expect(times.length).toBeGreaterThanOrEqual(2);
    expect(times[1]! - times[0]!).toBeCloseTo(0.5, 12); // one beat at 120 BPM
  });

  it('stop() silences scheduled sounds and leaves no connected voices', async () => {
    await engine.loadInstrument('kick', '/kick.wav');
    engine.setPattern({ length: 1, tracks: { kick: [true] } });
    await engine.start();
    context.currentTime += 0.2;
    ticker.fire();
    expect(context.sources.length).toBeGreaterThan(0);

    engine.stop();
    expect(engine.isPlaying).toBe(false);
    expect(ticker.running).toBe(false);
    expect(context.sources.every((s) => s.stopped && !s.isConnected)).toBe(true);
  });

  it('does not start if stop() is called while resume() is pending', async () => {
    const starting = engine.start();
    engine.stop();
    await starting;
    expect(engine.isPlaying).toBe(false);
    expect(ticker.running).toBe(false);
  });

  it('controls volume per instrument', async () => {
    await engine.loadInstrument('kick', '/kick.wav');
    await engine.loadInstrument('hat', '/hat.wav');
    engine.setInstrumentVolume('hat', 0.25);
    expect(engine.getInstrumentVolume('hat')).toBe(0.25);
    expect(engine.getInstrumentVolume('kick')).toBe(1);
    expect(() => engine.setInstrumentVolume('hat', -1)).toThrow(RangeError);
    expect(() => engine.setInstrumentVolume('nope', 1)).toThrow(/Unknown instrument/);
  });

  it('reuses one decoded buffer for instruments sharing a sample', async () => {
    await engine.loadInstrument('a', '/kick.wav');
    await engine.loadInstrument('b', '/kick.wav');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('clamps BPM and applies it to the scheduler', async () => {
    engine.setBpm(10_000);
    expect(engine.bpm).toBe(999);
    engine.setBpm(60);
    await engine.loadInstrument('kick', '/kick.wav');
    engine.setPattern({ length: 1, tracks: { kick: [true] } });
    await engine.start();
    for (let i = 0; i < 20; i++) {
      context.currentTime += 0.025;
      ticker.fire();
    }
    expect(startTimes()[1]! - startTimes()[0]!).toBeCloseTo(0.25, 12); // 60 BPM sixteenths
  });

  it('reports the audible step as the playhead, wrapped to the pattern', async () => {
    engine.setPattern({ length: 4, tracks: {} });
    expect(engine.playheadStep).toBeNull();
    context.currentTime = 1;
    await engine.start();
    const t0 = 1 + START_DELAY_SECONDS;
    // Step 0 is already scheduled but not yet audible.
    expect(engine.playheadStep).toBeNull();
    const advanceTo = (time: number) => {
      while (context.currentTime < time) {
        context.currentTime += 0.025;
        ticker.fire();
      }
      context.currentTime = time;
    };
    advanceTo(t0 + 0.01);
    expect(engine.playheadStep).toBe(0);
    advanceTo(t0 + 0.125 * 3 + 0.01);
    expect(engine.playheadStep).toBe(3);
    advanceTo(t0 + 0.125 * 5 + 0.01);
    expect(engine.playheadStep).toBe(1); // step 5 wraps to 1
    engine.stop();
    expect(engine.playheadStep).toBeNull();
  });

  it('dispose() tears down the graph, the ticker and the context', async () => {
    await engine.loadInstrument('kick', '/kick.wav');
    await engine.start();
    await engine.dispose();
    expect(ticker.disposed).toBe(true);
    expect(context.state).toBe('closed');
    expect(context.gains.every((g) => !g.isConnected)).toBe(true);
    await expect(engine.start()).rejects.toThrow(/disposed/);
  });
});
