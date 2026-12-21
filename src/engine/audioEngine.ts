import { AudioContextManager, type ContextState } from './audioContextManager';
import { Instrument } from './instrument';
import { Metronome } from './metronome';
import { PlayheadTracker } from './playhead';
import { instrumentsAtStep, type InstrumentId, type Pattern } from './pattern';
import { SampleLibrary } from './sampleLibrary';
import { LookaheadScheduler } from './scheduler';
import { createDefaultTicker, type Ticker } from './ticker';
import { clampBpm } from './timing';

/**
 * The engine's public face. It wires the modules together and is the only
 * thing UI code should talk to:
 *
 *   Instrument voices ─┐
 *                      ├─> master GainNode -> context.destination
 *   Metronome clicks ──┘
 *
 *   Ticker ──tick──> LookaheadScheduler ──onStep(step, time)──> AudioEngine
 *                                          ├─ pattern says which instruments hit
 *                                          └─ metronome decides whether to click
 *
 * It holds no React state and imports nothing from React. UI code reads from
 * it and calls its methods; a store (Zustand) can wrap it later.
 */

export interface AudioEngineOptions {
  bpm?: number;
  /** Grid resolution. 4 = sixteenth notes. Fixed for the engine's lifetime. */
  stepsPerBeat?: number;
  /** Injection points, mainly for tests. */
  createContext?: () => AudioContext;
  createTicker?: () => Ticker;
}

/**
 * Delay between pressing Play and the first step. Gives the first tick time
 * to schedule step 0 before its start time, so it isn't late or dropped.
 */
export const START_DELAY_SECONDS = 0.05;

export class AudioEngine {
  readonly stepsPerBeat: number;
  readonly samples: SampleLibrary;

  private readonly contextManager: AudioContextManager;
  private readonly context: AudioContext;
  private readonly master: GainNode;
  private readonly metronome: Metronome;
  private readonly scheduler: LookaheadScheduler;
  private readonly ticker: Ticker;
  private readonly instruments = new Map<InstrumentId, Instrument>();
  private readonly playhead = new PlayheadTracker();

  private pattern: Pattern = { length: 16, tracks: {} };
  private currentBpm: number;
  /** Incremented by stop(); lets an in-flight start() notice it was cancelled. */
  private transportGeneration = 0;
  private disposed = false;

  constructor(options: AudioEngineOptions = {}) {
    this.stepsPerBeat = options.stepsPerBeat ?? 4;
    this.currentBpm = clampBpm(options.bpm ?? 120);

    this.contextManager = new AudioContextManager(options.createContext);
    // Creating the context before a user gesture is allowed; it just starts
    // "suspended" (Chrome logs a warning). start() resumes it.
    this.context = this.contextManager.audioContext;
    this.master = this.context.createGain();
    this.master.connect(this.context.destination);

    this.samples = new SampleLibrary(this.context);
    this.metronome = new Metronome(this.context, this.master);

    this.ticker = (options.createTicker ?? createDefaultTicker)();
    this.scheduler = new LookaheadScheduler({
      now: () => this.context.currentTime,
      ticker: this.ticker,
      bpm: this.currentBpm,
      stepsPerBeat: this.stepsPerBeat,
      onStep: (step, time) => this.handleStep(step, time),
    });
  }

  // ── Context ──────────────────────────────────────────────────────────

  get contextState(): ContextState {
    return this.contextManager.state;
  }

  onContextStateChange(listener: (state: ContextState) => void): () => void {
    return this.contextManager.onStateChange(listener);
  }

  /** Resume audio after a user gesture without starting playback. */
  unlock(): Promise<void> {
    return this.contextManager.resume();
  }

  /** The audio clock, in seconds. Useful for UI that needs to sync to playback. */
  get currentTime(): number {
    return this.context.currentTime;
  }

  // ── Instruments ─────────────────────────────────────────────────────

