/**
 * Minimal hand-written stand-ins for the Web Audio objects the engine uses.
 * They implement only what the engine calls, and record enough to assert on
 * (connections, start/stop times). Used only by tests.
 */
import type { Ticker } from '../ticker';

export type ParamEvent =
  | { type: 'set'; value: number; time: number }
  | { type: 'ramp'; value: number; time: number }
  | { type: 'target'; value: number; time: number }
  | { type: 'cancel'; time: number };

export class FakeParam {
  value = 1;
  targets: { value: number; startTime: number }[] = [];
  /** Every automation call, in order. */
  events: ParamEvent[] = [];
  cancelScheduledValues(time: number): void {
    this.events.push({ type: 'cancel', time });
  }
  setTargetAtTime(value: number, startTime: number): void {
    this.targets.push({ value, startTime });
    this.events.push({ type: 'target', value, time: startTime });
    this.value = value; // good enough for tests: jump straight to the target
  }
  setValueAtTime(value: number, time: number): void {
    this.events.push({ type: 'set', value, time });
  }
  linearRampToValueAtTime(value: number, time: number): void {
    this.events.push({ type: 'ramp', value, time });
  }
  exponentialRampToValueAtTime(value: number, time: number): void {
    this.events.push({ type: 'ramp', value, time });
  }
}

export class FakeNode {
  readonly connections = new Set<FakeNode>();
  connect(node: FakeNode): FakeNode {
    this.connections.add(node);
    return node;
  }
  disconnect(node?: FakeNode): void {
    if (!node) this.connections.clear();
    else if (!this.connections.delete(node)) throw new Error('InvalidAccessError: not connected');
  }
  get isConnected(): boolean {
    return this.connections.size > 0;
  }
}

export class FakeGain extends FakeNode {
  readonly gain = new FakeParam();
}

export class FakeDelay extends FakeNode {
  readonly delayTime = new FakeParam();
}

export class FakeConvolver extends FakeNode {
  normalize = true;
  buffer: { length: number } | null = null;
}

/** Stub the global `AudioWorkletNode` with this, and give the context an `audioWorklet`. */
export class FakeWorkletNode extends FakeNode {
  static made: FakeWorkletNode[] = [];
  readonly parameters = new Map<string, FakeParam>();
  readonly port = { onmessage: null as ((e: { data: unknown }) => void) | null, sent: [] as unknown[], postMessage: (m: unknown) => void this.port.sent.push(m) };
  constructor() {
    super();
    for (const name of ['threshold', 'ratio', 'knee', 'attack', 'release']) this.parameters.set(name, new FakeParam());
    FakeWorkletNode.made.push(this);
  }
}

export class FakePanner extends FakeNode {
  readonly pan = new FakeParam();
}

export class FakeAnalyser extends FakeNode {
  fftSize = 2048;
  /** What it hears: every sample it returns. */
  level = 0;
  getFloatTimeDomainData(samples: Float32Array): void {
    samples.fill(this.level);
  }
}

export class FakeBufferSource extends FakeNode {
  buffer: unknown = null;
  loop = false;
  readonly playbackRate = new FakeParam();
  readonly detune = new FakeParam();
  onended: (() => void) | null = null;
  startTime: number | null = null;
  /** Where in the buffer it started, in seconds. */
  offset = 0;
  /** Last stop time requested; null if stop() was called without one. */
  stopTime: number | null = null;
  stopped = false;

  start(when = 0, offset = 0): void {
    if (this.startTime !== null) throw new Error('InvalidStateError: start() called twice');
    this.startTime = when;
    this.offset = offset;
  }
  stop(when?: number): void {
    this.stopTime = when ?? null;
    if (when !== undefined) return;
    this.stopped = true;
    // Real browsers fire `ended` asynchronously after stop().
    queueMicrotask(() => this.onended?.());
  }
  /** Simulate the sample finishing on its own. */
  finish(): void {
    this.onended?.();
  }
}

export class FakeOscillator extends FakeNode {
  type = 'sine';
  readonly frequency = new FakeParam();
  readonly detune = new FakeParam();
  onended: (() => void) | null = null;
  startTime: number | null = null;
  /** Last stop time requested (stop() may be called more than once). */
  stopTime: number | null = null;

  start(when = 0): void {
    if (this.startTime !== null) throw new Error('InvalidStateError: start() called twice');
    this.startTime = when;
  }
  stop(when = 0): void {
    this.stopTime = when;
  }
  /** Simulate the oscillator reaching its stop time. */
  finish(): void {
    this.onended?.();
  }
}

