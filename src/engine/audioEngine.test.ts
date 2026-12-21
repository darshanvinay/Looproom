import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInstrument } from '../sounds/sound';
import { AudioEngine, START_DELAY_SECONDS } from './audioEngine';
import { createSamplerSettings, type InstrumentConfig } from './instrumentConfig';
import { SYNTH_PRESETS } from './presets';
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

  /** Let a sample load finish. */
  const settle = () => new Promise((resolve) => setTimeout(resolve));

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

  describe('sample preview', () => {
    const readAsset = vi.fn(async (_id: string) => new ArrayBuffer(12));
    beforeEach(() => {
      readAsset.mockClear();
      engine = new AudioEngine({ createContext: () => context.asReal(), createTicker: () => ticker, readAsset });
      context.currentTime = 3;
    });

    it('plays an imported sound now, unlocks audio and cleans up after it', async () => {
      await engine.previewSample('asset:abc', 0.5);
      expect(readAsset).toHaveBeenCalledWith('abc');
      expect(engine.contextState).toBe('running');
      expect(engine.isPlaying).toBe(false);
      const [source] = context.sources;
      expect(source!.startTime).toBe(3);
      expect(context.gains.at(-1)!.gain.value).toBe(0.5);
      source!.finish();
      expect(source!.isConnected).toBe(false);
      expect(context.gains.at(-1)!.isConnected).toBe(false);
    });

    it('replaces the previous preview, even one still loading', async () => {
      await engine.previewSample('asset:a');
      const slow = engine.previewSample('asset:b');
      await Promise.all([slow, engine.previewSample('asset:c')]);
      expect(context.sources).toHaveLength(2); // a, then c; b never sounded
      expect(context.sources[0]).toMatchObject({ stopped: true, isConnected: false });
      expect(context.sources[1]!.stopped).toBe(false);
    });

    it('stop() silences a preview, or cancels one that is loading', async () => {
      await engine.previewSample('asset:a');
      const loading = engine.previewSample('asset:b');
      engine.stop();
      await loading;
      expect(context.sources).toHaveLength(1);
      expect(context.sources[0]!.isConnected).toBe(false);
    });

    it('loads an imported sound into an instrument like any other sample', async () => {
      await engine.loadInstrument('kick', 'asset:abc');
      await engine.previewInstrument('kick');
      await engine.previewSample('asset:abc');
      expect(readAsset).toHaveBeenCalledTimes(1); // decoded once, shared
      expect(context.sources).toHaveLength(2);
      engine.unloadSample('asset:abc');
      await engine.previewSample('asset:abc');
      expect(readAsset).toHaveBeenCalledTimes(2);
    });
  });

  describe('melody', () => {
    const advance = (seconds: number) => {
      const end = context.currentTime + seconds;
      while (context.currentTime < end) {
        context.currentTime += 0.025;
        ticker.fire();
      }
    };

    it('plays notes on the same clock as the drums', async () => {
      await engine.loadInstrument('kick', '/kick.wav');
      engine.setPattern({ length: 4, tracks: { kick: stepsFromString('x---') } });
      engine.setMelody({
        length: 8,
        notes: [
          { id: 'a', pitch: 60, start: 0, duration: 2, velocity: 100 },
          { id: 'b', pitch: 67, start: 4.5, duration: 1, velocity: 100 },
        ],
      });
      context.currentTime = 1;
      await engine.start();
      advance(2);
      const t0 = 1 + START_DELAY_SECONDS;
      const step = 0.125; // sixteenth at 120 BPM
      // Kick every 4 steps; melody loops every 8.
      expect(startTimes().slice(0, 3)).toEqual([t0, t0 + 4 * step, t0 + 8 * step]);
      const notes = context.oscillators.map((o) => [(o.frequency.events[0] as { value: number }).value, o.startTime]);
      expect(notes[0]![0]).toBeCloseTo(261.63, 1);
      expect(notes[0]![1]).toBeCloseTo(t0, 12);
      expect(notes[1]![1]).toBeCloseTo(t0 + 4.5 * step, 12);
      expect(notes[2]![1]).toBeCloseTo(t0 + 8 * step, 12); // second loop, same beat as a kick
      // Duration: note 'a' lasts 2 steps, so it releases at t0 + 0.25.
      const ampOfFirst = context.gains.find((g) => g.gain.events.some((e) => e.type === 'ramp'))!;
      expect(ampOfFirst.gain.events.at(-1)!.time).toBeCloseTo(t0 + 2 * step, 12);
    });

    it('uses the current tempo for note lengths', async () => {
      engine.setBpm(60);
      engine.setMelody({ length: 4, notes: [{ id: 'a', pitch: 60, start: 0, duration: 4, velocity: 100 }] });
      await engine.start();
      advance(0.2);
      const osc = context.oscillators[0]!;
      expect(osc.stopTime! - osc.startTime!).toBeGreaterThan(1); // 4 sixteenths at 60 BPM = 1 s
    });

    it('stop() silences scheduled notes', async () => {
      engine.setMelody({ length: 1, notes: [{ id: 'a', pitch: 60, start: 0, duration: 1, velocity: 100 }] });
      await engine.start();
      advance(0.2);
      engine.stop();
      for (const osc of context.oscillators) expect(osc.stopTime).toBeLessThanOrEqual(context.currentTime + 0.02);
      context.oscillators.forEach((o) => o.finish());
      expect(context.oscillators.every((o) => !o.isConnected)).toBe(true);
    });

    it('previews a note immediately and unlocks audio', async () => {
      context.currentTime = 3;
      await engine.previewNote(72, 90);
      expect(engine.contextState).toBe('running');
      expect(context.oscillators[0]!.startTime).toBe(3);
      expect(engine.isPlaying).toBe(false);
    });

    describe('instruments', () => {
      const synth = (change: Partial<InstrumentConfig> = {}) =>
        ({ ...createInstrument('i'), ...change }) as InstrumentConfig;
      const sampler: InstrumentConfig = { id: 'i', name: 'Vox', volume: 1, type: 'sampler', settings: createSamplerSettings('/vox.wav') };

      it('applies volume and settings to the next note', async () => {
        engine.setMelodyInstrument(synth({ volume: 0.4 }));
        await engine.previewNote(60);
        const output = context.gains.find((g) => g.connections.has(context.gains[0]!) && g.gain.value === 0.4);
        expect(output).toBeDefined();
        expect(context.oscillators).toHaveLength(1);
        engine.setMelodyInstrument(createInstrument('i', SYNTH_PRESETS.find((p) => p.id === 'piano')));
        await engine.previewNote(60);
        expect(context.oscillators).toHaveLength(1 + 3);
      });

      it('plays a sample at the pitch of each note, once it has loaded', async () => {
        engine.setMelodyInstrument(sampler);
        await settle();
        engine.setMelody({
          length: 16,
          notes: [
            { id: 'a', pitch: 60, start: 0, duration: 2, velocity: 127 },
            { id: 'b', pitch: 72, start: 4, duration: 2, velocity: 127 },
          ],
        });
        context.currentTime = 1;
        await engine.start();
        advance(1);
        const t0 = 1 + START_DELAY_SECONDS;
        expect(context.sources.map((s) => [s.startTime, s.playbackRate.value])).toEqual([[t0, 1], [t0 + 0.5, 2]]);
        expect(context.oscillators).toHaveLength(0);
        engine.stop();
        expect(context.sources.every((s) => s.stopTime! <= context.currentTime + 0.02)).toBe(true);
      });

      it('is silent while its sample is missing, and recovers on the next try', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 404 }));
        engine.setMelodyInstrument(sampler);
        await settle();
        await engine.previewNote(60); // starts another attempt
        expect(context.sources).toHaveLength(0);
        await settle();
        await engine.previewNote(60);
        expect(context.sources).toHaveLength(1);
        engine.unloadSample('/vox.wav');
        await engine.previewNote(60);
        expect(context.sources).toHaveLength(1); // deleted, so silent again
      });

      it('holds a key until it is let go', async () => {
        await engine.noteOn(60);
        const [osc] = context.oscillators;
        expect(osc!.stopTime).toBeNull();
        context.currentTime = 5;
        engine.noteOff(60);
        expect(osc!.stopTime).toBeGreaterThan(5);
        expect(osc!.stopTime).toBeLessThan(5.5);
      });

      it('never leaves a key stuck when it is let go before audio has started', async () => {
        const pressed = engine.noteOn(60);
        engine.noteOff(60);
        await pressed;
        expect(context.oscillators).toHaveLength(1);
        expect(context.oscillators[0]!.stopTime).not.toBeNull();
        const cancelled = engine.noteOn(62);
        engine.stop();
        await cancelled;
        expect(context.oscillators).toHaveLength(1);
      });

      it('auditions another instrument without changing the melody\'s', async () => {
        await engine.auditionInstrument(createInstrument('x', SYNTH_PRESETS.find((p) => p.id === 'pad')));
        expect(context.oscillators).toHaveLength(3);
        await engine.previewNote(60);
        expect(context.oscillators).toHaveLength(4);
        await engine.dispose();
        expect(context.gains.every((g) => !g.isConnected)).toBe(true);
      });
    });

    it('reports a smooth, unwrapped playhead position', async () => {
      engine.setPattern({ length: 4, tracks: {} });
      context.currentTime = 1;
      await engine.start();
      expect(engine.playheadPosition).toBeNull();
      const t0 = 1 + START_DELAY_SECONDS;
      while (context.currentTime < t0 + 0.125 * 5) {
        context.currentTime += 0.025;
        ticker.fire();
      }
      context.currentTime = t0 + 0.125 * 5.5;
      expect(engine.playheadPosition).toBeCloseTo(5.5, 9);
      expect(engine.playheadStep).toBe(1); // drum view still wraps to its 4 steps
      engine.stop();
      expect(engine.playheadPosition).toBeNull();
    });
  });
});
