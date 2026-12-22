import { AudioClipPlayer } from './audioClips';
import { AudioContextManager, type ContextState } from './audioContextManager';
import { Instrument } from './instrument';
import type { InstrumentConfig } from './instrumentConfig';
import { Metronome } from './metronome';
import { createEmptyClip, notesAtStep, type MelodyClip } from './melody';
import type { Levels } from './mixer/meter';
import { Mixer } from './mixer/mixer';
import type { MixerConfig } from './mixer/mixerConfig';
import { SourceOutput } from './mixer/sourceOutput';
import { InstrumentPlayer } from './notePlayer';
import { PlayheadTracker } from './playhead';
import { instrumentsAtStep, type InstrumentId, type Pattern } from './pattern';
import { DEFAULT_PRESET } from './presets';
import { ToneBank } from './tones/toneBank';
import { SampleLibrary, type AssetReader } from './sampleLibrary';
import { LookaheadScheduler } from './scheduler';
import {
  advancePosition,
  covers,
  songEventsAtStep,
  songLength,
  type LoopRange,
  type Song,
} from './song';
import { createDefaultTicker, type Ticker } from './ticker';
import { DEFAULT_BPM, clampBpm, secondsPerStep } from './timing';
import { VoiceSet } from './voices';
import { waveformPeaks } from './waveform';

/**
 * The engine's public face. It wires the modules together and is the only
 * thing UI code should talk to:
 *
 *   drums, melodies, recordings ─> SourceOutput ─> mixer channel ─> Master ─┐
 *   metronome, sounds being tried ─────────────────────────────────────────┴─> context.destination
 *
 *   Ticker ──tick──> LookaheadScheduler ──onStep(step, time)──> AudioEngine
 *                      'pattern' mode:     ├─ pattern says which instruments hit
 *                                          ├─ melody clip says which notes start
 *                      'song' mode:        ├─ step -> timeline position (loop, end)
 *                                          ├─ song says which clips' events start
 *                      both:               └─ metronome decides whether to click
 *
 * It holds no React state and imports nothing from React. UI code reads from
 * it and calls its methods; a store (Zustand) can wrap it later.
 */

export interface AudioEngineOptions {
  bpm?: number;
  /** Grid resolution. 4 = sixteenth notes. Fixed for the engine's lifetime. */
  stepsPerBeat?: number;
  /** Reads sounds the user imported, for `asset:` addresses. Without it, loading one fails. */
  readAsset?: AssetReader;
  /** Injection points, mainly for tests. */
  createContext?: () => AudioContext;
  createTicker?: () => Ticker;
}

/**
 * Delay between pressing Play and the first step. Gives the first tick time
 * to schedule step 0 before its start time, so it isn't late or dropped.
 */
export const START_DELAY_SECONDS = 0.05;

/** Length of a note whose key was let go before audio had even started. */
const TAP_SECONDS = 0.15;

/** Until setMelodyInstrument() is called. */
const DEFAULT_INSTRUMENT: InstrumentConfig = {
  id: 'default',
  name: DEFAULT_PRESET.name,
  volume: 1,
  type: 'synth',
  presetId: DEFAULT_PRESET.id,
  settings: DEFAULT_PRESET.settings,
};

/**
 * What Play plays: the current drum pattern and melody looping together, or
 * the song arrangement from start to end.
 */
export type PlaybackMode = 'pattern' | 'song';

/** What the engine keeps for each melody track in the song. */
interface MelodyTrack {
  /** One for each instrument its clips use, by instrument id. */
  players: Map<string, { player: InstrumentPlayer; output: SourceOutput; channelId: string | undefined }>;
  recordings: AudioClipPlayer;
  recordingsOutput: SourceOutput;
}

export class AudioEngine {
  readonly stepsPerBeat: number;
  readonly samples: SampleLibrary;
  private readonly tones: ToneBank;