  /**
   * Create an instrument (or reuse an existing one with this id) and load its
   * sample. Rejects with SampleLoadError if the sample can't be loaded; the
   * instrument stays registered but silent, so a retry can fix it.
   */
  async loadInstrument(id: InstrumentId, sampleUrl: string): Promise<void> {
    this.assertNotDisposed();
    let instrument = this.instruments.get(id);
    if (!instrument) {
      instrument = new Instrument(id, this.context, this.master);
      this.instruments.set(id, instrument);
    }
    const buffer = await this.samples.load(sampleUrl);
    // The instrument may have been removed while we were loading.
    if (this.instruments.get(id) === instrument) {
      instrument.buffer = buffer;
    }
  }

  removeInstrument(id: InstrumentId): void {
    this.instruments.get(id)?.dispose();
    this.instruments.delete(id);
  }

  hasInstrument(id: InstrumentId): boolean {
    return this.instruments.has(id);
  }

  getInstrumentVolume(id: InstrumentId): number {
    return this.requireInstrument(id).getVolume();
  }

  setInstrumentVolume(id: InstrumentId, volume: number): void {
    this.requireInstrument(id).setVolume(volume);
  }

  /** Play one hit right now (e.g. auditioning a sample). Also unlocks audio. */
  async previewInstrument(id: InstrumentId): Promise<void> {
    const instrument = this.requireInstrument(id);
    await this.contextManager.resume();
    instrument.trigger(this.context.currentTime);
  }

  // ── Sequencer ───────────────────────────────────────────────────────

  /** Replace the pattern. Takes effect from the next scheduled step. */
  setPattern(pattern: Pattern): void {
    this.pattern = pattern;
  }

  get bpm(): number {
    return this.currentBpm;
  }

  /** Set tempo; out-of-range values are clamped to [MIN_BPM, MAX_BPM]. */
  setBpm(bpm: number): void {
    this.currentBpm = clampBpm(bpm);
    this.scheduler.setBpm(this.currentBpm);
  }

  get metronomeEnabled(): boolean {
    return this.metronome.enabled;
  }

  setMetronomeEnabled(enabled: boolean): void {
    this.metronome.enabled = enabled;
  }

  // ── Transport ───────────────────────────────────────────────────────

  get isPlaying(): boolean {
    return this.scheduler.isRunning;
  }

  /**
   * The pattern step audible right now (0 .. pattern.length - 1), or null
   * when stopped or before the first step sounds. Steps are scheduled ahead
   * of time, so this lags the scheduler on purpose. Cheap enough to poll
   * every animation frame.
   */
  get playheadStep(): number | null {
    if (!this.isPlaying) return null;
    const step = this.playhead.stepAt(this.context.currentTime);
    return step === null ? null : step % this.pattern.length;
  }

  /**
   * Start playback from step 0. Call from a user gesture handler so the
   * AudioContext can be resumed under autoplay rules.
   */
  async start(): Promise<void> {
    this.assertNotDisposed();
    if (this.isPlaying) return;
    const generation = this.transportGeneration;
    await this.contextManager.resume();
    // stop() (or dispose()) was called while we were waiting for resume().
    if (generation !== this.transportGeneration || this.disposed) return;
    this.scheduler.start(this.context.currentTime + START_DELAY_SECONDS);
  }

  /** Stop playback and silence everything already scheduled. */
  stop(): void {
    this.transportGeneration++;
    this.scheduler.stop();
    this.playhead.clear();
    for (const instrument of this.instruments.values()) instrument.stopAll();
    this.metronome.stopAll();
  }

  /** Tear everything down and release the audio device. */
  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.stop();
    this.disposed = true;
    this.ticker.dispose();
    for (const instrument of this.instruments.values()) instrument.dispose();
    this.instruments.clear();
    this.metronome.dispose();
    this.master.disconnect();
    this.samples.clear();
    await this.contextManager.close();
  }

  // ── Internals ───────────────────────────────────────────────────────

  private handleStep(step: number, time: number): void {
    this.playhead.record(step, time);
    for (const id of instrumentsAtStep(this.pattern, step)) {
      this.instruments.get(id)?.trigger(time);
    }
    this.metronome.onStep(step, time, this.stepsPerBeat);
  }

  private requireInstrument(id: InstrumentId): Instrument {
    const instrument = this.instruments.get(id);
    if (!instrument) throw new Error(`Unknown instrument "${id}"`);
    return instrument;
  }

  private assertNotDisposed(): void {
    if (this.disposed) throw new Error('AudioEngine has been disposed.');
  }
}