export class FakeBiquad extends FakeNode {
  type = 'lowpass';
  readonly frequency = new FakeParam();
  readonly detune = new FakeParam();
  readonly Q = new FakeParam();
  readonly gain = new FakeParam();
}

export class FakeShaper extends FakeNode {
  oversample = 'none';
  private shape: Float32Array | null = null;
  get curve(): Float32Array | null {
    return this.shape;
  }
  set curve(curve: Float32Array | null) {
    if (this.shape) throw new Error('InvalidStateError: a curve can be set only once');
    this.shape = curve;
  }
}

export class FakeAudioContext {
  currentTime = 0;
  sampleRate = 48000;
  state: AudioContextState = 'suspended';
  onstatechange: (() => void) | null = null;
  readonly destination = new FakeNode();
  readonly sources: FakeBufferSource[] = [];
  readonly gains: FakeGain[] = [];
  readonly oscillators: FakeOscillator[] = [];
  readonly filters: FakeBiquad[] = [];
  readonly panners: FakePanner[] = [];
  readonly shapers: FakeShaper[] = [];
  readonly splitters: FakeNode[] = [];
  readonly mergers: FakeNode[] = [];
  readonly delays: FakeDelay[] = [];
  readonly convolvers: FakeConvolver[] = [];
  audioWorklet?: { addModule: (url: string) => Promise<void> };
  readonly analysers: FakeAnalyser[] = [];

  createGain(): FakeGain {
    const gain = new FakeGain();
    this.gains.push(gain);
    return gain;
  }
  createOscillator(): FakeOscillator {
    const osc = new FakeOscillator();
    this.oscillators.push(osc);
    return osc;
  }
  createBiquadFilter(): FakeBiquad {
    const filter = new FakeBiquad();
    this.filters.push(filter);
    return filter;
  }
  /** Every node made so far, except voices and the destination. */
  get nodes(): FakeNode[] {
    const { gains, filters, panners, shapers, splitters, mergers, delays, convolvers } = this;
    return [...gains, ...filters, ...panners, ...shapers, ...splitters, ...mergers, ...delays, ...convolvers];
  }
  createDelay(): FakeDelay {
    const delay = new FakeDelay();
    this.delays.push(delay);
    return delay;
  }
  createConvolver(): FakeConvolver {
    const convolver = new FakeConvolver();
    this.convolvers.push(convolver);
    return convolver;
  }
  createChannelMerger(): FakeNode {
    const merger = new FakeNode();
    this.mergers.push(merger);
    return merger;
  }

  createWaveShaper(): FakeShaper {
    const shaper = new FakeShaper();
    this.shapers.push(shaper);
    return shaper;
  }
  createStereoPanner(): FakePanner {
    const panner = new FakePanner();
    this.panners.push(panner);
    return panner;
  }
  createChannelSplitter(): FakeNode {
    const splitter = new FakeNode();
    this.splitters.push(splitter);
    return splitter;
  }
  createAnalyser(): FakeAnalyser {
    const analyser = new FakeAnalyser();
    this.analysers.push(analyser);
    return analyser;
  }
  createBufferSource(): FakeBufferSource {
    const source = new FakeBufferSource();
    this.sources.push(source);
    return source;
  }
  createBuffer(channels: number, length: number, sampleRate: number) {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return {
      length,
      sampleRate,
      numberOfChannels: channels,
      copyToChannel: (source: Float32Array, channel: number) => data[channel]!.set(source),
      getChannelData: (channel: number) => data[channel]!,
    };
  }
  async decodeAudioData(data: ArrayBuffer) {
    return { decodedFrom: data.byteLength };
  }
  async resume(): Promise<void> {
    this.setState('running');
  }
  async close(): Promise<void> {
    this.setState('closed');
  }
  setState(state: AudioContextState): void {
    this.state = state;
    this.onstatechange?.();
  }

  /** Cast helper: pass this fake where the engine expects a real context. */
  asReal(): AudioContext {
    return this as unknown as AudioContext;
  }
}

/** A ticker the test fires by hand. */
export class ManualTicker implements Ticker {
  private onTick: (() => void) | null = null;
  running = false;
  disposed = false;

  start(onTick: () => void): void {
    this.onTick = onTick;
    this.running = true;
  }
  stop(): void {
    this.onTick = null;
    this.running = false;
  }
  dispose(): void {
    this.stop();
    this.disposed = true;
  }
  fire(): void {
    this.onTick?.();
  }
}
