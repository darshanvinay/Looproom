/**
 * Minimal hand-written stand-ins for the Web Audio objects the engine uses.
 * They implement only what the engine calls, and record enough to assert on
 * (connections, start/stop times). Used only by tests.
 */
import type { Ticker } from '../ticker';

export class FakeParam {
  value = 1;
  targets: { value: number; startTime: number }[] = [];
  cancelScheduledValues(): void {}
  setTargetAtTime(value: number, startTime: number): void {
    this.targets.push({ value, startTime });
    this.value = value; // good enough for tests: jump straight to the target
  }
}

export class FakeNode {
  readonly connections = new Set<FakeNode>();
  connect(node: FakeNode): FakeNode {
    this.connections.add(node);
    return node;
  }
  disconnect(): void {
    this.connections.clear();
  }
  get isConnected(): boolean {
    return this.connections.size > 0;
  }
}

export class FakeGain extends FakeNode {
  readonly gain = new FakeParam();
}

export class FakeBufferSource extends FakeNode {
  buffer: unknown = null;
  onended: (() => void) | null = null;
  startTime: number | null = null;
  stopped = false;

  start(when = 0): void {
    if (this.startTime !== null) throw new Error('InvalidStateError: start() called twice');
    this.startTime = when;
  }
  stop(): void {
    this.stopped = true;
    // Real browsers fire `ended` asynchronously after stop().
    queueMicrotask(() => this.onended?.());
  }
  /** Simulate the sample finishing on its own. */
  finish(): void {
    this.onended?.();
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

  createGain(): FakeGain {
    const gain = new FakeGain();
    this.gains.push(gain);
    return gain;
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