  private readonly contextManager: AudioContextManager;
  private readonly context: AudioContext;
  private readonly mixer: Mixer;
  private readonly metronome: Metronome;
  /** Sounds being auditioned. They skip the mixer, so a muted channel doesn't silence them. */
  private readonly previews: VoiceSet;
  /** Plays the open melody in pattern mode, and its piano keys. Muting a track doesn't affect it. */
  private readonly melodyPlayer: InstrumentPlayer;
  private readonly melodyOutput: SourceOutput;
  private melodyChannelId: string | undefined;
  /** For hearing an instrument before choosing it. Created on first use. */
  private auditionPlayer: InstrumentPlayer | null = null;
  private readonly melodyTracks = new Map<string, MelodyTrack>();
  /** Keys held down by hand, by pitch. The value tells one press of a key from the next. */
  private readonly heldKeys = new Map<number, symbol>();
  private readonly scheduler: LookaheadScheduler;
  private readonly ticker: Ticker;
  private readonly instruments = new Map<InstrumentId, { instrument: Instrument; output: SourceOutput }>();
  private readonly playhead = new PlayheadTracker();

  private pattern: Pattern = { length: 16, tracks: {} };
  private melody: MelodyClip = createEmptyClip(16);
  private currentBpm: number;

  private mode: PlaybackMode = 'pattern';
  private song: Song = { tracks: [] };
  private songEnd = 0;
  private loop: LoopRange | null = null;
  /** The last scheduler step handled in song mode and where it fell on the timeline. */
  private songCursor = { step: 0, position: 0 };
  /** Playback has begun but no step has been handled yet. */
  private songJustStarted = false;
  /** Audio time the song ends, once that moment has been scheduled. */
  private endTime: number | null = null;
  private readonly endListeners = new Set<() => void>();

  /** Incremented by stop(); lets an in-flight start() notice it was cancelled. */
  private transportGeneration = 0;
  /** Incremented by each sample preview and by stopPreview(), so a slow load can't play late. */
  private previewGeneration = 0;
  private disposed = false;

  constructor(options: AudioEngineOptions = {}) {
    this.stepsPerBeat = options.stepsPerBeat ?? 4;
    this.currentBpm = clampBpm(options.bpm ?? DEFAULT_BPM);

    this.contextManager = new AudioContextManager(options.createContext);
    // Creating the context before a user gesture is allowed; it just starts
    // "suspended" (Chrome logs a warning). start() resumes it.
    this.context = this.contextManager.audioContext;
    this.mixer = new Mixer(this.context, this.context.destination, this.currentBpm);

    this.tones = new ToneBank(this.context);
    this.samples = new SampleLibrary(this.context, undefined, options.readAsset);
    this.previews = new VoiceSet(this.context, this.context.destination);
    this.metronome = new Metronome(this.context, this.context.destination);
    this.melodyOutput = new SourceOutput(this.context);
    this.melodyPlayer = this.createPlayer(DEFAULT_INSTRUMENT, this.melodyOutput.input);
    this.applyRouting();

    this.ticker = (options.createTicker ?? createDefaultTicker)();
    this.scheduler = new LookaheadScheduler({
      now: () => this.context.currentTime,
      ticker: this.ticker,
      bpm: this.currentBpm,
      stepsPerBeat: this.stepsPerBeat,
      onStep: (step, time) => this.handleStep(step, time),
      onTick: () => this.finishIfEnded(),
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
    let instrument = this.instruments.get(id)?.instrument;
    if (!instrument) {
      const output = new SourceOutput(this.context);
      instrument = new Instrument(id, this.context, output.input);
      this.instruments.set(id, { instrument, output });
      this.applyRouting();
    }
    const buffer = await this.samples.load(sampleUrl);
    // The instrument may have been removed while we were loading.
    if (this.instruments.get(id)?.instrument === instrument) {
      instrument.buffer = buffer;
    }
  }

  removeInstrument(id: InstrumentId): void {
    this.instruments.get(id)?.instrument.dispose();
    this.instruments.get(id)?.output.dispose();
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

  /**
   * Play any sample once, right now, without making it an instrument. A new
   * preview replaces the one before it. Rejects with SampleLoadError if the
   * sample can't be loaded. Also unlocks audio.
   */
  async previewSample(url: string, gain = 1): Promise<void> {
    this.assertNotDisposed();
    this.stopPreview();
    const generation = this.previewGeneration;
    const [buffer] = await Promise.all([this.samples.load(url), this.contextManager.resume()]);
    if (generation !== this.previewGeneration || this.disposed) return;
    this.previews.play(buffer, this.context.currentTime, gain);
  }

  /**
   * Load a sample ahead of using it, and say how many seconds it lasts. Unlike
   * a preview this never waits for the browser to allow audio.
   */
  async loadSample(url: string): Promise<number> {
    return (await this.samples.load(url)).duration;
  }

  /** The sound's outline, for drawing it: `buckets` levels from 0 to 1. */
  async samplePeaks(url: string, buckets: number): Promise<number[]> {
    return waveformPeaks((await this.samples.load(url)).getChannelData(0), buckets);
  }

  stopPreview(): void {
    this.previewGeneration++;
    this.previews.stopAll();
  }

  /** Free a decoded sample that was deleted. Samplers that use it go silent. */
  unloadSample(url: string): void {
    this.samples.remove(url);
    for (const player of this.players()) player.forgetSample(url);
    for (const { recordings } of this.melodyTracks.values()) recordings.forget(url);
  }

  // ── Sequencer ───────────────────────────────────────────────────────

  /** Replace the pattern. Takes effect from the next scheduled step. */
  setPattern(pattern: Pattern): void {
    this.pattern = pattern;
  }

  // ── Melody (piano roll) ─────────────────────────────────────────────

  /**
   * Replace the melody clip. Takes effect from the next scheduled step; notes
   * already scheduled (at most ~100 ms ahead) still play.
   */
  setMelody(clip: MelodyClip): void {
    this.melody = clip;
  }

  /** Replace the instrument that plays the melody clip. Takes effect from the next scheduled note. */
  setMelodyInstrument(instrument: InstrumentConfig): void {
    this.melodyPlayer.update(instrument);
  }

  /** Choose the mixer channel for the open melody. The Master if left out. */
  setMelodyChannel(channelId: string | undefined): void {
    this.melodyChannelId = channelId;
    this.applyRouting();
  }

  /** Play one note right now (e.g. clicking a piano key). Also unlocks audio. */
  async previewNote(pitch: number, velocity = 100, durationSeconds = 0.25): Promise<void> {
    this.assertNotDisposed();
    await this.contextManager.resume();
    this.melodyPlayer.loadMissing();
    this.melodyPlayer.notes.play(pitch, velocity, this.context.currentTime, durationSeconds);
  }

  /** Hold a key of the melody's instrument until noteOff(), stop() or the same key again. Also unlocks audio. */
  async noteOn(pitch: number, velocity = 100): Promise<void> {
    this.assertNotDisposed();
    this.melodyPlayer.loadMissing();
    const press = Symbol();
    this.heldKeys.set(pitch, press);
    const generation = this.transportGeneration;
    await this.contextManager.resume();
    if (generation !== this.transportGeneration || this.disposed) return;
    const now = this.context.currentTime;
    // Let go (or pressed again) while audio was starting: a held note would never end.
    if (this.heldKeys.get(pitch) !== press) this.melodyPlayer.notes.play(pitch, velocity, now, TAP_SECONDS);
    else this.melodyPlayer.notes.noteOn(pitch, velocity, now);
  }

  noteOff(pitch: number): void {
    this.heldKeys.delete(pitch);
    this.melodyPlayer.notes.noteOff(pitch, this.context.currentTime);
  }

  /** Play an instrument that isn't in use, e.g. a preset in a list. A new one replaces the last. Also unlocks audio. */
  async auditionInstrument(instrument: InstrumentConfig, pitches: readonly number[] = [60], durationSeconds = 0.6): Promise<void> {
    this.assertNotDisposed();
    if (this.auditionPlayer) this.auditionPlayer.update(instrument);
    else this.auditionPlayer = this.createPlayer(instrument, this.context.destination);
    this.auditionPlayer.notes.stopAll();
    this.auditionPlayer.notes.silence?.();
    await this.contextManager.resume();
    // Its effects may be new, and need a moment before they pass sound on cleanly.
    const when = this.context.currentTime + 0.03;
    for (const pitch of pitches) this.auditionPlayer.notes.play(pitch, 100, when, durationSeconds);
  }

  // ── Mixer ───────────────────────────────────────────────────────────

  /** Replace the mixer's settings. Takes effect right away, in both modes. */
  setMixer(config: MixerConfig): void {
    this.mixer.update(config);
    this.applyRouting();
  }

  /** Measure channel levels until the returned function is called. */
  watchLevels(): () => void {
    return this.mixer.watchLevels();
  }

  /** The level of a channel, or of MASTER_ID, now. Null if it doesn't exist or nobody is watching. */
  levelsOf(channelId: string): Levels | null {
    return this.mixer.levelsOf(channelId);
  }

  /** How much a compressor turns the sound down now, in dB. Null for other effects. */
  reductionOf(channelId: string, effectId: string): number | null {
    return this.mixer.reductionOf(channelId, effectId);
  }

  /** Cut off echoes and reverb. stop() lets them ring out. */
  silenceEffects(): void {
    this.mixer.silence();
    for (const { notes } of this.players()) notes.silence?.();
  }

  // ── Song (arrangement) ──────────────────────────────────────────────

  get playbackMode(): PlaybackMode {
    return this.mode;
  }

  /** Switch what Play plays. Stops playback if the mode actually changes. */
  setPlaybackMode(mode: PlaybackMode): void {
    if (mode === this.mode) return;
    this.stop();
    this.mode = mode;
    this.applyRouting();
  }

  /**
   * Replace the song. Clip changes take effect from the next scheduled step;
   * mute and routing right away.
   */
  setSong(song: Song): void {
    this.song = song;
    this.songEnd = songLength(song);
    this.syncMelodyTracks();
    this.prepareRecordings();
    this.applyRouting();
  }

  /** Repeat a range of the song, or pass null to play through. */
  setLoop(loop: LoopRange | null): void {
    if (loop && !(Number.isInteger(loop.start) && Number.isInteger(loop.end) && loop.start >= 0 && loop.end > loop.start)) {
      throw new RangeError(`Loop must be whole steps with 0 <= start < end, got ${loop.start}..${loop.end}`);
    }
    this.loop = loop;
  }

  /** Called when the song reaches its end and playback stops by itself. */
  onPlaybackEnd(listener: () => void): () => void {
    this.endListeners.add(listener);
    return () => this.endListeners.delete(listener);
  }

  // ── Tempo and metronome ─────────────────────────────────────────────

  get bpm(): number {
    return this.currentBpm;
  }

  /** Set tempo; out-of-range values are clamped to [MIN_BPM, MAX_BPM]. */
  setBpm(bpm: number): void {
    const oldBpm = this.currentBpm;
    this.currentBpm = clampBpm(bpm);
    this.mixer.setTempo(this.currentBpm);
    const pivot = this.scheduler.setBpm(this.currentBpm);
    // Notes already held must still end on the beat at the new tempo.
    if (pivot !== null) for (const { notes } of this.players()) notes.retime(pivot, oldBpm / this.currentBpm);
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
   * Smooth playhead: the audible absolute step plus how far through it we are
   * (e.g. 17.5 = halfway through step 17), or null when stopped / not yet
   * sounding. In song mode this is the position on the timeline, loop
   * included. In pattern mode it's not wrapped: each view wraps it to its own loop length, so a
   * 1-bar drum pattern and a 2-bar melody share one clock.
   */
  get playheadPosition(): number | null {
    if (!this.isPlaying) return null;
    return this.playhead.positionAt(this.context.currentTime, secondsPerStep(this.currentBpm, this.stepsPerBeat));
  }

  /**
   * Start playback. In song mode `fromStep` is the timeline position to start
   * at; pattern mode always starts at step 0. Call from a user gesture handler
   * so the AudioContext can be resumed under autoplay rules.
   */
  async start(fromStep = 0): Promise<void> {
    this.assertNotDisposed();
    if (this.isPlaying) return;
    for (const player of this.players()) player.loadMissing();
    this.prepareRecordings();
    const generation = this.transportGeneration;
    await this.contextManager.resume();
    // stop() (or dispose()) was called while we were waiting for resume().
    if (generation !== this.transportGeneration || this.disposed) return;
    this.songCursor = { step: 0, position: Math.max(0, Math.floor(fromStep)) };
    this.songJustStarted = true;
    this.endTime = null;
    this.scheduler.start(this.context.currentTime + START_DELAY_SECONDS);
  }

  /** Stop playback and silence everything already scheduled. Echoes and reverb ring out, see silenceEffects(). */
  stop(): void {
    this.transportGeneration++;
    this.scheduler.stop();
    this.playhead.clear();
    for (const { instrument } of this.instruments.values()) instrument.stopAll();
    this.heldKeys.clear();
    for (const { notes } of this.players()) notes.stopAll();
    for (const { recordings } of this.melodyTracks.values()) recordings.stopAll();
    this.metronome.stopAll();
    this.stopPreview();
  }

  /** Tear everything down and release the audio device. */
  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.stop();
    this.disposed = true;
    this.ticker.dispose();
    for (const { instrument, output } of this.instruments.values()) {
      instrument.dispose();
      output.dispose();
    }
    this.instruments.clear();
    this.metronome.dispose();
    for (const { notes } of this.players()) notes.dispose();
    for (const track of this.melodyTracks.values()) disposeTrack(track);
    this.melodyTracks.clear();
    this.melodyOutput.dispose();
    this.endListeners.clear();
    this.mixer.dispose();
    this.samples.clear();
    this.tones.dispose();
    await this.contextManager.close();
  }

  // ── Internals ───────────────────────────────────────────────────────

  private handleStep(step: number, time: number): void {
    if (this.mode === 'song') this.handleSongStep(step, time);
    else this.handlePatternStep(step, time);
  }

  /**
   * The scheduler counts steps upward forever; the song has its own position
   * that can start anywhere and jump back at the loop's end. Advancing it by
   * the number of steps elapsed (not always 1: a stalled tab drops steps)
   * keeps it locked to the scheduler's clock.
   */
  private handleSongStep(step: number, time: number): void {
    if (this.endTime !== null) return;
    const elapsed = step - this.songCursor.step;
    const position = advancePosition(this.songCursor.position, elapsed, this.loop);
    const jumped = this.songJustStarted || position !== this.songCursor.position + elapsed;
    this.songJustStarted = false;
    this.songCursor = { step, position };
    const looping = this.loop !== null && position < this.loop.end;
    if (!looping && position >= this.songEnd) {
      this.endTime = time;
      this.playRecordings(position, time, jumped);
      return;
    }
    this.playhead.record(position, time);
    const { hits, notes } = songEventsAtStep(this.song, position, looping ? this.loop!.end : Infinity);
    for (const id of hits) this.instruments.get(id)?.instrument.trigger(time);
    this.playRecordings(position, time, jumped);
    const stepSeconds = secondsPerStep(this.currentBpm, this.stepsPerBeat);
    for (const { trackId, instrumentId, note, offset, duration } of notes) {
      const player = this.melodyTracks.get(trackId)?.players.get(instrumentId)?.player;
      player?.notes.play(note.pitch, note.velocity, time + offset * stepSeconds, duration * stepSeconds);
    }
    this.metronome.onStep(position, time, this.stepsPerBeat);
  }

  private playRecordings(position: number, time: number, jumped: boolean): void {
    const stepSeconds = secondsPerStep(this.currentBpm, this.stepsPerBeat);
    for (const track of this.song.tracks) {
      if (track.source !== 'melody') continue;
      const covering = (track.recordings ?? []).filter((r) => covers(r, position));
      this.melodyTracks.get(track.id)?.recordings.playAt(covering, position, time, stepSeconds, jumped);
    }
  }

  private prepareRecordings(): void {
    for (const track of this.song.tracks) {
      if (track.source === 'melody') this.melodyTracks.get(track.id)?.recordings.prepare(track.recordings ?? []);
    }
  }

  /** Stop the transport once the song's end is audible, letting the last sounds ring out. */
  private finishIfEnded(): void {
    if (this.endTime === null || this.context.currentTime < this.endTime) return;
    this.endTime = null;
    this.scheduler.stop();
    this.playhead.clear();
    for (const listener of this.endListeners) listener();
  }

  private createPlayer(instrument: InstrumentConfig, destination: AudioNode): InstrumentPlayer {
    return new InstrumentPlayer(this.context, destination, instrument, (sample) => this.samples.load(sample), this.tones);
  }

  private *players(): Iterable<InstrumentPlayer> {
    yield this.melodyPlayer;
    if (this.auditionPlayer) yield this.auditionPlayer;
    for (const { players } of this.melodyTracks.values()) for (const { player } of players.values()) yield player;
  }

  /** Give every melody track in the song the instruments its clips use, and drop those of removed tracks. */
  private syncMelodyTracks(): void {
    const tracks = this.song.tracks.filter((t) => t.source === 'melody');
    for (const [id, track] of this.melodyTracks) {
      if (tracks.some((t) => t.id === id)) continue;
      disposeTrack(track);
      this.melodyTracks.delete(id);
    }
    for (const { id, clips } of tracks) {
      let track = this.melodyTracks.get(id);
      if (!track) {
        const recordingsOutput = new SourceOutput(this.context);
        const recordings = new AudioClipPlayer(this.context, recordingsOutput.input, (sample) => this.samples.load(sample));
        track = { players: new Map(), recordings, recordingsOutput };
        this.melodyTracks.set(id, track);
      }
      const { players } = track;
      const used = new Map(clips.map((c) => [c.instrument.id, c]));
      for (const [instrumentId, { instrument, channelId }] of used) {
        const existing = players.get(instrumentId);
        if (existing) {
          existing.player.update(instrument);
          existing.channelId = channelId;
          continue;
        }
        const output = new SourceOutput(this.context);
        players.set(instrumentId, { player: this.createPlayer(instrument, output.input), output, channelId });
      }
      // While playing, moving a clip away mustn't cut off its last notes, so leave this for later.
      if (this.isPlaying) continue;
      for (const [instrumentId, { player, output }] of players) {
        if (used.has(instrumentId)) continue;
        player.notes.dispose();
        output.dispose();
        players.delete(instrumentId);
      }
    }
  }

  /**
   * Plug every source into its mixer channel. Called after anything that could
   * change one; sources that are already in the right place aren't touched.
   * A track's mute belongs to the playlist, so pattern mode ignores it.
   */
  private applyRouting(): void {
    const drums = this.song.tracks.find((t) => t.source === 'drums');
    const drumsOpen = this.mode === 'pattern' || !drums?.muted;
    for (const [id, { output }] of this.instruments) {
      output.routeTo(this.mixer.inputOf(drums?.routes?.[id] ?? drums?.channelId));
      output.setOpen(drumsOpen);
    }
    this.melodyOutput.routeTo(this.mixer.inputOf(this.melodyChannelId));
    for (const { id, channelId, muted } of this.song.tracks) {
      const track = this.melodyTracks.get(id);
      if (!track) continue;
      track.recordingsOutput.routeTo(this.mixer.inputOf(channelId));
      track.recordingsOutput.setOpen(!muted);
      for (const { output, channelId: own } of track.players.values()) {
        output.routeTo(this.mixer.inputOf(own ?? channelId));
        output.setOpen(!muted);
      }
    }
  }

  private handlePatternStep(step: number, time: number): void {
    this.playhead.record(step, time);
    for (const id of instrumentsAtStep(this.pattern, step)) {
      this.instruments.get(id)?.instrument.trigger(time);
    }
    const notes = notesAtStep(this.melody, step);
    if (notes.length > 0) {
      const stepSeconds = secondsPerStep(this.currentBpm, this.stepsPerBeat);
      for (const { note, offset } of notes) {
        this.melodyPlayer.notes.play(note.pitch, note.velocity, time + offset * stepSeconds, note.duration * stepSeconds);
      }
    }
    this.metronome.onStep(step, time, this.stepsPerBeat);
  }

  private requireInstrument(id: InstrumentId): Instrument {
    const instrument = this.instruments.get(id)?.instrument;
    if (!instrument) throw new Error(`Unknown instrument "${id}"`);
    return instrument;
  }

  private assertNotDisposed(): void {
    if (this.disposed) throw new Error('AudioEngine has been disposed.');
  }
}

function disposeTrack({ players, recordings, recordingsOutput }: MelodyTrack): void {
  for (const { player, output } of players.values()) {
    player.notes.dispose();
    output.dispose();
  }
  recordings.dispose();
  recordingsOutput.dispose();
}
